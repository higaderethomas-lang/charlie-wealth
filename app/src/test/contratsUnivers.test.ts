import { describe, it, expect } from "vitest";
import type { Support } from "@/lib/contrats/donnees";
import {
  cheminComparaison,
  cheminContrat,
  cheminRechercheContrat,
  couleurClasse,
  libelleClasse,
  meilleure,
} from "@/lib/contrats/libelles";
import {
  classesPresentes,
  colonnesRenseignees,
  mediane,
  meilleursParClasse,
  supportsCommuns,
  trierSupports,
} from "@/lib/contrats/univers";
import { graduations } from "@/components/contrats/CarteRisqueRendement";
import { CLASS_COLORS, CLASS_COLOR_FALLBACK } from "@/lib/chartColors";

function s(p: Partial<Support>): Support {
  return {
    isin: p.isin ?? Math.random().toString(36),
    nom: "F",
    type: "opcvm",
    classe: "equity",
    categorie: null,
    gestionnaire: null,
    sri: 4,
    sfdr: 8,
    frais: 1.5,
    retro: null,
    perf1: 5,
    perf3: 6,
    perf5: 5,
    vol3: 12,
    sharpe3: 0.5,
    perteMax3: -10,
    ...p,
  };
}

describe("libellés des contrats", () => {
  it("classe d'actifs : anglais et français donnent le même libellé", () => {
    expect(libelleClasse("equity")).toBe("Actions");
    expect(libelleClasse("action")).toBe("Actions");
    expect(libelleClasse("Monétaire")).toBe("Monétaire");
    expect(libelleClasse("money_market")).toBe("Monétaire");
    expect(libelleClasse("real estate")).toBe("Immobilier");
    expect(libelleClasse("infrastructure")).toBe("Infrastructure");
    expect(libelleClasse(null)).toBe("Non classé");
    expect(libelleClasse("")).toBe("Non classé");
  });

  it("couleur de classe tirée de la palette unique", () => {
    expect(couleurClasse("Actions")).toBe(CLASS_COLORS.actions);
    expect(couleurClasse("Infrastructure")).toBe(CLASS_COLOR_FALLBACK);
    // Régression : non classé et diversifié partageaient le même gris foncé.
    expect(couleurClasse("Non classé")).not.toBe(couleurClasse("Diversifié"));
  });

  it("chemins : clé encodée, comparaison ordonnée, recherche filtrée sur le contrat", () => {
    expect(cheminContrat("AXA France::Contrat A/B")).toBe("/contrats/AXA%20France%3A%3AContrat%20A%2FB");
    expect(cheminComparaison(["A::x", "B::y"])).toBe("/contrats/comparer?c=A%3A%3Ax&c=B%3A%3Ay");
    expect(cheminRechercheContrat("A::x")).toBe("/recherche/resultat?contracts=A%3A%3Ax");
  });

  it("meilleure valeur : rien à départager sous deux valeurs ou à égalité", () => {
    expect(meilleure([0.5, null, 0.8], "haut")).toBe(0.8);
    expect(meilleure([0.5, 0.8], "bas")).toBe(0.5);
    expect(meilleure([0.5, null], "haut")).toBeNull();
    expect(meilleure([1, 1], "haut")).toBeNull();
  });
});

describe("univers d'unités de compte", () => {
  const a = s({ isin: "A", nom: "Alpha", sharpe3: 0.9, vol3: 15, frais: 2, perteMax3: -20 });
  const b = s({ isin: "B", nom: "Beta", sharpe3: 0.4, vol3: 8, frais: 0.5, perteMax3: -5 });
  const c = s({ isin: "C", nom: "Gamma", sharpe3: null, vol3: null, frais: null, perteMax3: null });

  it("tri : meilleur d'abord selon la colonne, manquant en fin, sens inversable", () => {
    expect(trierSupports([b, c, a], "sharpe3").map((x) => x.isin)).toEqual(["A", "B", "C"]);
    expect(trierSupports([a, c, b], "vol3").map((x) => x.isin)).toEqual(["B", "A", "C"]);
    expect(trierSupports([a, c, b], "frais").map((x) => x.isin)).toEqual(["B", "A", "C"]);
    expect(trierSupports([a, b], "perteMax3").map((x) => x.isin)).toEqual(["B", "A"]);
    expect(trierSupports([b, c, a], "sharpe3", true).map((x) => x.isin)).toEqual(["B", "A", "C"]);
    const n1 = s({ nom: "Zeta", sharpe3: null });
    const n2 = s({ nom: "Eta", sharpe3: null });
    expect(trierSupports([n1, n2], "sharpe3").map((x) => x.nom)).toEqual(["Eta", "Zeta"]);
    const e1 = s({ nom: "Zeta", sharpe3: 1 });
    const e2 = s({ nom: "Eta", sharpe3: 1 });
    expect(trierSupports([e1, e2], "sharpe3").map((x) => x.nom)).toEqual(["Eta", "Zeta"]);
  });

  it("classes présentes, de la plus fournie à la moins fournie", () => {
    expect(classesPresentes([a, b, s({ classe: "bond" }), s({ classe: null })])).toEqual([
      { classe: "Actions", n: 2 },
      { classe: "Non classé", n: 1 },
      { classe: "Obligations", n: 1 },
    ]);
  });

  it("meilleurs par classe : seuil de supports notés, non classés écartés, tri au Sharpe", () => {
    const actions = [0.2, 0.9, 0.5, 0.7].map((v, i) => s({ isin: `E${i}`, sharpe3: v }));
    const oblig = [1.5, 2].map((v, i) => s({ isin: `O${i}`, classe: "bond", sharpe3: v }));
    const nc = [3, 3, 3].map((v, i) => s({ isin: `N${i}`, classe: null, sharpe3: v }));
    const r = meilleursParClasse([...actions, ...oblig, ...nc, c]);
    expect(r).toEqual([{ classe: "Actions", supports: [actions[1], actions[3], actions[2]] }]);
    expect(meilleursParClasse([...actions, ...oblig], { minParClasse: 2, parClasse: 1 })).toEqual([
      { classe: "Actions", supports: [actions[1]] },
      { classe: "Obligations", supports: [oblig[1]] },
    ]);
  });

  it("médiane, colonnes renseignées, supports communs", () => {
    expect(mediane([3, null, 1, 2])).toBe(2);
    expect(mediane([4, 1, 3, 2])).toBe(2.5);
    expect(mediane([null])).toBeNull();
    expect(colonnesRenseignees([a, c], ["sharpe3", "retro"])).toEqual(["sharpe3"]);
    expect(supportsCommuns([[a, b], [b, c], [b, a]])).toBe(1);
    expect(supportsCommuns([[a], [c]])).toBe(0);
    expect(supportsCommuns([])).toBe(0);
  });

  it("graduations rondes, sans zéro négatif", () => {
    expect(graduations(0, 30)).toEqual([0, 10, 20, 30]);
    const g = graduations(-1.1, 4.3);
    expect(g.every((v) => !Object.is(v, -0))).toBe(true);
    expect(g).toContain(0);
  });
});
