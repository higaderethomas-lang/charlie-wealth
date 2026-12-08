import { describe, it, expect } from "vitest";
import {
  parseTargets,
  parseBands,
  paramsFromQuery,
  shortlist,
  lowCoverageIsins,
  applyUcRetroShare,
  coversClassTargets,
  CORRELATION_MIN_POINTS,
  heldOnly,
  buildCorrelationMatrix,
  universeQuotas,
  markUnverifiedExclusions,
  explainZoneGap,
  zonesEnClair,
  explainClassGap,
  noteScpiHorsPlafond,
  GEO_SLICE_MAX,
  type OptimizeParams,
} from "../lib/allocationService";
import { optimizeAllocation } from "../lib/optimizer";
import type { FundInput, AllocationLine } from "../lib/optimizer";

describe("parseTargets", () => {
  it("parse une chaîne classe:poids valide", () => {
    expect(parseTargets("actions:60,obligations:30,crypto:10")).toEqual({
      actions: 60,
      obligations: 30,
      crypto: 10,
    });
  });
  it("ignore les classes inconnues et les valeurs non positives", () => {
    expect(parseTargets("actions:60,foo:20,obligations:0")).toEqual({ actions: 60 });
  });
  it("renvoie undefined si vide ou nul", () => {
    expect(parseTargets(null)).toBeUndefined();
    expect(parseTargets("")).toBeUndefined();
    expect(parseTargets("foo:10")).toBeUndefined();
  });
});

describe("paramsFromQuery — seuils de qualité du cabinet", () => {
  it("lit l'ancienneté en années et l'encours en millions, converti en euros", () => {
    const p = paramsFromQuery(new URLSearchParams("minTrack=5&minAum=200")) as OptimizeParams;
    expect(p.minTrackRecordYears).toBe(5);
    // 🛑 L'écran parle en M€, la base en euros : la conversion se fait à la
    // frontière, une seule fois. Un seuil laissé en millions écarterait tout.
    expect(p.minAumEur).toBe(200_000_000);
  });

  it("paramètre absent, illisible ou hors bornes : aucun seuil (le moteur garde le sien)", () => {
    for (const qs of ["", "minTrack=abc&minAum=abc", "minTrack=-1&minAum=-5", "minTrack=99"]) {
      const p = paramsFromQuery(new URLSearchParams(qs)) as OptimizeParams;
      expect(p.minTrackRecordYears).toBeNull();
    }
    expect((paramsFromQuery(new URLSearchParams("minAum=0")) as OptimizeParams).minAumEur).toBe(0);
  });
});

describe("paramsFromQuery", () => {
  it("refuse un contrat NON VIDE mal formé (sans « :: »)", () => {
    const bad = paramsFromQuery(new URLSearchParams("contract=SansSeparateur"));
    expect("error" in bad).toBe(true);
  });
  it("autorise aucun contrat → univers libre (contrats & assureurs vides)", () => {
    const p = paramsFromQuery(new URLSearchParams(""));
    expect("error" in p).toBe(false);
    if ("error" in p) return;
    expect(p.contracts).toEqual([]);
    expect(p.insurers).toEqual([]);
  });
  it("parse l'assureur seul (contrat vide) → univers = tous ses contrats", () => {
    const p = paramsFromQuery(new URLSearchParams("insurer=Generali"));
    expect("error" in p).toBe(false);
    if ("error" in p) return;
    expect(p.contracts).toEqual([]);
    expect(p.insurers).toEqual(["Generali"]);
  });
  it("parse un périmètre MULTIPLE (contrats et assureurs séparés par « ; »)", () => {
    const p = paramsFromQuery(
      new URLSearchParams("contracts=Generali::Himalia;Spirica::Linxea Spirit 2"),
    );
    if ("error" in p) throw new Error("inattendu");
    expect(p.contracts).toEqual(["Generali::Himalia", "Spirica::Linxea Spirit 2"]);
  });
  it("refuse dès qu'UN contrat de la liste est mal formé", () => {
    const bad = paramsFromQuery(new URLSearchParams("contracts=Generali::Himalia;SansSeparateur"));
    expect("error" in bad).toBe(true);
  });
  it("cumule le paramètre singulier et la liste (liens déjà en circulation)", () => {
    const p = paramsFromQuery(
      new URLSearchParams("contracts=Generali::Himalia&contract=Spirica::Linxea Spirit 2"),
    );
    if ("error" in p) throw new Error("inattendu");
    expect(p.contracts).toEqual(["Generali::Himalia", "Spirica::Linxea Spirit 2"]);
  });
  it("lit le poids maximum par support en pourcentage, borné 10-100", () => {
    const p = paramsFromQuery(new URLSearchParams("contract=A::B&perFund=20"));
    if ("error" in p) throw new Error("inattendu");
    expect(p.maxWeightPerFund).toBeCloseTo(0.2, 9);
    const low = paramsFromQuery(new URLSearchParams("contract=A::B&perFund=2"));
    if ("error" in low) throw new Error("inattendu");
    expect(low.maxWeightPerFund).toBeCloseTo(0.1, 9);
    const none = paramsFromQuery(new URLSearchParams("contract=A::B"));
    if ("error" in none) throw new Error("inattendu");
    expect(none.maxWeightPerFund).toBeNull();
  });
  it("ne retient que des styles de gestion connus", () => {
    const p = paramsFromQuery(new URLSearchParams("contract=A::B&styles=passif,quantique"));
    if ("error" in p) throw new Error("inattendu");
    expect(p.managementStyles).toEqual(["passif"]);
  });
  it("accepte la préférence « labellisé » comme exigence de durabilité", () => {
    const p = paramsFromQuery(new URLSearchParams("contract=A::B&esg=labelise"));
    if ("error" in p) throw new Error("inattendu");
    expect(p.esg).toBe("labelise");
  });
  it("construit des paramètres complets et borne min/max", () => {
    const p = paramsFromQuery(
      new URLSearchParams(
        "contract=Cardif Lux Vie::Cardif Elite Lux&targets=actions:70,obligations:30&min=5&max=6&rf=3&years=5&must=FR0000000000&advisor=Kanopé",
      ),
    );
    expect("error" in p).toBe(false);
    if ("error" in p) return;
    expect(p.contracts[0]).toContain("::");
    expect(p.classTargets).toEqual({ actions: 70, obligations: 30 });
    expect(p.minAssets).toBe(5);
    expect(p.maxAssets).toBe(6);
    expect(p.riskFree).toBeCloseTo(0.03, 9);
    expect(p.years).toBe(5);
    expect(p.mustInclude).toEqual(["FR0000000000"]);
    expect(p.advisorName).toBe("Kanopé");
  });
  it("applique les valeurs par défaut (4/7, rf 2%, 3 ans)", () => {
    const p = paramsFromQuery(new URLSearchParams("contract=A::B"));
    if ("error" in p) throw new Error("inattendu");
    expect(p.minAssets).toBe(4);
    expect(p.maxAssets).toBe(7);
    expect(p.riskFree).toBeCloseTo(0.02, 9);
    expect(p.years).toBe(3);
  });
  it("garantit max >= min", () => {
    const p = paramsFromQuery(new URLSearchParams("contract=A::B&min=8&max=3"));
    if ("error" in p) throw new Error("inattendu");
    expect(p.maxAssets).toBeGreaterThanOrEqual(p.minAssets);
  });
  it("parse les zones géographiques en ignorant les zones inconnues", () => {
    const p = paramsFromQuery(new URLSearchParams("contract=A::B&geo=europe,amerique_nord,mars"));
    if ("error" in p) throw new Error("inattendu");
    expect(p.geographies).toEqual(["europe", "amerique_nord"]);
  });
  it("parse les exclusions éthiques en ignorant les valeurs hors vocabulaire", () => {
    const p = paramsFromQuery(
      new URLSearchParams("contract=A::B&exclusions=armes,FOSSILES,nucleaire,tabac"),
    );
    if ("error" in p) throw new Error("inattendu");
    expect(p.exclusions).toEqual(["armes", "fossiles", "tabac"]);
  });
  it("exclusions absentes → liste vide (aucune contrainte)", () => {
    const p = paramsFromQuery(new URLSearchParams("contract=A::B"));
    if ("error" in p) throw new Error("inattendu");
    expect(p.exclusions).toEqual([]);
  });
  it("parse les bandes par classe (JSON) et la préférence de couverture", () => {
    const bands = encodeURIComponent(JSON.stringify({ actions: { min: 30, max: 60 } }));
    const p = paramsFromQuery(new URLSearchParams(`contract=A::B&bands=${bands}&hedged=1`));
    if ("error" in p) throw new Error("inattendu");
    expect(p.classBands).toEqual({ actions: { min: 30, max: 60 } });
    expect(p.preferHedged).toBe(true);
  });
  it("préférence de couverture absente/0 → false", () => {
    const p = paramsFromQuery(new URLSearchParams("contract=A::B"));
    if ("error" in p) throw new Error("inattendu");
    expect(p.preferHedged).toBe(false);
    expect(p.classBands).toBeUndefined();
  });
});

describe("parseBands", () => {
  it("parse un JSON de bandes valides et borne 0–100", () => {
    expect(parseBands('{"actions":{"min":30,"max":60},"obligations":{"max":150}}')).toEqual({
      actions: { min: 30, max: 60 },
      obligations: { max: 100 },
    });
  });
  it("ignore les classes inconnues", () => {
    expect(parseBands('{"actions":{"min":20},"mars":{"min":10}}')).toEqual({
      actions: { min: 20 },
    });
  });
  it("ignore une bande incohérente (min > max)", () => {
    expect(parseBands('{"actions":{"min":70,"max":30}}')).toBeUndefined();
  });
  it("renvoie undefined pour du JSON invalide ou vide", () => {
    expect(parseBands(null)).toBeUndefined();
    expect(parseBands("pas du json")).toBeUndefined();
    expect(parseBands("[1,2]")).toBeUndefined();
    expect(parseBands("{}")).toBeUndefined();
  });
});

describe("coversClassTargets (garde du mode strict)", () => {
  const funds = [{ assetClass: "immobilier" as const }, { assetClass: "actions" as const }];
  it("vrai quand chaque classe cible a au moins un fonds", () => {
    expect(coversClassTargets(funds, { actions: 70, immobilier: 30 })).toBe(true);
  });
  it("faux quand une classe cible n'est plus servable (régression : portefeuille dégénéré 100 % immobilier)", () => {
    expect(coversClassTargets([{ assetClass: "immobilier" }], { actions: 70, obligations: 30 })).toBe(false);
  });
  it("ignore les classes à poids nul et l'absence de cibles", () => {
    expect(coversClassTargets([{ assetClass: "actions" }], { actions: 100, obligations: 0 })).toBe(true);
    expect(coversClassTargets([], undefined)).toBe(true);
  });
  it("parse esg, terMax et sriMax (borné 1 à 7)", () => {
    const p = paramsFromQuery(new URLSearchParams("contract=A::B&esg=art8&terMax=1.5&sriMax=9"));
    if ("error" in p) throw new Error("inattendu");
    expect(p.esg).toBe("art8");
    expect(p.terMax).toBeCloseTo(1.5, 9);
    expect(p.sriMax).toBe(7);
  });
  it("rejette un esg inconnu et un terMax non positif", () => {
    const p = paramsFromQuery(new URLSearchParams("contract=A::B&esg=vert&terMax=-1"));
    if ("error" in p) throw new Error("inattendu");
    expect(p.esg).toBeNull();
    expect(p.terMax).toBeNull();
  });
  it("parse les exclusions comme les inclusions (ISIN valides, en majuscules)", () => {
    const p = paramsFromQuery(new URLSearchParams("contract=A::B&exclude=fr0000000000,???,LU1111111111"));
    if ("error" in p) throw new Error("inattendu");
    expect(p.exclude).toEqual(["FR0000000000", "LU1111111111"]);
  });
  it("parse les exclusions sectorielles en écartant les valeurs inconnues", () => {
    const p = paramsFromQuery(new URLSearchParams("contract=A::B&exclusions=tabac,ARMES,inconnu,jeux"));
    if ("error" in p) throw new Error("inattendu");
    expect(p.exclusions).toEqual(["tabac", "armes", "jeux"]);
    const def = paramsFromQuery(new URLSearchParams("contract=A::B"));
    if ("error" in def) throw new Error("inattendu");
    expect(def.exclusions).toEqual([]);
  });
  it("parse la méthode de pondération (hrp), défaut sharpe", () => {
    const hrp = paramsFromQuery(new URLSearchParams("contract=A::B&method=HRP"));
    if ("error" in hrp) throw new Error("inattendu");
    expect(hrp.method).toBe("hrp");
    const def = paramsFromQuery(new URLSearchParams("contract=A::B"));
    if ("error" in def) throw new Error("inattendu");
    expect(def.method).toBe("sharpe");
    const junk = paramsFromQuery(new URLSearchParams("contract=A::B&method=foo"));
    if ("error" in junk) throw new Error("inattendu");
    expect(junk.method).toBe("sharpe");
  });
});

describe("shortlist", () => {
  function fund(isin: string, cls: FundInput["assetClass"], sharpe: number): FundInput {
    // expectedReturn/volatility choisis pour donner un score croissant avec `sharpe`
    return { isin, name: isin, assetClass: cls, expectedReturn: 0.02 + sharpe * 0.1, volatility: 0.1, sri: 4 };
  }
  it("ne réduit pas un univers déjà petit", () => {
    const funds = [fund("A", "actions", 1), fund("B", "obligations", 0.5)];
    expect(shortlist(funds, undefined, 0.02, 40)).toHaveLength(2);
  });
  it("borne au cap tout en couvrant chaque classe cible", () => {
    const funds: FundInput[] = [];
    for (let i = 0; i < 30; i++) funds.push(fund("EQ" + i, "actions", 30 - i));
    funds.push(fund("BOND1", "obligations", 0.1)); // faible score mais classe cible
    const sl = shortlist(funds, { actions: 70, obligations: 30 }, 0.02, 10);
    expect(sl.length).toBe(10);
    // la classe obligations doit être représentée malgré son score faible
    expect(sl.some((f) => f.assetClass === "obligations")).toBe(true);
  });
  it("répartit la présélection au prorata des cibles (60/20/20 → ~20/9/9 sur 40)", () => {
    // Le forfait de 8 par classe laissait le reliquat au score global, donc au
    // défensif : la présélection suit désormais la demande, comme le quota
    // d'univers. 40 candidats par classe : seuls les quotas décident.
    const funds: FundInput[] = [];
    for (let i = 0; i < 40; i++) funds.push(fund(`EQ${i}`, "actions", 40 - i));
    for (let i = 0; i < 40; i++) funds.push(fund(`OB${i}`, "obligations", 40 - i));
    for (let i = 0; i < 40; i++) funds.push(fund(`IM${i}`, "immobilier", 40 - i));
    const sl = shortlist(funds, { actions: 60, obligations: 20, immobilier: 20 }, 0.02, 40);
    const count = (c: string) => sl.filter((f) => f.assetClass === c).length;
    expect(sl).toHaveLength(40);
    // Plancher garanti pour chaque classe cible, majorité à la classe dominante.
    expect(count("actions")).toBeGreaterThanOrEqual(20);
    expect(count("obligations")).toBeGreaterThanOrEqual(8);
    expect(count("immobilier")).toBeGreaterThanOrEqual(8);
    expect(count("actions")).toBeGreaterThan(count("obligations"));
  });
});

describe("applyUcRetroShare", () => {
  const funds: FundInput[] = [
    { isin: "ACT", name: "ACT", assetClass: "actions", expectedReturn: 0.08, volatility: 0.12, ter: 0.018, retrocession: 0.009 },
    { isin: "ETF", name: "ETF", assetClass: "actions", expectedReturn: 0.08, volatility: 0.12, ter: 0.002, retrocession: 0 },
    { isin: "NOTER", name: "NOTER", assetClass: "actions", expectedReturn: 0.08, volatility: 0.12, ter: null, retrocession: null },
  ];
  it("applique le taux de convention aux fonds à rétrocession", () => {
    const out = applyUcRetroShare(funds, 0.6);
    expect(out[0].retrocession).toBeCloseTo(0.6 * 0.018, 9); // convention remplace l'estimation
    expect(out[1].retrocession).toBe(0); // indiciel : reste à 0
    expect(out[2].retrocession).toBeNull(); // frais inconnus : estimation conservée
  });
  it("sans taux, renvoie l'univers tel quel", () => {
    expect(applyUcRetroShare(funds, null)).toBe(funds);
    expect(applyUcRetroShare(funds, undefined)).toBe(funds);
  });
});

describe("paramsFromQuery — ucShare", () => {
  it("parse le taux de convention en pourcentage (borné 0–100)", () => {
    const p = paramsFromQuery(new URLSearchParams("contract=A::B&ucShare=50"));
    if ("error" in p) throw new Error("inattendu");
    expect(p.ucRetroShare).toBeCloseTo(0.5, 9);
    const over = paramsFromQuery(new URLSearchParams("contract=A::B&ucShare=250"));
    if ("error" in over) throw new Error("inattendu");
    expect(over.ucRetroShare).toBe(1);
  });
  it("absent ou invalide → null (estimation de place)", () => {
    const p = paramsFromQuery(new URLSearchParams("contract=A::B"));
    if ("error" in p) throw new Error("inattendu");
    expect(p.ucRetroShare).toBeNull();
    const bad = paramsFromQuery(new URLSearchParams("contract=A::B&ucShare=abc"));
    if ("error" in bad) throw new Error("inattendu");
    expect(bad.ucRetroShare).toBeNull();
  });
});

describe("CORRELATION_MIN_POINTS (seuil abaissé 26 → 13)", () => {
  it("vaut 13 (~3 mois hebdo)", () => {
    expect(CORRELATION_MIN_POINTS).toBe(13);
  });
  it("régression : un fonds de 13–25 points n'est plus écarté comme l'aurait fait l'ancien seuil 26", () => {
    const coverage = [{ isin: "NEW", n_points: 18 }, { isin: "OLD", n_points: 200 }];
    // Ancien seuil : NEW écarté (18 < 26). Nouveau seuil : NEW conservé (18 ≥ 13).
    expect(lowCoverageIsins(coverage, 26).has("NEW")).toBe(true);
    expect(lowCoverageIsins(coverage, CORRELATION_MIN_POINTS).has("NEW")).toBe(false);
  });
});

describe("lowCoverageIsins", () => {
  it("isole les fonds sous le seuil de points", () => {
    const weak = lowCoverageIsins(
      [
        { isin: "FR0000000001", n_points: 12 },
        { isin: "FR0000000002", n_points: 26 },
        { isin: "FR0000000003", n_points: 150 },
      ],
      26,
    );
    expect(weak.has("FR0000000001")).toBe(true);
    expect(weak.has("FR0000000002")).toBe(false); // au seuil = suffisant
    expect(weak.has("FR0000000003")).toBe(false);
  });

  it("tolère une couverture absente ou nulle", () => {
    expect(lowCoverageIsins(null, 26).size).toBe(0);
    expect(lowCoverageIsins(undefined, 26).size).toBe(0);
    expect(lowCoverageIsins([], 26).size).toBe(0);
  });
});

// Régression : le candidat laissé à 0 % par l'optimiseur reste dans
// `allocation.lines` (le reweight s'appuie dessus) mais ne fait pas partie du
// portefeuille. Il est exclu du compteur, de la présentation, de l'exposition,
// du backtest, du lien Frais et de la rémunération, et AUSSI de la matrice de
// corrélation montrée au client (sinon 7 supports sous un titre en annonçant 4).
// Les trois index dérivent tous du même tableau filtré.
describe("supports détenus et matrice de corrélation", () => {
  const lines = [
    { isin: "FR0000000001", name: "A", weight: 60 },
    { isin: "FR0000000002", name: "Candidat non retenu", weight: 0 },
    { isin: "FR0000000003", name: "C", weight: 40 },
  ];

  it("écarte les candidats laissés à 0 %", () => {
    expect(heldOnly(lines).map((l) => l.isin)).toEqual(["FR0000000001", "FR0000000003"]);
  });

  it("garde toutes les lignes quand aucune n'est à zéro", () => {
    const pleines = lines.filter((l) => l.weight > 0);
    expect(heldOnly(pleines)).toHaveLength(2);
  });

  const corrOf = (a: string, b: string): number | null =>
    a === b ? 1 : a < b ? 0.5 : 0.5;

  it("bâtit une matrice carrée à la dimension des supports détenus", () => {
    const m = buildCorrelationMatrix(heldOnly(lines), corrOf);
    expect(m).toHaveLength(2);
    expect(m.every((row) => row.length === 2)).toBe(true);
  });

  it("garde noms et matrice alignés : l'index i désigne le même support", () => {
    const held = heldOnly(lines);
    const m = buildCorrelationMatrix(held, corrOf);
    // La diagonale est la corrélation d'un support avec lui-même : 1 partout.
    // Un décalage d'index la casserait immédiatement.
    held.forEach((_, i) => expect(m[i][i]).toBe(1));
    expect(held.map((l) => l.name)).toEqual(["A", "C"]);
  });

  it("ne fait plus apparaître le support à 0 % dans la matrice", () => {
    const m = buildCorrelationMatrix(heldOnly(lines), corrOf);
    // 3 candidats, 2 détenus : la matrice ne doit pas être 3x3.
    expect(m).not.toHaveLength(3);
  });

  it("renvoie une matrice vide si rien n'est détenu", () => {
    expect(buildCorrelationMatrix(heldOnly([{ isin: "X", name: "X", weight: 0 }]), corrOf)).toEqual([]);
  });
});

// Régression : le conseiller cochait trois fonds au screener, les retrouvait bien dans
// « Supports imposés », lançait la construction — et ils n'étaient PAS dans le
// portefeuille. Aucun message ne le disait.
//
// Cause : `shortlist` plafonne l'univers à 40 candidats en classant par score,
// et ne connaissait pas les supports imposés. Ceux qui ne passaient pas la coupe
// étaient écartés AVANT que l'optimiseur ne les voie — il connaissait pourtant
// `mustInclude`, il ne recevait simplement plus les fonds.
describe("shortlist — un support imposé n'est jamais coupé", () => {
  /** Univers large et médiocre, plus un fonds imposé volontairement mal classé. */
  const univers = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      isin: `FR000000${String(i).padStart(4, "0")}`,
      name: `Fonds ${i}`,
      assetClass: "actions" as const,
      expectedReturn: 0.08,
      volatility: 0.12,
      sri: 4,
      ter: 0.005,
    }));

  const cancre = {
    isin: "IE00BQN1K786",
    name: "Le fonds que le conseiller a choisi",
    assetClass: "actions" as const,
    // Volontairement le plus mauvais du lot : sans la garde, il tombe.
    expectedReturn: 0.001,
    volatility: 0.9,
    sri: 7,
    ter: 0.03,
  };

  it("le retient même quand son score le condamne", () => {
    const funds = [...univers(80), cancre];
    const sansGarde = shortlist(funds, { actions: 100 }, 0.02, 40);
    expect(
      sansGarde.some((f) => f.isin === cancre.isin),
      "sans la garde, ce fonds doit bien être coupé (sinon le test ne prouve rien)",
    ).toBe(false);

    const avecGarde = shortlist(funds, { actions: 100 }, 0.02, 40, [cancre.isin]);
    expect(avecGarde.some((f) => f.isin === cancre.isin)).toBe(true);
  });

  it("respecte la casse de l'ISIN", () => {
    const funds = [...univers(80), cancre];
    const sl = shortlist(funds, { actions: 100 }, 0.02, 40, [cancre.isin.toLowerCase()]);
    expect(sl.some((f) => f.isin === cancre.isin)).toBe(true);
  });

  it("ne change rien quand l'univers tient déjà sous le plafond", () => {
    const funds = univers(5);
    expect(shortlist(funds, undefined, 0.02, 40, [funds[0].isin])).toHaveLength(5);
  });
});

// Suite du précédent : un support imposé atteint l'optimiseur — mais il peut en ressortir
// à 0 %. L'écran masque les lignes à poids nul (`shownActiveLines`), donc le
// conseiller en imposait trois, en voyait deux, et rien ne disait où était passé
// le troisième. On ne force PAS un poids — ce serait fausser l'optimisation.
// On le dit.
describe("un support imposé sans place est ANNONCÉ", () => {
  const fonds = (isin: string, mu: number, vol: number) => ({
    isin, name: `Fonds ${isin}`, assetClass: "actions" as const,
    expectedReturn: mu, volatility: vol, sri: 4, ter: 0.005,
  });

  it("nomme le support quand l'allocation ne lui laisse aucun poids", () => {
    // Un seul créneau, et un fonds imposé bien pire que les autres : il entre
    // dans la sélection (mustInclude) mais l'optimisation le met à zéro.
    const univers = [
      fonds("FR0000000001", 0.09, 0.11),
      fonds("FR0000000002", 0.085, 0.12),
      fonds("IE00BQN1K786", 0.0005, 0.85),
    ];
    const res = optimizeAllocation(univers, () => 0.2, {
      mustInclude: ["IE00BQN1K786"],
      minAssets: 2,
      maxAssets: 3,
      maxWeightPerFund: 0.6,
    });
    const impose = res.lines.find((l) => l.isin === "IE00BQN1K786");
    if (impose && impose.weight <= 0) {
      // Le cas visé : retenu mais sans poids → l'écran le masque, la note le dit.
      expect(res.notes.join(" "), "une note doit nommer le support laissé sans poids")
        .toContain("Support imposé sans place");
      expect(res.notes.join(" ")).toContain(impose.name);
    } else {
      // L'optimiseur lui a trouvé une place : c'est le bon cas, rien à annoncer.
      expect(res.notes.join(" ")).not.toContain("sans place");
    }
  });

  it("ne dit rien quand tous les imposés ont un poids", () => {
    const univers = [fonds("FR0000000001", 0.09, 0.11), fonds("FR0000000002", 0.085, 0.12)];
    const res = optimizeAllocation(univers, () => 0.2, {
      mustInclude: ["FR0000000001"],
      minAssets: 2,
      maxAssets: 2,
      maxWeightPerFund: 0.7,
    });
    expect(res.notes.join(" ")).not.toContain("sans place");
  });
});

// ─── universeQuotas : le quota d'univers suit la demande ─────────────────────
// Régression d'origine (Cardif Elite, 4 333 fonds, quota 600) : servi en
// complétude pure, le pool n'apportait AUCUN fonds immobilier ni aucun ETF
// émergent, et le moteur annonçait « aucun fonds disponible » sur un contrat
// qui en référence des dizaines.

describe("universeQuotas", () => {
  it("découpe le quota au prorata des cibles, avec un plancher par classe", () => {
    const q = universeQuotas(
      600,
      { actions: 60, obligations: 20, immobilier: 10, alternatif: 10 },
      ["monde", "europe", "emergents"],
    );
    expect(q.geoZones).toEqual(["monde", "europe", "emergents"]);
    expect(q.geoSlice).toBe(GEO_SLICE_MAX);
    expect(q.classQuotas).toEqual({ actions: 232, obligations: 104, immobilier: 72, alternatif: 72 });
    const total =
      q.geoSlice * q.geoZones.length +
      Object.values(q.classQuotas).reduce((s, n) => s + (n ?? 0), 0) +
      q.topUp;
    expect(total).toBe(600);
  });

  it("sans cible de classe : tout part en complétude pure, hors tranches géo", () => {
    const q = universeQuotas(600, undefined, ["emergents"]);
    expect(q.classQuotas).toEqual({});
    expect(q.geoSlice).toBe(GEO_SLICE_MAX);
    expect(q.topUp).toBe(560);
  });

  it("sans zone : aucune tranche géo, tout le quota va aux classes", () => {
    const q = universeQuotas(600, { actions: 100 }, []);
    expect(q.geoSlice).toBe(0);
    expect(q.classQuotas.actions).toBe(600);
    expect(q.topUp).toBe(0);
  });

  it("les tranches géo ne dépassent jamais le quart du quota", () => {
    const zones = ["monde", "europe", "zone_euro", "amerique_nord", "emergents", "asie", "france"];
    const q = universeQuotas(600, undefined, zones);
    expect(q.geoSlice * q.geoZones.length).toBeLessThanOrEqual(150);
  });

  it("ignore une zone hors vocabulaire", () => {
    const q = universeQuotas(600, undefined, ["mars"]);
    expect(q.geoZones).toEqual([]);
    expect(q.topUp).toBe(600);
  });

  it("ne dépasse jamais le quota, même sur un petit périmètre", () => {
    const q = universeQuotas(150, { actions: 33, obligations: 67 }, ["monde"]);
    const total =
      q.geoSlice * q.geoZones.length +
      Object.values(q.classQuotas).reduce((s, n) => s + (n ?? 0), 0) +
      q.topUp;
    expect(total).toBeLessThanOrEqual(150);
    // Chaque classe cible garde une vraie tranche.
    expect(q.classQuotas.actions ?? 0).toBeGreaterThan(0);
    expect(q.classQuotas.obligations ?? 0).toBeGreaterThan(0);
  });
});

// ─── markUnverifiedExclusions : le doute se dit, ligne à ligne ───────────────

describe("markUnverifiedExclusions", () => {
  const mkLine = (isin: string, weight = 10): AllocationLine => ({
    isin,
    name: isin,
    assetClass: "actions",
    weight,
    expectedReturn: 0.05,
    volatility: 0.1,
  });
  const mkFund = (isin: string, over: Partial<FundInput> = {}): FundInput => ({
    isin,
    name: isin,
    assetClass: "actions",
    expectedReturn: 0.05,
    volatility: 0.1,
    ...over,
  });

  it("marque un fonds exposé sans aucune preuve", () => {
    const lines = [mkLine("AAA")];
    markUnverifiedExclusions(lines, [mkFund("AAA")], ["tabac", "armes"]);
    expect(lines[0].exclusionsUnverified).toBe(true);
  });

  it("ne marque pas un fonds prouvé par label garant (ISR → tabac/armes)", () => {
    const lines = [mkLine("AAA")];
    markUnverifiedExclusions(lines, [mkFund("AAA", { labels: ["isr"] })], ["tabac", "armes"]);
    expect(lines[0].exclusionsUnverified).toBeUndefined();
  });

  it("ne marque pas un fonds prouvé par donnée EET positive", () => {
    const lines = [mkLine("AAA")];
    markUnverifiedExclusions(
      lines,
      [mkFund("AAA", { esgExclusions: { tobacco: true, controversial_weapons: true } })],
      ["tabac", "armes"],
    );
    expect(lines[0].exclusionsUnverified).toBeUndefined();
  });

  it("ne marque pas une classe structurellement non exposée (monétaire)", () => {
    const lines = [{ ...mkLine("AAA"), assetClass: "monetaire" as const }];
    markUnverifiedExclusions(lines, [mkFund("AAA", { assetClass: "monetaire" })], ["tabac"]);
    expect(lines[0].exclusionsUnverified).toBeUndefined();
  });

  it("ignore les lignes à poids nul et ne fait rien sans exclusion demandée", () => {
    const zero = [mkLine("AAA", 0)];
    markUnverifiedExclusions(zero, [mkFund("AAA")], ["tabac"]);
    expect(zero[0].exclusionsUnverified).toBeUndefined();

    const none = [mkLine("BBB")];
    markUnverifiedExclusions(none, [mkFund("BBB")], []);
    expect(none[0].exclusionsUnverified).toBeUndefined();
  });
});

// ─── shortlist : les zones demandées réservent leurs représentants ───────────

describe("shortlist — réserve des zones demandées", () => {
  // Régression (BNP Paribas Cardif, 08/2026) : 15 fonds émergents passaient
  // tous les filtres, la coupe à 40 au score les éliminait tous, et la zone
  // demandée arrivait à l'optimiseur sans AUCUN candidat.
  const mk = (isin: string, over: Partial<FundInput> = {}): FundInput => ({
    isin,
    name: isin,
    assetClass: "actions",
    expectedReturn: 0.08,
    volatility: 0.12,
    region: "world",
    ...over,
  });

  it("garde les meilleurs fonds actions d'une zone demandée malgré la coupe au score", () => {
    // 60 fonds monde à fort score + 3 émergents médiocres : sans réserve, la
    // coupe à 40 ne garde que du monde.
    const funds = [
      ...Array.from({ length: 60 }, (_, i) => mk(`W${i}`, { expectedReturn: 0.1 })),
      mk("EM1", { region: "emerging", expectedReturn: 0.03, volatility: 0.2 }),
      mk("EM2", { region: "china", expectedReturn: 0.03, volatility: 0.2 }),
      mk("EM3", { region: "india", expectedReturn: 0.03, volatility: 0.2 }),
    ];
    const zones = [{ zone: "emergents", regions: ["emerging", "china", "india", "brazil"] }];
    const sans = shortlist(funds, { actions: 100 }, 0.02, 40, []);
    expect(sans.some((f) => f.region === "emerging")).toBe(false);
    const avec = shortlist(funds, { actions: 100 }, 0.02, 40, [], zones);
    expect(avec.filter((f) => ["emerging", "china", "india"].includes(f.region ?? "")).length).toBe(3);
  });

  it("sans zone demandée, le comportement est inchangé", () => {
    const funds = Array.from({ length: 50 }, (_, i) => mk(`W${i}`));
    expect(shortlist(funds, { actions: 100 }, 0.02, 40, [])).toHaveLength(40);
  });
});

// ─── explainZoneGap : une zone absente dit POURQUOI ──────────────────────────
// Cas réel (BNP Paribas Cardif, 08/2026) : zones monde+europe+émergents avec
// durabilité Art. 8+ héritée du profil → « aucun fonds actions disponible »
// sans un mot sur la cause. Le conseiller ne savait pas quel curseur bouger.

describe("explainZoneGap", () => {
  const em = (isin: string, over: Record<string, unknown> = {}) => ({
    isin,
    name: isin,
    asset_class_broad: "action",
    region_normalized: "emerging",
    performance_3y: 20,
    volatility_3y: 15,
    sfdr_article: 6,
    ...over,
  });

  it("nomme la zone en clair, jamais par sa clé technique", () => {
    expect(explainZoneGap("amerique_nord", [em("A", { region_normalized: "world" })], {})).toMatch(
      /^Zone « Amérique du Nord » demandée/,
    );
    expect(explainZoneGap("emergents", [em("A")], {})).toMatch(/^Zone « Émergents » demandée/);
    // Les autres constats du moteur sur une zone passent aussi en clair.
    expect(zonesEnClair("Zone « zone_euro » demandée : impossible à représenter sans casser une autre contrainte.")).toBe(
      "Zone « Zone euro » demandée : impossible à représenter sans casser une autre contrainte.",
    );
    expect(zonesEnClair("Plafond de frais atteint.")).toBe("Plafond de frais atteint.");
  });

  it("zone jamais référencée dans l'univers", () => {
    const msg = explainZoneGap("emergents", [em("A", { region_normalized: "world" })], {});
    expect(msg).toContain("aucun fonds actions de cette zone n'est référencé");
  });

  it("nomme la durabilité quand elle écarte seule tous les fonds de la zone", () => {
    const msg = explainZoneGap("emergents", [em("A"), em("B")], { esg: "art8" });
    expect(msg).toContain("2 fonds actions de la zone");
    expect(msg).toContain("durabilité (Art. 8 minimum) en écarte 2");
  });

  it("nomme le plafond de frais avec sa valeur", () => {
    const msg = explainZoneGap("emergents", [em("A", { ongoing_charges: 0.025 })], { terMax: 1 });
    expect(msg).toContain("plafond de frais (1 %) en écarte 1");
  });

  it("compte les fonds sans données exploitables", () => {
    const rows = [em("A", { performance_3y: null, volatility_3y: null })];
    const msg = explainZoneGap("emergents", rows, {});
    // Sans perf ni vol, un fonds actions n'est pas optimisable : c'est la cause.
    expect(msg).toContain("1 sans données de performance ou de volatilité exploitables");
  });

  it("nomme la perte supportable déclarée", () => {
    const rows = [em("A", { max_drawdown_3y: -45 })];
    const msg = explainZoneGap("emergents", rows, { drawdownMax: 10 });
    expect(msg).toContain("perte supportable déclarée en écarte 1");
  });

  it("des candidats restants → la sélection n'a pas pu les loger", () => {
    const msg = explainZoneGap("emergents", [em("A")], {});
    expect(msg).toContain("restaient candidats");
    expect(msg).toContain("sans casser une autre contrainte");
  });

  it("cumule plusieurs causes dans un seul message", () => {
    // A n'est bloqué QUE par la durabilité, B QUE par les frais : chaque
    // contrainte relâchée seule libère un fonds, donc chacune est nommée.
    const rows = [em("A"), em("B", { sfdr_article: 9, ongoing_charges: 0.03 })];
    const msg = explainZoneGap("emergents", rows, { esg: "art9", terMax: 1 });
    expect(msg).toContain("durabilité (Art. 9) en écarte 1");
    expect(msg).toContain("plafond de frais (1 %) en écarte 1");
  });
});

// ─── explainClassGap : une classe absente dit POURQUOI ───────────────────────
// Cas réel : cibles 52/26/10,5/10,5 avec frais ≤ 2 % → « aucun fonds
// disponible pour la classe immobilier, poids redistribué », sans un mot sur la
// cause. Les seuls supports immobiliers du pool étaient des SCPI, dont les
// frais courants (4 à 13 %, prélevés sur les loyers) passent tout plafond.

describe("explainClassGap", () => {
  const scpi = (isin: string, over: Record<string, unknown> = {}) => ({
    isin,
    name: isin,
    asset_class_broad: "immobilier",
    product_type: "scpi",
    region_normalized: "france",
    performance_3y: 4.2,
    volatility_3y: 2,
    track_record_years: 20,
    aum_eur: 3_000_000_000,
    risk_score: 3,
    ...over,
  });

  it("classe jamais référencée dans l'univers", () => {
    const msg = explainClassGap(
      "immobilier",
      10.5,
      [scpi("A", { asset_class_broad: "action", product_type: "opcvm" })],
      {},
    );
    expect(msg).toContain("Classe « Immobilier (SCPI / SCI) » demandée (10,5 % cible)");
    expect(msg).toContain("aucun support de cette classe n'est référencé");
  });

  // Le plafond de frais n'est pas opposé aux SCPI : il ne peut donc pas être la
  // cause de leur absence, et le diagnostic ne doit pas l'accuser à tort.
  it("n'accuse plus le plafond de frais quand les supports sont des SCPI", () => {
    const rows = [scpi("A", { ongoing_charges: 0.12 }), scpi("B", { ongoing_charges: 0.047 })];
    const msg = explainClassGap("immobilier", 10.5, rows, { terMax: 2 });
    expect(msg).not.toContain("plafond de frais");
  });

  it("nomme le plafond de frais quand il écarte un véhicule qui n'en est pas exempté", () => {
    const rows = [
      scpi("A", { product_type: "opci", ongoing_charges: 0.12 }),
      scpi("B", { product_type: "opci", ongoing_charges: 0.047 }),
    ];
    const msg = explainClassGap("immobilier", 10.5, rows, { terMax: 2 });
    expect(msg).toContain("2 supports de cette classe dans cet univers");
    expect(msg).toContain("plafond de frais (2 %) en écarte 2");
  });

  it("nomme les zones demandées quand elles écartent toute la classe actions", () => {
    // Le filtre de zone ne s'applique qu'aux actions (un fonds immobilier n'est
    // pas jugé sur sa région) : c'est donc sur cette classe qu'il peut trancher.
    const rows = [
      scpi("A", { asset_class_broad: "action", product_type: "opcvm", region_normalized: "japan" }),
    ];
    const msg = explainClassGap("actions", 60, rows, { geographies: ["zone_euro"] });
    expect(msg).toContain("zones géographiques demandées en écarte 1");
  });

  it("compte les supports sans données exploitables", () => {
    // Sur une classe LIQUIDE : sans perf ni vol, le fonds n'est pas optimisable.
    // (L'immobilier, illiquide, retombe lui sur les hypothèses de classe.)
    const rows = [
      scpi("A", {
        asset_class_broad: "obligation",
        product_type: "opcvm",
        performance_3y: null,
        volatility_3y: null,
      }),
    ];
    const msg = explainClassGap("obligations", 26, rows, {});
    expect(msg).toContain("1 sans données de performance ou de volatilité exploitables");
  });

  it("des candidats restants → la présélection ne les a pas logés", () => {
    const msg = explainClassGap("immobilier", 10, [scpi("A", { ongoing_charges: 0.005 })], {});
    expect(msg).toContain("restaient candidats");
    expect(msg).toContain("présélection");
  });

  it("le poids cible s'écrit en français, virgule comprise", () => {
    const msg = explainClassGap("alternatif", 10.5, [], {});
    expect(msg).toContain("Classe « Alternatif (Private Equity) » demandée (10,5 % cible)");
    expect(msg).toContain("poids redistribué");
  });
});

// Contrepartie de l'exemption de plafond des SCPI : le conseiller qui a posé un
// plafond doit lire quels supports sont passés outre, et pourquoi.
describe("noteScpiHorsPlafond", () => {
  const ligne = (isin: string, over: Partial<AllocationLine> = {}): AllocationLine => ({
    isin,
    name: isin,
    assetClass: "immobilier",
    weight: 10,
    expectedReturn: 0.04,
    volatility: 0.06,
    ...over,
  });
  const fonds = (isin: string, productType: string): FundInput => ({
    isin,
    name: isin,
    assetClass: "immobilier",
    expectedReturn: 0.04,
    volatility: 0.06,
    productType,
  });

  it("nomme la SCPI retenue, ses frais et la raison", () => {
    const msg = noteScpiHorsPlafond(
      [ligne("SCPI1", { name: "SCPI Rivoli", ter: 0.043 })],
      [fonds("SCPI1", "scpi")],
      2,
    );
    expect(msg).toContain("Plafond de frais de 2 %");
    expect(msg).toContain("SCPI Rivoli (4,3 %)");
    expect(msg).toContain("a été retenue au-delà");
    expect(msg).toContain("loyers");
  });

  it("accorde au pluriel quand plusieurs SCPI passent outre", () => {
    const msg = noteScpiHorsPlafond(
      [ligne("A", { name: "SCPI A", ter: 0.043 }), ligne("B", { name: "SCPI B", ter: 0.081 })],
      [fonds("A", "scpi"), fonds("B", "scpi")],
      2,
    );
    expect(msg).toContain("SCPI A (4,3 %), SCPI B (8,1 %) ont été retenues au-delà");
  });

  it("se tait sans plafond posé", () => {
    expect(
      noteScpiHorsPlafond([ligne("A", { ter: 0.08 })], [fonds("A", "scpi")], null),
    ).toBeNull();
  });

  it("se tait quand la SCPI retenue est SOUS le plafond", () => {
    expect(
      noteScpiHorsPlafond([ligne("A", { ter: 0.004 })], [fonds("A", "scpi")], 2),
    ).toBeNull();
  });

  it("ignore les lignes non détenues (poids nul)", () => {
    expect(
      noteScpiHorsPlafond([ligne("A", { ter: 0.08, weight: 0 })], [fonds("A", "scpi")], 2),
    ).toBeNull();
  });

  it("ne parle que des véhicules exemptés, jamais d'un fonds au-dessus du plafond", () => {
    expect(
      noteScpiHorsPlafond([ligne("A", { ter: 0.08 })], [fonds("A", "opcvm")], 2),
    ).toBeNull();
  });

  // COUTURE : StudioResults filtre les notes à afficher sur ce préfixe exact
  // (le flot du moteur n'est pas rendu à l'écran). Changer le libellé sans
  // changer le filtre ferait disparaître la carte EN SILENCE — le conseiller
  // reprendrait une SCPI au-dessus de son plafond sans en être averti.
  it("commence par le préfixe sur lequel l'écran filtre les notes affichées", () => {
    const msg = noteScpiHorsPlafond(
      [ligne("A", { name: "SCPI A", ter: 0.043 })],
      [fonds("A", "scpi")],
      2,
    );
    expect(msg?.startsWith("Plafond de frais de ")).toBe(true);
  });

  it("se tait sur une ligne sans frais connus, ou sans fonds correspondant", () => {
    expect(noteScpiHorsPlafond([ligne("A", { ter: null })], [fonds("A", "scpi")], 2)).toBeNull();
    expect(noteScpiHorsPlafond([ligne("A", { ter: 0.08 })], [], 2)).toBeNull();
  });
});
