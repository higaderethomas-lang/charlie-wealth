import { describe, it, expect } from "vitest";
import {
  profileFromSri,
  fundRationale,
  sriDistribution,
  sfdrDistribution,
  buildPresentation,
  officialLabels,
  weightedTer,
  weightedTerDetail,
} from "../lib/allocationRationale";
import type { AllocationResult, AllocationLine } from "../lib/optimizer";

function line(over: Partial<AllocationLine> & { isin: string }): AllocationLine {
  return {
    name: over.isin,
    assetClass: "actions",
    category: null,
    weight: 10,
    sri: 4,
    sfdr: 8,
    ter: 0.01,
    expectedReturn: 0.08,
    volatility: 0.12,
    ...over,
  };
}

function result(): AllocationResult {
  const lines: AllocationLine[] = [
    line({ isin: "EQ1", name: "ETF S&P 500", category: "Actions USA", weight: 35, assetClass: "actions", sri: 5, sfdr: 6, ter: 0.0015, expectedReturn: 0.14, volatility: 0.17 }),
    line({ isin: "BD1", name: "Crédit IG", category: "Obligations Crédit", weight: 30, assetClass: "obligations", sri: 3, sfdr: 8, ter: 0.006, expectedReturn: 0.04, volatility: 0.05 }),
    line({ isin: "FE1", name: "Fonds Euros", category: "Fonds Euros", weight: 25, assetClass: "fonds_euros", sri: null, sfdr: 6, ter: 0, expectedReturn: 0.03, volatility: 0.005 }),
    line({ isin: "CR1", name: "Bitcoin ETP", category: "Crypto-actifs", weight: 10, assetClass: "crypto", sri: 7, sfdr: 6, ter: 0.02, expectedReturn: 0.3, volatility: 0.7 }),
  ];
  return {
    lines,
    method: "sharpe" as const,
    expectedReturn: 0.078,
    volatility: 0.09,
    sharpe: 0.64,
    weightedSri: 4.1,
    classWeights: { actions: 35, obligations: 30, fonds_euros: 25, crypto: 10 },
    diversification: { effectiveHoldings: 3.4, averageCorrelation: 0.15, averageCorrelationRobust: 0.15, assetClasses: 4 },
    notes: [],
  };
}

describe("profileFromSri", () => {
  it("mappe le SRI moyen sur un profil", () => {
    expect(profileFromSri(2)).toBe("Prudent");
    expect(profileFromSri(3)).toBe("Modéré");
    expect(profileFromSri(4)).toBe("Équilibré");
    expect(profileFromSri(5)).toBe("Dynamique");
    expect(profileFromSri(6.5)).toBe("Offensif");
  });
  it("renvoie « Sur mesure » si SRI inconnu", () => {
    expect(profileFromSri(null)).toBe("Sur mesure");
  });
});

describe("fundRationale", () => {
  it("mentionne la catégorie, le rôle, le couple rendement/risque et le poids", () => {
    const txt = fundRationale(
      line({ isin: "EQ1", name: "ETF S&P 500", category: "Actions USA", weight: 35, expectedReturn: 0.14, volatility: 0.17, sri: 5 }),
    );
    expect(txt).toContain("Actions USA");
    expect(txt).toMatch(/14 %/);
    expect(txt).toMatch(/17 %/);
    expect(txt).toMatch(/SRI 5/);
    expect(txt).toMatch(/35 %/);
    expect(txt.toLowerCase()).toContain("conviction"); // poids ≥ 15
  });
  it("détecte l'ETF comme gestion indicielle", () => {
    const txt = fundRationale(line({ isin: "X", category: "ETF Actions Monde", weight: 5 }));
    expect(txt.toLowerCase()).toContain("indicielle");
    expect(txt.toLowerCase()).toContain("mesurée"); // poids < 7
  });
  it("signale l'Article 9 SFDR", () => {
    const txt = fundRationale(line({ isin: "X", sfdr: 9 }));
    expect(txt).toContain("Article 9");
  });
  it("décrit le fonds euros comme socle à capital garanti", () => {
    const txt = fundRationale(line({ isin: "FE", assetClass: "fonds_euros", sri: null, weight: 20 })).toLowerCase();
    // On vérifie ce que la phrase DIT, pas l'adjectif qui l'ornait : « socle
    // défensif à capital garanti » disait deux fois la même chose.
    expect(txt).toContain("socle");
    expect(txt).toContain("capital garanti");
  });

  // Un fonds peut être labellisé ET Article 6 (deux référentiels indépendants).
  // Sans cette phrase, un support retenu sous la préférence « Labellisé »
  // n'afficherait que son SFDR, sans lien avec pourquoi il a été choisi.
  it("mentionne le(s) label(s) officiel(s) de durabilité quand ils sont présents", () => {
    const txt = fundRationale(line({ isin: "X", sfdr: 6, labels: ["isr"] }));
    expect(txt).toContain("Label ISR");
  });
  it("ne mentionne aucun label quand il n'y en a pas", () => {
    const txt = fundRationale(line({ isin: "X", labels: null }));
    expect(txt).not.toContain("Label");
  });
});

describe("officialLabels", () => {
  it("ne retient que les labels officiels (isr/greenfin/finansol), pas les tags d'exclusion", () => {
    const labels = officialLabels(line({ isin: "X", labels: ["isr", "excl-tabac", "greenfin"] }));
    expect(labels).toEqual(["Label ISR", "Label Greenfin"]);
  });
  it("compare sans tenir compte de la casse (la base porte « isr » et « ISR »)", () => {
    expect(officialLabels(line({ isin: "X", labels: ["ISR"] }))).toEqual(["Label ISR"]);
  });
  it("renvoie un tableau vide si aucun label officiel", () => {
    expect(officialLabels(line({ isin: "X", labels: ["excl-tabac"] }))).toEqual([]);
    expect(officialLabels(line({ isin: "X", labels: null }))).toEqual([]);
  });
});

describe("sriDistribution", () => {
  it("répartit les poids dans les buckets 1–7 et ignore les SRI nuls", () => {
    const dist = sriDistribution(result().lines);
    expect(dist).toHaveLength(7);
    expect(dist[4].weight).toBeCloseTo(35, 1); // SRI 5 → ETF 35%
    expect(dist[2].weight).toBeCloseTo(30, 1); // SRI 3 → crédit 30%
    expect(dist[6].weight).toBeCloseTo(10, 1); // SRI 7 → crypto 10%
    const total = dist.reduce((s, b) => s + b.weight, 0);
    expect(total).toBeCloseTo(75, 1); // fonds euros SRI null exclu (25%)
  });
});

describe("sfdrDistribution", () => {
  // La clé n'est pas « 8 ou 9, sinon 6 » : un support sans article renseigné
  // n'est pas compté en Article 6, sinon le portefeuille affirmerait au client
  // une classification que personne n'a déclarée. Un article 6 se DÉCLARE ; une
  // absence, non.
  // 🛑 Les fixtures doivent contenir un article nul pour que le repli soit
  // réellement exercé : des lignes toutes à sfdr: 6 ne vérifient qu'un
  // regroupement d'articles 6 réels.
  it("regroupe les articles réellement déclarés", () => {
    const dist = sfdrDistribution(result().lines);
    expect(dist.find((d) => d.article === 8)!.weight).toBeCloseTo(30, 1);
    expect(dist.find((d) => d.article === 6)!.weight).toBeCloseTo(70, 1);
    expect(dist.find((d) => d.article === "n/a")).toBeUndefined();
    const total = dist.reduce((s, d) => s + d.weight, 0);
    expect(total).toBeCloseTo(100, 1);
  });

  it("range un article ABSENT dans son propre seau, jamais en Article 6", () => {
    const lignes = result().lines.map((l, i) =>
      i === 0 ? { ...l, sfdr: null } : l,
    );
    const dist = sfdrDistribution(lignes as never);
    const inconnu = dist.find((d) => d.article === "n/a");
    expect(inconnu).toBeDefined();
    expect(inconnu!.weight).toBeCloseTo(35, 1); // l'ETF S&P 500, 35 %
    // Le poids de l'inconnu ne doit PAS avoir grossi l'Article 6.
    expect(dist.find((d) => d.article === 6)!.weight).toBeCloseTo(35, 1);
  });

  it("classe 9, 8, 6 puis l'inconnu — Number(« n/a ») vaut NaN et casserait le tri", () => {
    const l = (sfdr: number | null, weight: number) => ({
      ...result().lines[0], sfdr, weight,
    });
    const dist = sfdrDistribution([l(6, 10), l(null, 20), l(9, 30), l(8, 40)] as never);
    expect(dist.map((d) => d.article)).toEqual([9, 8, 6, "n/a"]);
  });
});

describe("buildPresentation", () => {
  it("génère toutes les sections du template", () => {
    const p = buildPresentation(result(), {
      contractName: "Cardif ELITE",
      universeSize: 1400,
      asOfLabel: "Février 2026",
      advisorName: "Charlie Gestion Privée",
    });
    expect(p.title).toContain("Cardif ELITE");
    expect(p.headline.supports).toBe(4);
    expect(p.headline.profileLabel).toBe("Équilibré");
    expect(p.objectives.length).toBeGreaterThanOrEqual(4);
    expect(p.classBreakdown[0].weight).toBeGreaterThanOrEqual(p.classBreakdown[1].weight); // trié
    expect(p.perFundRationale).toHaveLength(4);
    expect(p.perFundRationale.every((r) => r.text.length > 0)).toBe(true);
    expect(p.convictions.length).toBeGreaterThanOrEqual(3);
    expect(p.riskProfile.sfdrDistribution.length).toBeGreaterThan(0);
    expect(p.disclaimers.some((d) => d.includes("MIF II"))).toBe(true);
  });

  it("déduit le profil depuis le SRI si non fourni", () => {
    const p = buildPresentation(result(), { contractName: "X" });
    expect(p.headline.profileLabel).toBe("Équilibré");
  });

  it("est déterministe", () => {
    const a = buildPresentation(result(), { contractName: "X" });
    const b = buildPresentation(result(), { contractName: "X" });
    expect(a).toEqual(b);
  });

  // L'optimiseur peut laisser un candidat à 0,0 % (aligné sur la matrice de
  // covariance pour les curseurs). Il ne doit ni compter comme « support » ni
  // apparaître dans la présentation statique.
  it("exclut les supports à poids nul du compteur et de la table", () => {
    const r = result();
    r.lines = [
      ...r.lines,
      line({ isin: "ZERO", name: "Support à poids nul", weight: 0, assetClass: "obligations", sri: 3 }),
    ];
    const p = buildPresentation(r, { contractName: "X" });
    // 4 supports réels, pas 5.
    expect(p.headline.supports).toBe(4);
    expect(p.subtitle).toContain("4 supports");
    expect(p.table).toHaveLength(4);
    expect(p.table.some((l) => l.isin === "ZERO")).toBe(false);
    expect(p.perFundRationale.some((r) => r.isin === "ZERO")).toBe(false);
    expect(p.objectives.some((o) => o.includes("Nombre de supports retenus : 4"))).toBe(true);
  });

  // « Univers libre »/« Univers d'exemple » ne sont pas des noms de contrat : le
  // gabarit générique produirait « … supports du contrat Univers libre »,
  // grammaticalement faux. Les vrais contrats/
  // assureurs continuent de suivre le gabarit « du contrat X ».
  it("ne traite pas « Univers libre » comme un nom de contrat", () => {
    const p = buildPresentation(result(), { contractName: "Univers libre", universeSize: 800 });
    expect(p.objectives.some((o) => o.includes("du contrat"))).toBe(false);
    expect(p.objectives.some((o) => o.includes("800 supports (Univers libre)"))).toBe(true);
  });

  it("ne traite pas « Univers d'exemple » comme un nom de contrat", () => {
    const p = buildPresentation(result(), { contractName: "Univers d'exemple" });
    expect(p.objectives.some((o) => o.includes("du contrat"))).toBe(false);
    expect(p.objectives.some((o) => o.includes("Univers d'exemple"))).toBe(true);
  });

  it("garde le gabarit « du contrat X » pour un vrai contrat", () => {
    const p = buildPresentation(result(), { contractName: "Cardif ELITE", universeSize: 1400 });
    expect(p.objectives.some((o) => o.includes("1400 supports du contrat Cardif ELITE"))).toBe(true);
  });
});

// ─── Décimales françaises dans les phrases (design.md) ───────────────────────
// Les tableaux et chiffres clés des decks passent par les helpers de `pptx` ;
// ces phrases-ci sont bâties à la main et sortaient avec un point décimal
// anglais au milieu d'un document français remis au client.

describe("décimales françaises", () => {
  const aucunPointDecimal = (t: string) => expect(t).not.toMatch(/\d\.\d/);

  it("écrit rendement et volatilité à la virgule", () => {
    const l = line({ isin: "EQ1", name: "ETF", weight: 12.5, expectedReturn: 0.147, volatility: 0.173 });
    const t = fundRationale(l);
    expect(t).toContain("14,7 %");
    expect(t).toContain("17,3 %");
    aucunPointDecimal(t);
  });

  it("écrit le poids à la virgule dans les trois phrases de pondération", () => {
    for (const weight of [22.4, 9.6, 3.5]) {
      aucunPointDecimal(fundRationale(line({ isin: "X", weight })));
    }
    expect(fundRationale(line({ isin: "X", weight: 22.4 }))).toContain("22,4 %");
  });

  it("écrit les titres de convictions à la virgule (poids et coût moyen)", () => {
    const p = buildPresentation(result(), { contractName: "X" });
    for (const c of p.convictions) aucunPointDecimal(c.title);
    expect(p.convictions.some((c) => c.title.includes("35 %"))).toBe(true);
    expect(p.convictions.some((c) => /Coût moyen ~0,\d+ %/.test(c.title))).toBe(true);
  });
});

// Les frais d'une SCPI se prélèvent sur les loyers encaissés et son rendement
// publié en est déjà net : les moyenner avec des TER additionnait deux natures
// de frais.
describe("weightedTerDetail", () => {
  it("écarte les SCPI du calcul et rapporte leur poids", () => {
    const { ter, excludedWeight } = weightedTerDetail([
      line({ isin: "ETF", weight: 90, ter: 0.002 }),
      line({ isin: "SCPI", weight: 10, ter: 0.09, productType: "scpi", assetClass: "immobilier" }),
    ]);
    // 0,2 % seul, et non (0,002×90 + 0,09×10)/100 = 1,08 %.
    expect(ter).toBeCloseTo(0.002, 6);
    expect(excludedWeight).toBe(10);
  });

  it("sans SCPI, la moyenne et le périmètre sont inchangés", () => {
    const { ter, excludedWeight } = weightedTerDetail([
      line({ isin: "A", weight: 50, ter: 0.01 }),
      line({ isin: "B", weight: 50, ter: 0.02 }),
    ]);
    expect(ter).toBeCloseTo(0.015, 6);
    expect(excludedWeight).toBe(0);
  });

  it("un portefeuille de SCPI seules n'a pas de moyenne à publier", () => {
    const { ter, excludedWeight } = weightedTerDetail([
      line({ isin: "S1", weight: 60, ter: 0.09, productType: "scpi" }),
      line({ isin: "S2", weight: 40, ter: 0.11, productType: "scpi" }),
    ]);
    expect(ter).toBeNull();
    expect(excludedWeight).toBe(100);
  });

  it("une SCPI candidate à 0 % n'est pas détenue : elle ne compte pas dans le poids écarté", () => {
    const { ter, excludedWeight } = weightedTerDetail([
      line({ isin: "ETF", weight: 100, ter: 0.002 }),
      line({ isin: "SCPI", weight: 0, ter: 0.09, productType: "scpi" }),
    ]);
    expect(ter).toBeCloseTo(0.002, 6);
    expect(excludedWeight).toBe(0);
  });

  it("weightedTer renvoie la même moyenne", () => {
    const lines = [
      line({ isin: "ETF", weight: 90, ter: 0.002 }),
      line({ isin: "SCPI", weight: 10, ter: 0.09, productType: "scpi" }),
    ];
    expect(weightedTer(lines)).toBe(weightedTerDetail(lines).ter);
  });

  it("la conviction du document nomme le périmètre quand des SCPI sont détenues", () => {
    const base = result();
    const avecScpi = {
      ...base,
      lines: [...base.lines, line({ isin: "SCPI1", name: "SCPI Rivoli", weight: 10, ter: 0.09, productType: "scpi", assetClass: "immobilier" })],
    };
    const p = buildPresentation(avecScpi, { contractName: "Cardif ELITE", universeSize: 1400 });
    const cout = p.convictions.find((c) => c.title.startsWith("Coût moyen"));
    expect(cout?.title).toContain("hors SCPI");
    expect(cout?.text).toContain("loyers");

    const sans = buildPresentation(base, { contractName: "Cardif ELITE", universeSize: 1400 });
    const coutSans = sans.convictions.find((c) => c.title.startsWith("Coût moyen"));
    expect(coutSans?.title).not.toContain("hors SCPI");
    expect(coutSans?.text).not.toContain("loyers");
  });
});
