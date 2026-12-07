import { describe, expect, it } from "vitest";
import type { Tableau } from "@/lib/depot/lecture";
import {
  CHAMPS_CIBLES,
  validerCorrespondance,
  type Correspondance,
  type LigneCorrespondance,
} from "@/lib/depot/correspondance";
import { convertir } from "@/lib/depot/conversion";
import { fakeIsin } from "../fixtures/fakeFunds";

const ISIN = (n: number) => fakeIsin("FR", n);

/** Un fonds d'une ligne : colonnes ISIN + Nom + la colonne testée. */
function un(
  ligne: LigneCorrespondance,
  cellule: string,
  extra: { dateDonnees?: boolean } = {},
) {
  const t: Tableau = { entetes: ["ISIN", "Nom", "X"], lignes: [[ISIN(1), "Fonds A", cellule]] };
  const c: Correspondance = {
    origine: "ia",
    lignes: [
      { champ: "isin", colonne: "ISIN", source: "texte" },
      { champ: "name", colonne: "Nom", source: "texte" },
      { ...ligne, colonne: "X" },
    ],
    ...(extra.dateDonnees ? { dateDonnees: { colonne: "X" } } : {}),
  };
  return convertir(t, c);
}
const champ = (l: Omit<LigneCorrespondance, "colonne">, cellule: string) =>
  un({ ...l, colonne: "X" }, cellule).fonds[0];

describe("conversion des unités", () => {
  it("fraction vers pourcent pour performance_1y, pourcent tel quel", () => {
    expect(champ({ champ: "performance_1y", source: "fraction" }, "0,0093")?.performance_1y).toBe(0.93);
    expect(champ({ champ: "performance_1y", source: "pourcent" }, "12,5 %")?.performance_1y).toBe(12.5);
  });

  it("max_drawdown toujours négatif", () => {
    expect(champ({ champ: "max_drawdown_3y", source: "fraction" }, "-0,2249")?.max_drawdown_3y).toBe(-22.49);
    expect(champ({ champ: "max_drawdown_3y", source: "pourcent" }, "22,49")?.max_drawdown_3y).toBe(-22.49);
    expect(champ({ champ: "max_drawdown_1y", source: "pourcent" }, "-5")?.max_drawdown_1y).toBe(-5);
  });

  it("frais en fraction : fraction tel quel, pourcent divisé par 100", () => {
    expect(champ({ champ: "ongoing_charges", source: "fraction" }, "0,0216")?.ongoing_charges).toBe(0.0216);
    expect(champ({ champ: "ongoing_charges", source: "pourcent" }, "2,16 %")?.ongoing_charges).toBe(0.0216);
    expect(champ({ champ: "ter", source: "pourcent" }, "1,5")?.ter).toBe(0.015);
  });

  it("volatilité en pourcent absolu", () => {
    expect(champ({ champ: "volatility_3y", source: "fraction" }, "0.1234")?.volatility_3y).toBe(12.34);
    expect(champ({ champ: "volatility_1y", source: "pourcent" }, "9,8")?.volatility_1y).toBe(9.8);
  });

  it("Sharpe : nombre sans unité, virgule ou point", () => {
    expect(champ({ champ: "sharpe_1y", source: "nombre" }, "0,85")?.sharpe_1y).toBe(0.85);
    expect(champ({ champ: "sharpe_3y", source: "nombre" }, "-0.4")?.sharpe_3y).toBe(-0.4);
  });

  it("performance annualisée sur 3 ans devient un cumul arrondi à 2 décimales", () => {
    const f = champ({ champ: "performance_3y", source: "fraction", forme: "annualisee" }, "0,10");
    expect(f?.performance_3y).toBe(33.1);
    const g = champ({ champ: "performance_5y", source: "pourcent", forme: "annualisee" }, "10");
    expect(g?.performance_5y).toBe(61.05);
  });

  it("performance cumulée par défaut, performance_1y ignore la forme", () => {
    expect(champ({ champ: "performance_3y", source: "fraction" }, "0,331")?.performance_3y).toBe(33.1);
    expect(champ({ champ: "performance_1y", source: "fraction", forme: "annualisee" }, "0,05")?.performance_1y).toBe(5);
  });

  it("espaces insécables, € et séparateurs de milliers pour les entiers", () => {
    expect(champ({ champ: "aum_eur", source: "entier" }, "1 234 567 €")?.aum_eur).toBe(1234567);
    expect(champ({ champ: "aum_eur", source: "nombre" }, "1 234,6")?.aum_eur).toBe(1235);
    expect(champ({ champ: "min_subscription_eur", source: "entier" }, "500")?.min_subscription_eur).toBe(500);
  });

  it("SRI et SRRI hors de 1 à 7 : écart et champ absent", () => {
    const r = un({ champ: "sri", colonne: "X", source: "entier" }, "9");
    expect(r.fonds[0]).not.toHaveProperty("sri");
    expect(r.ecarts).toEqual([{ ligne: 1, motif: "valeur_hors_bornes", champ: "sri" }]);
    expect(champ({ champ: "srri", source: "entier" }, "5")?.srri).toBe(5);
    expect(un({ champ: "srri", colonne: "X", source: "entier" }, "0").ecarts[0]?.champ).toBe("srri");
  });

  it("ongoing_charges isolé à 0,8 : écart et champ absent", () => {
    const r = un({ champ: "ongoing_charges", colonne: "X", source: "fraction" }, "0,8");
    expect(r.fonds[0]).not.toHaveProperty("ongoing_charges");
    expect(r.ecarts).toEqual([{ ligne: 1, motif: "valeur_hors_bornes", champ: "ongoing_charges" }]);
    // Pourcent saisi en pourcent mais lu en fraction négative : hors bornes aussi.
    expect(un({ champ: "entry_fee_max", colonne: "X", source: "fraction" }, "-0,01").ecarts).toHaveLength(1);
  });
});

describe("bornes et cellules avec %", () => {
  it("performance déclarée fraction mais en %: hors bornes, champ absent", () => {
    const r = un({ champ: "performance_5y", colonne: "X", source: "fraction" }, "150");
    expect(r.fonds[0]).not.toHaveProperty("performance_5y");
    expect(r.ecarts).toEqual([{ ligne: 1, motif: "valeur_hors_bornes", champ: "performance_5y" }]);
    expect(champ({ champ: "volatility_1y", source: "fraction" }, "20")?.volatility_1y).toBeUndefined();
    expect(champ({ champ: "max_drawdown_3y", source: "fraction" }, "-20")?.max_drawdown_3y).toBeUndefined();
    expect(champ({ champ: "performance_1y", source: "fraction" }, "9,99")?.performance_1y).toBe(999);
  });
  it("Sharpe au-delà de 100 et étoiles hors 0 à 5", () => {
    expect(un({ champ: "sharpe_1y", colonne: "X", source: "nombre" }, "101").ecarts).toHaveLength(1);
    expect(champ({ champ: "sharpe_1y", source: "nombre" }, "100")?.sharpe_1y).toBe(100);
    expect(un({ champ: "morningstar_rating", colonne: "X", source: "entier" }, "6").ecarts[0]?.champ).toBe("morningstar_rating");
    expect(champ({ champ: "morningstar_rating", source: "entier" }, "5")?.morningstar_rating).toBe(5);
  });
  it("une cellule avec % est lue en pourcent quelle que soit la source déclarée", () => {
    expect(champ({ champ: "performance_1y", source: "fraction" }, "12,5 %")?.performance_1y).toBe(12.5);
    expect(champ({ champ: "ongoing_charges", source: "fraction" }, "1,5 %")?.ongoing_charges).toBe(0.015);
  });
});

describe("valeurs absentes", () => {
  it.each(["N/A", "-", "", "n.d.", "  ", "n/a", "ND", "#N/A"])("%j est absent, pas null", (cellule) => {
    const f = champ({ champ: "performance_1y", source: "pourcent" }, cellule);
    expect(f).toBeDefined();
    expect("performance_1y" in f!).toBe(false);
  });

  it("une valeur illisible est absente", () => {
    expect("sharpe_1y" in champ({ champ: "sharpe_1y", source: "nombre" }, "abc")!).toBe(false);
  });
});

describe("types non numériques", () => {
  it.each(["Oui", "oui", "Yes", "1", "X"])("%s est vrai", (v) => {
    expect(champ({ champ: "pea_eligible", source: "booleen" }, v)?.pea_eligible).toBe(true);
  });
  it.each(["Non", "No", "0"])("%s est faux", (v) => {
    expect(champ({ champ: "pea_eligible", source: "booleen" }, v)?.pea_eligible).toBe(false);
  });
  it("booléen vide ou inconnu absent", () => {
    expect("pea_eligible" in champ({ champ: "pea_eligible", source: "booleen" }, "")!).toBe(false);
    expect("pea_eligible" in champ({ champ: "pea_eligible", source: "booleen" }, "peut-être")!).toBe(false);
  });

  it("SFDR", () => {
    const sfdr = (v: string) => champ({ champ: "sfdr_article", source: "sfdr" }, v);
    expect(sfdr("Article 8")?.sfdr_article).toBe(8);
    expect(sfdr("8")?.sfdr_article).toBe(8);
    expect(sfdr("Art. 9")?.sfdr_article).toBe(9);
    expect(sfdr("Article 6")?.sfdr_article).toBe(6);
    expect("sfdr_article" in sfdr("Article 7")!).toBe(false);
    expect("sfdr_article" in sfdr("durable")!).toBe(false);
  });

  it("dates : ISO, français, série Excel", () => {
    const d = (v: string) => champ({ champ: "inception_date", source: "date" }, v)?.inception_date;
    expect(d("2026-09-30")).toBe("2026-09-30");
    expect(d("30/09/2026")).toBe("2026-09-30");
    expect(d("46295")).toBe("2026-09-30");
    expect(d("31/02/2026")).toBeUndefined();
  });

  it("dateDonnees : la date la plus récente de la colonne", () => {
    const t: Tableau = {
      entetes: ["ISIN", "Nom", "X"],
      lignes: [
        [ISIN(1), "A", "2026-08-31"],
        [ISIN(2), "B", "30/09/2026"],
        [ISIN(3), "C", "n.d."],
        [ISIN(4), "D", "01/09/2026"],
      ],
    };
    const c: Correspondance = {
      origine: "ia",
      lignes: [
        { champ: "isin", colonne: "ISIN", source: "texte" },
        { champ: "name", colonne: "Nom", source: "texte" },
      ],
      dateDonnees: { colonne: "X" },
    };
    expect(convertir(t, c).dateDonnees).toBe("2026-09-30");
    expect(convertir(t, { ...c, dateDonnees: undefined }).dateDonnees).toBeNull();
  });

  it("labels : séparateurs, vides, Aucun", () => {
    const l = (v: string) => champ({ champ: "labels", source: "labels" }, v);
    expect(l("ISR; Greenfin , Relance | LuxFLAG / Finansol")?.labels).toEqual([
      "ISR", "Greenfin", "Relance", "LuxFLAG", "Finansol",
    ]);
    expect(l("ISR;;")?.labels).toEqual(["ISR"]);
    for (const v of ["0", "Aucun", "N/A", ""]) expect("labels" in l(v)!).toBe(false);
  });

  it("devise : code à 3 lettres en majuscules, sinon absent", () => {
    const cur = (v: string) => champ({ champ: "currency", source: "texte" }, v);
    expect(cur("eur")?.currency).toBe("EUR");
    expect("currency" in cur("Euro")!).toBe(false);
    expect("currency" in cur("€")!).toBe(false);
  });

  it("texte libre rogné", () => {
    expect(champ({ champ: "category", source: "texte" }, "  Actions Europe ")?.category).toBe("Actions Europe");
  });
});

describe("lignes rejetées", () => {
  const corr: Correspondance = {
    origine: "ia",
    lignes: [
      { champ: "isin", colonne: "ISIN", source: "texte" },
      { champ: "name", colonne: "Nom", source: "texte" },
      { champ: "product_type", colonne: "Type", source: "texte" },
      { champ: "ongoing_charges", colonne: "Frais", source: "fraction" },
    ],
  };
  const t = (lignes: string[][]): Tableau => ({ entetes: ["ISIN", "Nom", "Type", "Frais"], lignes });

  it("ISIN absent, invalide, nom absent", () => {
    const r = convertir(
      t([
        ["", "A", "opcvm", "0,01"],
        ["FR0000000000", "B", "opcvm", "0,01"],
        [ISIN(3), "", "opcvm", "0,01"],
        [ISIN(4), "D", "opcvm", "0,01"],
      ]),
      corr,
    );
    expect(r.ecarts).toEqual([
      { ligne: 1, motif: "isin_absent" },
      { ligne: 2, motif: "isin_invalide" },
      { ligne: 3, motif: "nom_absent" },
    ]);
    expect(r.fonds.map((f) => f.isin)).toEqual([ISIN(4)]);
  });

  it("ISIN en minuscules et avec espaces accepté", () => {
    const r = convertir(t([[` ${ISIN(5).toLowerCase().slice(0, 4)} ${ISIN(5).toLowerCase().slice(4)} `, "A", "", ""]]), corr);
    expect(r.fonds[0]?.isin).toBe(ISIN(5));
  });

  it("doublon : la dernière ligne gagne, chaque ligne écartée compte un écart", () => {
    const r = convertir(
      t([
        [ISIN(1), "Premier", "opcvm", "0,01"],
        [ISIN(2), "Autre", "opcvm", "0,01"],
        [ISIN(1), "Deuxième", "opcvm", "0,01"],
        [ISIN(1), "Dernier", "opcvm", "0,02"],
      ]),
      corr,
    );
    expect(r.ecarts).toEqual([
      { ligne: 1, motif: "doublon" },
      { ligne: 3, motif: "doublon" },
    ]);
    expect(r.fonds.find((f) => f.isin === ISIN(1))?.name).toBe("Dernier");
    expect(r.fonds).toHaveLength(2);
  });

  it("Action et Obligation hors périmètre, pas Actions Europe ni opcvm", () => {
    const r = convertir(
      t([
        [ISIN(1), "A", "Action", ""],
        [ISIN(2), "B", "obligation", ""],
        [ISIN(3), "C", "Actions", ""],
        [ISIN(4), "D", "OBLIGATIONS", ""],
        [ISIN(5), "E", "Actions Europe", ""],
        [ISIN(6), "F", "ETF", ""],
      ]),
      corr,
    );
    expect(r.ecarts).toEqual([
      { ligne: 1, motif: "hors_perimetre" },
      { ligne: 2, motif: "hors_perimetre" },
      { ligne: 3, motif: "hors_perimetre" },
      { ligne: 4, motif: "hors_perimetre" },
    ]);
    expect(r.fonds.map((f) => f.isin)).toEqual([ISIN(5), ISIN(6)]);
  });
});

describe("gardes-fous d'unité", () => {
  function fichier(champCible: LigneCorrespondance["champ"], source: LigneCorrespondance["source"], valeurs: string[]) {
    const t: Tableau = {
      entetes: ["ISIN", "Nom", "V"],
      lignes: valeurs.map((v, i) => [ISIN(100 + i), `F${i}`, v]),
    };
    const c: Correspondance = {
      origine: "ia",
      lignes: [
        { champ: "isin", colonne: "ISIN", source: "texte" },
        { champ: "name", colonne: "Nom", source: "texte" },
        { champ: champCible, colonne: "V", source },
      ],
    };
    return convertir(t, c);
  }
  const vingt = (base: number) => Array.from({ length: 20 }, (_, i) => String(base + i * 0.0001));

  it("frais déclarés en pourcent alors que la colonne est une fraction : alerte vers fraction", () => {
    const r = fichier("ongoing_charges", "pourcent", vingt(0.015));
    expect(r.alertes).toHaveLength(1);
    expect(r.alertes[0]).toMatchObject({ champ: "ongoing_charges", proposition: "fraction" });
    expect(r.alertes[0]!.mediane).toBeLessThan(0.001);
    // L'alerte ne modifie pas les valeurs.
    expect(r.fonds[0]?.ongoing_charges).toBe(0.00015);
  });

  it("frais déclarés en fraction alors que ce sont des pourcents : alerte vers pourcent", () => {
    const r = fichier("ter", "fraction", vingt(1.5));
    expect(r.alertes[0]).toMatchObject({ champ: "ter", proposition: "pourcent" });
  });

  it("volatilité déclarée en pourcent alors que c'est une fraction", () => {
    const r = fichier("volatility_3y", "pourcent", vingt(0.12));
    expect(r.alertes[0]).toMatchObject({ champ: "volatility_3y", proposition: "fraction" });
  });

  it("volatilité déclarée en fraction alors que c'est un pourcent", () => {
    const r = fichier("volatility_3y", "fraction", vingt(12));
    // 12 * 100 = 1200 hors de 1 à 60
    expect(r.alertes[0]).toMatchObject({ champ: "volatility_3y", proposition: "pourcent" });
  });

  it("garde sur performance_1y et volatility_1y", () => {
    const p = fichier("performance_1y", "fraction", vingt(12));
    expect(p.alertes[0]).toMatchObject({ champ: "performance_1y", proposition: "pourcent" });
    const v = fichier("volatility_1y", "pourcent", vingt(0.12));
    expect(v.alertes[0]).toMatchObject({ champ: "volatility_1y", proposition: "fraction" });
  });

  it("alerte sans proposition quand l'autre unité ne convient pas non plus", () => {
    const r = fichier("volatility_3y", "pourcent", vingt(90));
    expect(r.alertes).toHaveLength(1);
    expect(r.alertes[0]!.champ).toBe("volatility_3y");
    expect(r.alertes[0]).not.toHaveProperty("proposition");
  });

  it("pas d'alerte quand la médiane est plausible ou avec moins de 5 valeurs", () => {
    expect(fichier("ongoing_charges", "fraction", vingt(0.015)).alertes).toEqual([]);
    expect(fichier("ongoing_charges", "pourcent", ["0,0001", "0,0001", "0,0001", "0,0001"]).alertes).toEqual([]);
  });
});

describe("validerCorrespondance", () => {
  const entetes = ["ISIN", "Nom", "Perf", "Frais"];
  const base = (): unknown => ({
    origine: "quantalys",
    lignes: [
      { champ: "isin", colonne: "ISIN", source: "texte" },
      { champ: "name", colonne: "Nom", source: "texte" },
      { champ: "performance_1y", colonne: "Perf", source: "fraction" },
    ],
  });
  const avec = (extra: unknown[]) => {
    const b = base() as Correspondance;
    return { ...b, lignes: [...b.lignes, ...extra] };
  };

  it("accepte une correspondance correcte", () => {
    expect(validerCorrespondance(base(), entetes).lignes).toHaveLength(3);
    expect(CHAMPS_CIBLES.find((c) => c.champ === "isin")).toBeDefined();
  });

  it("table gelée", () => {
    expect(Object.isFrozen(CHAMPS_CIBLES)).toBe(true);
  });

  it("rejette une forme invalide", () => {
    expect(() => validerCorrespondance(null, entetes)).toThrow(/correspondance/i);
    expect(() => validerCorrespondance("x", entetes)).toThrow();
    expect(() => validerCorrespondance({ origine: "autre", lignes: [] }, entetes)).toThrow(/origine/i);
    expect(() => validerCorrespondance({ origine: "ia", lignes: "x" }, entetes)).toThrow();
    expect(() => validerCorrespondance(avec([42]), entetes)).toThrow();
    expect(() => validerCorrespondance(avec([{ champ: "ter", colonne: 3, source: "fraction" }]), entetes)).toThrow();
  });

  it("rejette une colonne absente des en-têtes", () => {
    expect(() => validerCorrespondance(avec([{ champ: "ter", colonne: "Inconnue", source: "fraction" }]), entetes)).toThrow(/Inconnue/);
    expect(() => validerCorrespondance({ ...(base() as object), dateDonnees: { colonne: "Absente" } }, entetes)).toThrow(/Absente/);
  });

  it("rejette un champ inconnu ou dupliqué", () => {
    expect(() => validerCorrespondance(avec([{ champ: "couleur", colonne: "Perf", source: "texte" }]), entetes)).toThrow(/couleur/);
    expect(() => validerCorrespondance(avec([{ champ: "performance_1y", colonne: "Frais", source: "pourcent" }]), entetes)).toThrow(/plusieurs fois/i);
  });

  it("exige isin et name", () => {
    const sansIsin = { origine: "ia", lignes: [{ champ: "name", colonne: "Nom", source: "texte" }] };
    expect(() => validerCorrespondance(sansIsin, entetes)).toThrow(/ISIN/);
    const sansNom = { origine: "ia", lignes: [{ champ: "isin", colonne: "ISIN", source: "texte" }] };
    expect(() => validerCorrespondance(sansNom, entetes)).toThrow(/nom/i);
  });

  it("rejette une source incompatible avec le type", () => {
    const bad = (champ: string, source: string) =>
      expect(() => validerCorrespondance(avec([{ champ, colonne: "Frais", source }]), entetes)).toThrow();
    bad("ter", "nombre"); // champ à unité : fraction ou pourcent
    bad("ter", "texte");
    bad("sharpe_1y", "fraction"); // champ sans unité : nombre
    bad("sharpe_1y", "pourcent");
    bad("sri", "fraction");
    bad("pea_eligible", "texte");
    bad("sfdr_article", "entier");
    bad("inception_date", "texte");
    bad("labels", "texte");
    bad("category", "entier");
    expect(() => validerCorrespondance(avec([{ champ: "ter", colonne: "Frais", source: "pourcent" }]), entetes)).not.toThrow();
    expect(() => validerCorrespondance(avec([{ champ: "sharpe_1y", colonne: "Frais", source: "nombre" }]), entetes)).not.toThrow();
    expect(() => validerCorrespondance(avec([{ champ: "sri", colonne: "Frais", source: "nombre" }]), entetes)).not.toThrow();
  });

  it("rejette une forme inconnue", () => {
    expect(() =>
      validerCorrespondance(avec([{ champ: "performance_3y", colonne: "Frais", source: "fraction", forme: "x" }]), entetes),
    ).toThrow(/forme/i);
  });
});
