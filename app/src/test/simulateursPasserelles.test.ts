import { describe, it, expect } from "vitest";
import { SIMULATEURS, SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";
import { carryValues, sortiesFor } from "@/lib/simulateurs/handoff";
import { defaultValues } from "@/lib/simulateurs/types";

// Le graphe des passerelles « Aller plus loin » : chaque résultat doit proposer
// une suite, et chaque suite doit exister. Un id mal orthographié ne casse rien
// à la compilation, il fait juste disparaître une carte en silence.

describe("passerelles entre simulateurs", () => {
  it("chaque simulateur propose au moins une suite", () => {
    const orphelins = SIMULATEURS.filter((d) => !d.related?.length).map((d) => d.id);
    expect(orphelins).toEqual([]);
  });

  it("chaque suite désigne un simulateur qui existe", () => {
    const inconnus = SIMULATEURS.flatMap((d) =>
      (d.related ?? []).filter((r) => !SIMULATEUR_BY_ID[r]).map((r) => `${d.id} → ${r}`),
    );
    expect(inconnus).toEqual([]);
  });

  it("aucun simulateur ne se propose lui-même", () => {
    const boucles = SIMULATEURS.filter((d) => d.related?.includes(d.id)).map((d) => d.id);
    expect(boucles).toEqual([]);
  });

  it("aucune suite n'est proposée deux fois", () => {
    const doublons = SIMULATEURS.filter(
      (d) => new Set(d.related ?? []).size !== (d.related ?? []).length,
    ).map((d) => d.id);
    expect(doublons).toEqual([]);
  });

  it("reporte les grandeurs partagées d'un simulateur à l'autre", () => {
    // Les chaînes qui portent vraiment une grandeur commune. Le nombre est un
    // plancher : ajouter une sémantique juste ne doit pas faire tomber le test.
    const attendu: [string, string, number][] = [
      ["epargne-capitalisation", "comparateur-enveloppes", 4],
      ["impot-revenu", "per-economie-impot", 4],
      ["epargne-capitalisation", "retraite-deficit", 3],
      ["deficit-foncier", "lmnp", 2],
      ["scpi", "credit-immobilier", 2],
      ["lmnp", "plus-value-immobiliere", 1],
      ["scpi", "comparateur-enveloppes", 1],
    ];
    for (const [src, dst, plancher] of attendu) {
      const from = SIMULATEUR_BY_ID[src];
      const to = SIMULATEUR_BY_ID[dst];
      expect(from, src).toBeTruthy();
      expect(to, dst).toBeTruthy();
      // Un dossier RENSEIGNÉ, et non `defaultValues` : depuis que les champs
      // client partent vides (montants, durées, âges, TMI), les défauts ne
      // couvrent plus que les hypothèses de marché — le report n'aurait plus
      // rien à porter, et le test mesurerait le vide au lieu de la passerelle.
      const rempli = Object.fromEntries(
        from.fields.map((f) => [
          f.key,
          f.default !== undefined
            ? f.default
            : f.type === "eur" ? 100_000
            : f.type === "int" ? 10
            : f.type === "pct" ? 3
            : f.type === "bool" ? false
            : f.options?.[0]?.value ?? "",
        ]),
      );
      const repris = carryValues(from, to, rempli);
      expect(Object.keys(repris).length, `${src} → ${dst}`).toBeGreaterThanOrEqual(plancher);
    }
  });

  it("ne reporte jamais une durée de crédit dans un horizon de placement", () => {
    // Garde explicite : la charte interdit de confondre les deux grandeurs.
    const credit = SIMULATEUR_BY_ID["credit-immobilier"];
    const epargne = SIMULATEUR_BY_ID["epargne-capitalisation"];
    const repris = carryValues(credit, epargne, defaultValues(credit));
    expect(repris.duree).toBeUndefined();
  });
});

// Sens inverse : d'un résultat de simulateur vers les onglets qui prolongent le
// chiffre. Sans lui, le portefeuille et les frais renvoyaient vers un simulateur
// qui ne renvoyait nulle part — le parcours se terminait sur le résultat.
describe("sorties d'un simulateur vers les autres onglets", () => {
  it("n'en propose que sur les simulateurs qui manipulent un capital à placer", () => {
    const avecSortie = SIMULATEURS.filter(
      (d) => sortiesFor(d, defaultValues(d)).length > 0,
    ).map((d) => d.id);
    // `rente-viagere` y entre : son champ « capital à
    // convertir » porte la sémantique `capital_initial`, et le parcours
    // « combien de rente ce capital sert-il ? puis que vaudrait-il placé ? »
    // est précisément celui que ces sorties servent à ouvrir.
    expect(avecSortie.sort()).toEqual(
      ["comparateur-enveloppes", "epargne-capitalisation", "rente-viagere", "retraite-deficit", "scpi"].sort(),
    );
  });

  it("n'en propose aucune sur un calcul sans capital à placer", () => {
    const def = SIMULATEUR_BY_ID["nue-propriete"];
    expect(sortiesFor(def, defaultValues(def))).toEqual([]);
  });

  it("transporte le capital saisi vers les frais", () => {
    const def = SIMULATEUR_BY_ID["epargne-capitalisation"];
    const champ = def.fields.find((f) => f.semantic === "capital_initial")!;
    const sorties = sortiesFor(def, { ...defaultValues(def), [champ.key]: 250_000 });
    expect(sorties.find((s) => s.label === "Chiffrer les frais")?.href).toBe("/frais?montant=250000");
  });

  it("laisse le lien des frais nu quand aucun capital n'est saisi", () => {
    const def = SIMULATEUR_BY_ID["epargne-capitalisation"];
    const champ = def.fields.find((f) => f.semantic === "capital_initial")!;
    const sorties = sortiesFor(def, { ...defaultValues(def), [champ.key]: 0 });
    expect(sorties.find((s) => s.label === "Chiffrer les frais")?.href).toBe("/frais");
  });

  // RENVERSE la règle d'avant (« le portefeuille se pilote par le profil, son
  // lien reste nu ») : le formulaire de profil lit désormais `?amount&horizon`,
  // le pré-remplissage promis existe donc pour de bon.
  it("transporte montant et horizon vers le portefeuille", () => {
    const def = SIMULATEUR_BY_ID["epargne-capitalisation"];
    const capital = def.fields.find((f) => f.semantic === "capital_initial")!;
    const horizon = def.fields.find((f) => f.semantic === "horizon_annees")!;
    const sorties = sortiesFor(def, {
      ...defaultValues(def),
      [capital.key]: 250_000,
      [horizon.key]: 12,
    });
    const vers = sorties.find((s) => s.label === "Construire le portefeuille avec ces montants");
    expect(vers?.href).toBe("/portefeuille?amount=250000&horizon=12");
  });

  it("laisse le lien du portefeuille nu quand aucun capital n'est connu", () => {
    const def = SIMULATEUR_BY_ID["epargne-capitalisation"];
    const champ = def.fields.find((f) => f.semantic === "capital_initial")!;
    const sorties = sortiesFor(def, { ...defaultValues(def), [champ.key]: 0 });
    expect(sorties.find((s) => s.label === "Construire un portefeuille")?.href).toBe("/portefeuille");
  });

  // Le bilan patrimonial n'a AUCUN champ de capital : son montant à placer est
  // dérivé par le calcul (`produced`). Sans cette source, la première étape du
  // parcours — celle qui donne le montant — était la seule à ne mener nulle part.
  it("ouvre les sorties d'un simulateur dont le capital est DÉRIVÉ", () => {
    const def = SIMULATEUR_BY_ID["bilan-patrimonial"];
    expect(def.fields.some((f) => f.semantic === "capital_initial")).toBe(false);
    expect(sortiesFor(def, defaultValues(def))).toEqual([]);
    const sorties = sortiesFor(def, defaultValues(def), { capital_initial: 110_000 });
    expect(sorties.find((s) => s.label === "Chiffrer les frais")?.href).toBe("/frais?montant=110000");
    expect(sorties.find((s) => s.label === "Construire le portefeuille avec ces montants")?.href)
      .toBe("/portefeuille?amount=110000");
  });

  it("le capital SAISI prime sur le capital dérivé", () => {
    const def = SIMULATEUR_BY_ID["epargne-capitalisation"];
    const champ = def.fields.find((f) => f.semantic === "capital_initial")!;
    const sorties = sortiesFor(def, { ...defaultValues(def), [champ.key]: 90_000 }, { capital_initial: 5_000 });
    expect(sorties.find((s) => s.label === "Chiffrer les frais")?.href).toBe("/frais?montant=90000");
  });

  // Toute cible doit être une route réelle de l'app, pas un chemin inventé.
  it("ne pointe que vers des routes existantes", () => {
    const cibles = new Set(
      SIMULATEURS.flatMap((d) => sortiesFor(d, defaultValues(d))).map(
        (s) => s.href.split("?")[0],
      ),
    );
    expect([...cibles].sort()).toEqual(["/frais", "/portefeuille"]);
  });
});
