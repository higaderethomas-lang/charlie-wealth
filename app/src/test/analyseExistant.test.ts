import { describe, it, expect } from "vitest";
import {
  overCorrelatedPairs, averageCorrelation, medianTer, expensiveLines,
  concentrationAlerts, weightedSri, buildRecommendations,
  heavyClassAlerts, poorRiskReward, top20CoveragePct, contractFeeGap, hiddenOverlaps, profileMismatch, missingClasses, drawdownBreach,
  underperformingLines, applyCap, buildAllRecommendations, MAX_RECOMMENDATIONS,
  CONTRACT_FEE_MARKET_MEDIAN,
} from "@/lib/analyseExistant";

const CORR = [
  { a: "AAA", b: "BBB", c: 0.95 },
  { a: "AAA", b: "CCC", c: 0.4 },
  { a: "BBB", b: "CCC", c: null },
];

describe("overCorrelatedPairs", () => {
  it("retient les paires au-dessus du seuil, triées", () => {
    const pairs = overCorrelatedPairs(CORR);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toEqual({ a: "AAA", b: "BBB", rho: 0.95 });
  });
  it("rend [] sous le seuil ou sans données", () => {
    expect(overCorrelatedPairs([{ a: "A", b: "B", c: 0.5 }])).toHaveLength(0);
    expect(overCorrelatedPairs([])).toHaveLength(0);
  });
});

describe("averageCorrelation", () => {
  it("moyenne les paires renseignées (ignore les null)", () => {
    expect(averageCorrelation(CORR)).toBeCloseTo((0.95 + 0.4) / 2);
  });
  it("rend null sans paire exploitable", () => {
    expect(averageCorrelation([{ a: "A", b: "B", c: null }])).toBeNull();
  });
});

describe("medianTer", () => {
  it("médiane impaire et paire", () => {
    expect(medianTer([
      { isin: "A", name: "A", ter: 1, weight: 10 },
      { isin: "B", name: "B", ter: 2, weight: 10 },
      { isin: "C", name: "C", ter: 4, weight: 10 },
    ])).toBe(2);
    expect(medianTer([
      { isin: "A", name: "A", ter: 1, weight: 10 },
      { isin: "B", name: "B", ter: 3, weight: 10 },
    ])).toBe(2);
  });
  it("rend null si aucun TER connu", () => {
    expect(medianTer([{ isin: "A", name: "A", ter: null, weight: 10 }])).toBeNull();
  });
});

describe("expensiveLines", () => {
  const lines = [
    { isin: "A", name: "Cher", ter: 2.4, weight: 20 },
    { isin: "B", name: "Ok", ter: 0.9, weight: 40 },
    { isin: "C", name: "Ok2", ter: 1.0, weight: 30 },
    { isin: "D", name: "Cher mais minuscule", ter: 3.0, weight: 1 },
  ];
  it("détecte les lignes chères et pondérées (pas les minuscules)", () => {
    const out = expensiveLines(lines);
    // Médiane des 4 TER connus (0.9, 1.0, 2.4, 3.0) = 1.7 ; A dépasse de
    // > 0,5 pt avec un poids suffisant, D est écarté (poids < 3 %).
    expect(out.map((l) => l.isin)).toEqual(["A"]);
    expect(out[0].median).toBeCloseTo(1.7);
    expect(out[0].surcost).toBeCloseTo((2.4 - 1.7) * 0.2);
  });
  it("rend [] quand tout est homogène ou sans TER", () => {
    expect(expensiveLines([{ isin: "A", name: "A", ter: 1, weight: 50 }])).toHaveLength(0);
    expect(expensiveLines([{ isin: "A", name: "A", ter: null, weight: 50 }])).toHaveLength(0);
  });
});

describe("concentrationAlerts", () => {
  it("alerte zone > 60 % et secteur > 35 %, triées par dépassement relatif", () => {
    const out = concentrationAlerts(
      [{ label: "États-Unis", weight: 72 }],
      [{ label: "Technologie", weight: 38 }],
    );
    expect(out).toHaveLength(2);
    expect(out[0].label).toBe("États-Unis");
    expect(out[0].scope).toBe("zone");
  });
  it("silencieux sous les seuils", () => {
    expect(concentrationAlerts(
      [{ label: "Europe", weight: 55 }],
      [{ label: "Santé", weight: 20 }],
    )).toHaveLength(0);
  });
});

describe("weightedSri", () => {
  it("pondère par les poids et arrondit à 0,1", () => {
    expect(weightedSri([
      { sri: 6, weight: 0.5 },
      { sri: 2, weight: 0.5 },
    ])).toBe(4);
  });
  it("rend null sans SRI connu", () => {
    expect(weightedSri([{ sri: null, weight: 1 }])).toBeNull();
  });
});

describe("heavyClassAlerts", () => {
  it("signale les classes au-delà de leur repère, triées par dépassement relatif", () => {
    const out = heavyClassAlerts([
      { assetClass: "diversifie", label: "Allocations flexibles", weight: 50 },
      { assetClass: "fonds_euros", label: "Fonds Euros", weight: 55 },
      { assetClass: "actions", label: "Actions", weight: 30 },
    ]);
    // diversifie 50/40 = 1,25 devance fonds_euros 55/50 = 1,10 ; actions sans repère.
    expect(out.map((a) => a.assetClass)).toEqual(["diversifie", "fonds_euros"]);
  });
  it("silencieux sous les repères", () => {
    expect(heavyClassAlerts([
      { assetClass: "diversifie", label: "Allocations flexibles", weight: 30 },
      { assetClass: "fonds_euros", label: "Fonds Euros", weight: 40 },
    ])).toHaveLength(0);
  });
});

describe("poorRiskReward", () => {
  it("ne juge pas sous le plancher de volatilité", () => {
    expect(poorRiskReward(2, 5)).toBeNull();
  });
  it("signale un risque mal rémunéré (ratio < seuil)", () => {
    const rr = poorRiskReward(2, 12);
    expect(rr).not.toBeNull();
    expect(rr!.ratio).toBeCloseTo(2 / 12);
  });
  it("signale une perte assortie de risque", () => {
    expect(poorRiskReward(-3, 10)).not.toBeNull();
  });
  it("muet quand le risque est correctement rémunéré ou données absentes", () => {
    expect(poorRiskReward(8, 12)).toBeNull();
    expect(poorRiskReward(null, 12)).toBeNull();
    expect(poorRiskReward(2, null)).toBeNull();
  });
});

describe("buildRecommendations — diagnostics de structure", () => {
  it("ajoute allocation, concentration mono-support, risque et frais globaux", () => {
    const recos = buildRecommendations({
      correlation: [], names: {}, geo: [], sectors: [], fees: [],
      classBreakdown: [
        { assetClass: "diversifie", label: "Allocations flexibles", weight: 45 },
        { assetClass: "fonds_euros", label: "Fonds Euros", weight: 20 },
      ],
      topHolding: { name: "Gros fonds", weight: 40 },
      supportsCount: 30,
      annualReturnPct: -2, volatilityPct: 12,
      terMoyenPct: 2.5,
    });
    const kinds = recos.map((r) => r.kind);
    expect(kinds).toContain("allocation");
    expect(kinds).toContain("concentration");
    expect(kinds).toContain("risque");
    expect(kinds).toContain("frais");
    expect(recos.length).toBeLessThanOrEqual(6);
  });
  it("muet quand la structure est saine (aucun champ de structure ne déclenche)", () => {
    const recos = buildRecommendations({
      correlation: [], names: {}, geo: [], sectors: [], fees: [],
      classBreakdown: [
        { assetClass: "actions", label: "Actions", weight: 60 },
        { assetClass: "obligations", label: "Obligations", weight: 40 },
      ],
      topHolding: { name: "Ok", weight: 20 },
      supportsCount: 10,
      annualReturnPct: 8, volatilityPct: 12,
      terMoyenPct: 1.2,
    });
    expect(recos).toHaveLength(0);
  });
});

describe("buildRecommendations", () => {
  it("assemble corrélation + concentration + frais, triées par impact, plafonnées", () => {
    const recos = buildRecommendations({
      correlation: CORR,
      names: { AAA: "Fonds Alpha", BBB: "Fonds Beta" },
      geo: [{ label: "États-Unis", weight: 75 }],
      sectors: [],
      fees: [
        { isin: "A", name: "Cher", ter: 2.5, weight: 30 },
        { isin: "B", name: "Ok", ter: 0.8, weight: 40 },
        { isin: "C", name: "Ok2", ter: 0.9, weight: 30 },
      ],
    });
    expect(recos.length).toBeGreaterThanOrEqual(3);
    expect(recos.length).toBeLessThanOrEqual(5);
    const kinds = recos.map((r) => r.kind);
    expect(kinds).toContain("correlation");
    expect(kinds).toContain("concentration");
    expect(kinds).toContain("frais");
    // Le détail corrélation nomme les fonds (pas les ISIN bruts).
    const corr = recos.find((r) => r.kind === "correlation")!;
    expect(corr.detail).toContain("Fonds Alpha");
  });
  it("rend [] sur un portefeuille sain", () => {
    const recos = buildRecommendations({
      correlation: [{ a: "A", b: "B", c: 0.3 }],
      names: {},
      geo: [{ label: "Europe", weight: 40 }],
      sectors: [{ label: "Santé", weight: 15 }],
      fees: [
        { isin: "A", name: "A", ter: 0.9, weight: 50 },
        { isin: "B", name: "B", ter: 1.0, weight: 50 },
      ],
    });
    expect(recos).toHaveLength(0);
  });
});

// R10 (spec §5) — les frais du CONTRAT, seul diagnostic qui met en cause
// l'enveloppe et non les supports. Repères mesurés le 11/08/2026 sur les 799
// contrats renseignés : médiane 0,96 %, P95 1,17 %.
describe("contractFeeGap", () => {
  it("reste muet sans saisie — la règle ne suppose jamais un niveau de frais", () => {
    expect(contractFeeGap(null)).toBeNull();
    expect(contractFeeGap(undefined)).toBeNull();
  });
  it("🛑 traite un 0 saisi comme un champ vide, pas comme une gratuité", () => {
    expect(contractFeeGap(0)).toBeNull();
    expect(contractFeeGap(-1)).toBeNull();
  });
  it("reste muet au niveau du marché et juste au-dessus", () => {
    expect(contractFeeGap(0.6)).toBeNull();
    expect(contractFeeGap(CONTRACT_FEE_MARKET_MEDIAN)).toBeNull();
    expect(contractFeeGap(1.05)).toBeNull(); // sous le 1er palier (1,10)
  });
  it("signale au-dessus du marché sans crier, au-delà de 1,10 %", () => {
    const g = contractFeeGap(1.1)!;
    expect(g).not.toBeNull();
    expect(g.wellAbove).toBe(false);
    expect(g.excessPt).toBeCloseTo(0.14, 5);
  });
  it("passe au second palier au-delà de 1,26 % (médiane + 0,3 pt)", () => {
    expect(contractFeeGap(1.26)!.wellAbove).toBe(true);
    expect(contractFeeGap(1.25)!.wellAbove).toBe(false);
  });
  it("chiffre le surcoût annuel sur l'encours, et rend null sans encours", () => {
    // 250 000 € × (1,36 − 0,96) pt = 1 000 €/an.
    expect(contractFeeGap(1.36, 250_000)!.annualCostEur).toBeCloseTo(1000, 6);
    expect(contractFeeGap(1.36)!.annualCostEur).toBeNull();
    expect(contractFeeGap(1.36, 0)!.annualCostEur).toBeNull();
  });
});

describe("buildRecommendations — R10 frais du contrat", () => {
  const sain = {
    correlation: [{ a: "A", b: "B", c: 0.3 }],
    names: {},
    geo: [{ label: "Europe", weight: 40 }],
    sectors: [{ label: "Santé", weight: 15 }],
    fees: [
      { isin: "A", name: "A", ter: 0.9, weight: 50 },
      { isin: "B", name: "B", ter: 1.0, weight: 50 },
    ],
  };
  it("n'ajoute rien quand le contrat est dans le marché", () => {
    expect(buildRecommendations({ ...sain, contractFeePct: 0.85 })).toHaveLength(0);
  });
  it("nomme le coût en euros et dit qu'aucun arbitrage ne le compense", () => {
    const recos = buildRecommendations({
      ...sain, contractFeePct: 1.36, totalEur: 250_000,
    });
    const r = recos.find((x) => x.title.startsWith("Contrat"))!;
    expect(r).toBeDefined();
    expect(r.kind).toBe("frais");
    expect(r.title).toContain("nettement");
    expect(r.detail).toContain("1,36");
    // Intl insère une espace insécable étroite dans « 1 000 € » : tolérée ici.
    expect(r.detail).toMatch(/1[\s  ]?000/);
    expect(r.detail).toContain("aucun arbitrage");
  });
  it("se tait sur l'euro quand l'encours est inconnu, mais garde le constat", () => {
    const r = buildRecommendations({ ...sain, contractFeePct: 1.2 })
      .find((x) => x.title.startsWith("Contrat"))!;
    expect(r.detail).toContain("1,20");
    expect(r.detail).not.toContain("par an sur l'encours");
    expect(r.title).not.toContain("nettement");
  });
});

// Régression : `synthese.truncated` (portefeuille consolidé de
// plus de 20 lignes → l'API de corrélation/backtest ne porte que sur le top
// 20 par poids) était calculé mais jamais affiché à l'écran. Le calcul de
// couverture est extrait ici pour être testé indépendamment du rendu.
describe("top20CoveragePct", () => {
  it("rend null si le total est nul ou négatif", () => {
    expect(top20CoveragePct([{ amount: 100 }], 0)).toBeNull();
    expect(top20CoveragePct([], -10)).toBeNull();
  });
  it("22 lignes : la couverture du top 20 est strictement inférieure à 100 %", () => {
    // Triées décroissant comme le fait consolidate() : les 2 dernières (10 €
    // chacune) sont hors du top 20.
    const lignes = [
      ...Array.from({ length: 20 }, () => ({ amount: 100 })),
      { amount: 10 }, { amount: 10 },
    ];
    const total = 20 * 100 + 20;
    const cov = top20CoveragePct(lignes, total);
    expect(cov).not.toBeNull();
    expect(cov!).toBeCloseTo((2000 / 2020) * 100, 6);
    expect(cov!).toBeLessThan(100);
  });
  it("20 lignes ou moins : couverture à 100 %", () => {
    const lignes = Array.from({ length: 15 }, () => ({ amount: 50 }));
    expect(top20CoveragePct(lignes, 15 * 50)).toBe(100);
  });
});

// R2 (spec §5) — le même titre détenu via plusieurs fonds. Le diagnostic n'a de
// sens qu'en poids CONSOLIDÉ : findOverlaps rend le poids de la position DANS
// chaque fonds, pas dans le portefeuille.
describe("hiddenOverlaps", () => {
  const W = { A: 50, B: 30, C: 20 }; // poids des fonds, en % du portefeuille
  it("repondère par le poids du fonds porteur, sans additionner les bruts", () => {
    // Apple à 10 % du fonds A (50 %) et 20 % du fonds B (30 %) = 5 + 6 = 11 %.
    // La somme brute (30 %) serait presque trois fois trop élevée.
    const r = hiddenOverlaps(
      [{ name: "Apple", funds: [{ isin: "A", weight: 10 }, { isin: "B", weight: 20 }] }], W);
    expect(r).toHaveLength(1);
    expect(r[0].weight).toBeCloseTo(11, 6);
    expect(r[0].count).toBe(2);
  });
  it("se tait sous le seuil des 5 % (règle UCITS 5/10/40)", () => {
    const r = hiddenOverlaps(
      [{ name: "Nestlé", funds: [{ isin: "A", weight: 4 }, { isin: "C", weight: 4 }] }], W);
    expect(r).toHaveLength(0); // 2 + 0,8 = 2,8 %
  });
  it("🛑 ignore un fonds absent du portefeuille plutôt que de compter 0", () => {
    // Le titre n'est plus porté que par UN fonds détenu : ce n'est plus un doublon.
    const r = hiddenOverlaps(
      [{ name: "Tesla", funds: [{ isin: "A", weight: 30 }, { isin: "INCONNU", weight: 40 }] }], W);
    expect(r).toHaveLength(0);
  });
  it("trie par poids consolidé décroissant", () => {
    const r = hiddenOverlaps([
      { name: "Petit", funds: [{ isin: "A", weight: 10 }, { isin: "B", weight: 10 }] },
      { name: "Gros", funds: [{ isin: "A", weight: 20 }, { isin: "B", weight: 20 }] },
    ], W);
    expect(r.map((x) => x.name)).toEqual(["Gros", "Petit"]);
  });
  it("rend [] sans overlaps ou sans poids de fonds", () => {
    expect(hiddenOverlaps([], W)).toHaveLength(0);
    expect(hiddenOverlaps([{ name: "X", funds: [{ isin: "A", weight: 99 }] }], {})).toHaveLength(0);
  });
});

describe("buildRecommendations — R2 doublons de sous-jacents", () => {
  const sain = {
    correlation: [{ a: "A", b: "B", c: 0.3 }],
    names: {},
    geo: [{ label: "Europe", weight: 40 }],
    sectors: [{ label: "Santé", weight: 15 }],
    fees: [
      { isin: "A", name: "A", ter: 0.9, weight: 50 },
      { isin: "B", name: "B", ter: 1.0, weight: 50 },
    ],
  };
  it("dit le poids consolidé et le nombre de fonds porteurs", () => {
    const recos = buildRecommendations({
      ...sain,
      overlaps: [{ name: "ASML", funds: [{ isin: "A", weight: 12 }, { isin: "B", weight: 14 }] }],
      fundWeights: { A: 50, B: 50 },
    });
    const r = recos.find((x) => x.detail.includes("ASML"))!;
    expect(r).toBeDefined();
    expect(r.kind).toBe("concentration");
    expect(r.detail).toContain("13,0 %"); // 6 + 7
    expect(r.detail).toContain("2 fonds");
    expect(r.detail).toContain("aucun relevé pris isolément");
  });
  it("reste muet quand le look-through n'a rien rendu", () => {
    expect(buildRecommendations({ ...sain, overlaps: [], fundWeights: { A: 50, B: 50 } }))
      .toHaveLength(0);
    expect(buildRecommendations(sain)).toHaveLength(0);
  });
});

// R6 (spec §5) — le risque réel face à la bande du profil DÉCLARÉ. Les bornes
// viennent de `sriBandFor` (table du moteur) : équilibré 3–4, dynamique 4–5,
// offensif 4,5–6, prudent 1–3.
describe("profileMismatch", () => {
  it("🛑 muet sans profil déclaré — sinon on compare le SRI à lui-même", () => {
    expect(profileMismatch(6.5, null)).toBeNull();
    expect(profileMismatch(6.5, undefined)).toBeNull();
  });
  it("muet sans SRI mesurable", () => {
    expect(profileMismatch(null, "equilibre")).toBeNull();
    expect(profileMismatch(NaN, "equilibre")).toBeNull();
  });
  it("muet dans la bande", () => {
    expect(profileMismatch(3.5, "equilibre")).toBeNull();
    expect(profileMismatch(3, "equilibre")).toBeNull();
    expect(profileMismatch(4, "equilibre")).toBeNull();
  });
  it("signale un portefeuille plus risqué que le profil", () => {
    const m = profileMismatch(5.2, "equilibre")!;
    expect(m.au_dessus).toBe(true);
    expect(m.label).toBe("Équilibré");
    expect(m.max).toBe(4);
    expect(m.ecart).toBeCloseTo(1.2, 6);
  });
  it("signale aussi un portefeuille trop prudent — le rendement laissé de côté", () => {
    const m = profileMismatch(2.1, "dynamique")!;
    expect(m.au_dessus).toBe(false);
    expect(m.min).toBe(4);
    expect(m.ecart).toBeCloseTo(1.9, 6);
  });
  it("tolère 0,2 point : un arrondi d'affichage n'est pas une inadéquation", () => {
    expect(profileMismatch(4.15, "equilibre")).toBeNull();
    expect(profileMismatch(4.25, "equilibre")).not.toBeNull();
  });
});

describe("buildRecommendations — R6 profil de risque", () => {
  const base = {
    correlation: [{ a: "A", b: "B", c: 0.3 }],
    names: {},
    geo: [{ label: "Europe", weight: 40 }],
    sectors: [{ label: "Santé", weight: 15 }],
    fees: [
      { isin: "A", name: "A", ter: 0.9, weight: 50 },
      { isin: "B", name: "B", ter: 1.0, weight: 50 },
    ],
  };
  it("nomme le profil, la bande, et ce que le conseiller doit faire", () => {
    const r = buildRecommendations({ ...base, weightedSriValue: 5.2, clientRisk: "equilibre" })
      .find((x) => x.kind === "risque")!;
    expect(r).toBeDefined();
    expect(r.title).toContain("plus risqué");
    expect(r.detail).toContain("Équilibré");
    expect(r.detail).toContain("5,2");
    expect(r.detail).toContain("SRI 3 à 4");
    expect(r.detail).toContain("signer");
  });
  it("le sur-risque pèse plus lourd que le sous-risque", () => {
    const sur = buildRecommendations({ ...base, weightedSriValue: 5.2, clientRisk: "equilibre" })
      .find((x) => x.kind === "risque")!;
    const sous = buildRecommendations({ ...base, weightedSriValue: 2.8, clientRisk: "dynamique" })
      .find((x) => x.kind === "risque")!;
    expect(sur.impact).toBeGreaterThan(sous.impact);
  });
  it("reste muet sans profil déclaré", () => {
    expect(buildRecommendations({ ...base, weightedSriValue: 6.9 })).toHaveLength(0);
  });
});

// R7 (spec §5) — les poches structurantes du profil qui manquent. Cibles prises
// dans `targetsForProfile`, la table que le moteur utilise pour CONSTRUIRE :
// équilibré = actions 45 / obligations 30 / diversifié 20 / monétaire 5.
describe("missingClasses", () => {
  const toutActions = [{ assetClass: "actions" as const, label: "Actions", weight: 100 }];
  it("🛑 muet sans profil déclaré — pas de cible, donc pas de reproche", () => {
    expect(missingClasses(toutActions, null)).toHaveLength(0);
    expect(missingClasses(undefined, "equilibre")).toHaveLength(0);
  });
  it("signale les poches structurantes absentes, la plus lourde d'abord", () => {
    const m = missingClasses(toutActions, "equilibre");
    expect(m.map((x) => x.assetClass)).toEqual(["obligations", "diversifie"]);
    expect(m[0].cible).toBe(30);
    expect(m[0].reel).toBe(0);
  });
  it("ignore une classe au rôle mineur dans l'allocation type", () => {
    // Monétaire ne pèse que 5 % chez l'équilibré : son absence est un arbitrage.
    expect(missingClasses(toutActions, "equilibre").map((x) => x.assetClass))
      .not.toContain("monetaire");
  });
  it("une poche présente, même petite, n'est pas une poche absente", () => {
    const m = missingClasses([
      { assetClass: "actions", label: "Actions", weight: 88 },
      { assetClass: "obligations", label: "Obligations / Crédit", weight: 6 },
      { assetClass: "diversifie", label: "Allocations flexibles", weight: 6 },
    ], "equilibre");
    expect(m).toHaveLength(0);
  });
  it("additionne les lignes d'une même classe avant de juger", () => {
    const m = missingClasses([
      { assetClass: "actions", label: "Actions", weight: 92 },
      { assetClass: "obligations", label: "Obligations / Crédit", weight: 4 },
      { assetClass: "obligations", label: "Obligations / Crédit", weight: 4 },
    ], "equilibre");
    // 4 + 4 = 8 % ≥ 5 : la poche existe, seul « diversifié » manque.
    expect(m.map((x) => x.assetClass)).toEqual(["diversifie"]);
  });
});

describe("buildRecommendations — R7 trou de diversification", () => {
  const base = {
    correlation: [{ a: "A", b: "B", c: 0.3 }],
    names: {},
    geo: [{ label: "Europe", weight: 40 }],
    sectors: [{ label: "Santé", weight: 15 }],
    fees: [{ isin: "A", name: "A", ter: 0.9, weight: 100 }],
  };
  it("nomme la poche, son poids type, et pourquoi ça compte", () => {
    const r = buildRecommendations({
      ...base,
      classBreakdown: [{ assetClass: "actions", label: "Actions", weight: 100 }],
      clientRisk: "equilibre",
    }).find((x) => x.title.includes("Poche"))!;
    expect(r).toBeDefined();
    expect(r.detail).toContain("Obligations");
    expect(r.detail).toContain("30 %");
    expect(r.detail).toContain("Allocations flexibles".toLowerCase());
  });
  it("muet sans profil, même sur un portefeuille mono-classe", () => {
    expect(buildRecommendations({
      ...base,
      classBreakdown: [{ assetClass: "actions", label: "Actions", weight: 100 }],
    }).some((x) => x.title.includes("Poche"))).toBe(false);
  });
});

// R9 (spec §5) — la perte réellement encaissée face à la tolérance DÉCLARÉE.
// `max_drawdown` arrive négatif et en fraction du RPC.
describe("drawdownBreach", () => {
  it("🛑 muet sans déclaration de perte max — pas de barème inventé par profil", () => {
    expect(drawdownBreach(-0.35, null)).toBeNull();
    expect(drawdownBreach(-0.35, undefined)).toBeNull();
  });
  it("muet quand le client accepte une perte illimitée", () => {
    expect(drawdownBreach(-0.62, "illimitee")).toBeNull();
  });
  it("muet sans drawdown mesuré", () => {
    expect(drawdownBreach(null, "10")).toBeNull();
    expect(drawdownBreach(NaN, "10")).toBeNull();
  });
  it("muet dans la tolérance, y compris à la limite exacte", () => {
    expect(drawdownBreach(-0.08, "10")).toBeNull();
    expect(drawdownBreach(-0.10, "10")).toBeNull();
  });
  it("signale le dépassement, en valeur absolue et en points", () => {
    const b = drawdownBreach(-0.234, "10")!;
    expect(b.drawdown).toBeCloseTo(23.4, 6);
    expect(b.plafond).toBe(10);
  });
  it("accepte un drawdown déjà positif (source qui ne signe pas)", () => {
    expect(drawdownBreach(0.234, "10")!.drawdown).toBeCloseTo(23.4, 6);
  });
});

describe("buildRecommendations — R9 perte encaissée", () => {
  const base = {
    correlation: [{ a: "A", b: "B", c: 0.3 }],
    names: {},
    geo: [{ label: "Europe", weight: 40 }],
    sectors: [{ label: "Santé", weight: 15 }],
    fees: [{ isin: "A", name: "A", ter: 0.9, weight: 100 }],
  };
  it("dit que ce n'est pas une projection mais un fait, et renvoie à la signature", () => {
    const r = buildRecommendations({ ...base, maxDrawdownFrac: -0.28, perteMax: "10" })
      .find((x) => x.title.includes("Perte passée"))!;
    expect(r).toBeDefined();
    expect(r.kind).toBe("risque");
    expect(r.detail).toContain("28,0 %");
    expect(r.detail).toContain("10 %");
    expect(r.detail).toContain("c'est arrivé");
  });
  it("muet sans déclaration", () => {
    expect(buildRecommendations({ ...base, maxDrawdownFrac: -0.6 })).toHaveLength(0);
  });
});

describe("underperformingLines — R5 sous-performance durable", () => {
  const ligne = (over: Partial<Parameters<typeof underperformingLines>[0][number]> = {}) => ({
    isin: "FR0000000001", name: "Fonds A",
    alpha3y: -3, alpha5y: -3.5, feePct: 1.2, weight: 20,
    ...over,
  });

  it("retient un fonds dont le retard dépasse ses frais sur les deux fenêtres", () => {
    const r = underperformingLines([ligne()]);
    expect(r).toHaveLength(1);
    // Retard net = fenêtre la PLUS FAVORABLE au fonds : 3 − 1,2 = 1,8 (pas 2,3).
    expect(r[0].netLagPt).toBeCloseTo(1.8, 5);
  });

  it("🛑 se tait quand le retard n'excède pas les frais — sinon la moitié du catalogue se déclencherait", () => {
    // Mesuré le 11/08/2026 : 55,4 % des fonds ont un alpha négatif sur 3 et 5 ans,
    // parce que l'indice de catégorie est calculé brut de frais. Un seuil à zéro
    // ne dirait donc rien. Ici −1,0 et −1,1 pour 1,2 % de frais : le fonds fait
    // JEU ÉGAL en brut, son retard EST son coût, et c'est R4 qui en parle.
    expect(underperformingLines([ligne({ alpha3y: -1.0, alpha5y: -1.1 })])).toHaveLength(0);
  });

  it("🛑 exige la persistance : un seul mauvais millésime ne suffit pas", () => {
    expect(underperformingLines([ligne({ alpha3y: -4, alpha5y: -0.5 })])).toHaveLength(0);
    expect(underperformingLines([ligne({ alpha3y: -0.5, alpha5y: -4 })])).toHaveLength(0);
  });

  it("🛑 se tait sans frais connus plutôt que de supposer zéro", () => {
    // Avec un repli à 0, tout alpha négatif deviendrait un grief.
    expect(underperformingLines([ligne({ feePct: null })])).toHaveLength(0);
    expect(underperformingLines([ligne({ feePct: 0 })])).toHaveLength(0);
  });

  it("ignore les lignes trop légères pour qu'un arbitrage change quoi que ce soit", () => {
    expect(underperformingLines([ligne({ weight: 1 })])).toHaveLength(0);
  });

  it("se tait sans alpha (fonds sans benchmark ou sans historique)", () => {
    expect(underperformingLines([ligne({ alpha3y: null })])).toHaveLength(0);
    expect(underperformingLines([ligne({ alpha5y: null })])).toHaveLength(0);
  });

  it("trie par retard × poids, pas par retard seul", () => {
    const r = underperformingLines([
      ligne({ isin: "PETITE", name: "Petite", alpha3y: -9, alpha5y: -9, weight: 4 }),   // net 7,8 × 4 = 31,2
      ligne({ isin: "GROSSE", name: "Grosse", alpha3y: -4, alpha5y: -4, weight: 40 }),  // net 2,8 × 40 = 112
    ]);
    expect(r.map((x) => x.isin)).toEqual(["GROSSE", "PETITE"]);
  });

  it("distingue un indice répliqué d'un repère assigné par règle", () => {
    expect(underperformingLines([ligne({ benchmarkIsCategory: false })])[0].vsCategory).toBe(false);
    // null (inconnu) est traité comme un repère assigné : le cas quasi général
    // en base — 8 OPCVM sur 7 519 répliquent leur indice — et le libellé prudent.
    expect(underperformingLines([ligne({ benchmarkIsCategory: null })])[0].vsCategory).toBe(true);
    expect(underperformingLines([ligne({ benchmarkIsCategory: true })])[0].vsCategory).toBe(true);
  });
});

describe("buildRecommendations — R5", () => {
  const base = {
    correlation: [{ a: "A", b: "B", c: 0.3 }],
    names: {},
    geo: [{ label: "Europe", weight: 40 }],
    sectors: [{ label: "Santé", weight: 15 }],
    fees: [
      { isin: "A", name: "A", ter: 0.9, weight: 50 },
      { isin: "B", name: "B", ter: 1.0, weight: 50 },
    ],
  };

  it("🛑 NOMME le repère et ne conclut PAS sur la cause quand il est assigné par règle", () => {
    // Contrôle positif fait en base : les pires cas sont des fonds thématiques
    // (solaire, transition énergétique) comparés au MSCI World. Leur retard
    // mesure d'abord l'écart entre un thème et le marché large — écrire « ce
    // n'est pas le tarif, c'est la gestion » y serait faux et pousserait à
    // vendre le bas d'un cycle sectoriel.
    const recos = buildRecommendations({
      ...base,
      underperf: [{
        isin: "A", name: "Fonds Transition Énergétique", alpha3y: -20.5, alpha5y: -23.8,
        feePct: 1.07, weight: 30, benchmarkIsCategory: true, benchmarkIndex: "MSCI World",
      }],
    });
    const r = recos.find((x) => x.title.includes("retard durable"))!;
    expect(r).toBeDefined();
    expect(r.kind).toBe("risque");
    // Le repère est nommé, donc jugeable d'un coup d'œil.
    expect(r.detail).toContain("MSCI World");
    expect(r.detail).toContain("repère de catégorie");
    // Le diagnostic rend la question au conseiller au lieu de trancher.
    expect(r.detail).toContain("assigné par classe d'actifs et zone");
    expect(r.detail).toContain("pari thématique");
    expect(r.detail).not.toContain("mais de gestion");
  });

  it("parle de réplication quand le fonds réplique réellement l'indice", () => {
    const r = buildRecommendations({
      ...base,
      underperf: [{
        isin: "A", name: "ETF Répliquant", alpha3y: -2.5, alpha5y: -2.6,
        feePct: 0.3, weight: 25, benchmarkIsCategory: false, benchmarkIndex: "MSCI Europe",
      }],
    }).find((x) => x.title.includes("retard durable"))!;
    expect(r.detail).toContain("son indice (MSCI Europe)");
    expect(r.detail).toContain("réplication");
    expect(r.detail).not.toContain("repère de catégorie");
  });

  it("reste lisible quand le nom du repère est inconnu", () => {
    const r = buildRecommendations({
      ...base,
      underperf: [{
        isin: "A", name: "Fonds X", alpha3y: -4, alpha5y: -4.2,
        feePct: 1.0, weight: 30, benchmarkIsCategory: true, benchmarkIndex: null,
      }],
    }).find((x) => x.title.includes("retard durable"))!;
    expect(r.detail).toContain("son repère de catégorie");
    expect(r.detail).not.toContain("()");
  });

  it("reste muet sans donnée d'alpha — R5 ne suppose rien", () => {
    expect(buildRecommendations({ ...base }).find((x) => x.title.includes("retard durable"))).toBeUndefined();
    expect(buildRecommendations({ ...base, underperf: [] })
      .find((x) => x.title.includes("retard durable"))).toBeUndefined();
  });
});

describe("applyCap — départager les diagnostics pour six places", () => {
  const reco = (kind: string, impact: number, title: string) =>
    ({ kind, impact, title, detail: "" }) as never;

  it("sert une famille de chaque AVANT de doubler une famille déjà servie", () => {
    // Mesuré le 11/08/2026 sur un portefeuille dégradé : le tri par impact seul
    // donnait trois cartes « risque » et laissait concentration et allocation
    // entièrement hors écran (3 familles couvertes contre 5 après correction).
    const out = applyCap([
      reco("risque", 0.97, "risque A"),
      reco("risque", 0.85, "risque B"),
      reco("risque", 0.78, "risque C"),
      reco("frais", 0.92, "frais A"),
      reco("correlation", 0.70, "corr A"),
      reco("allocation", 0.55, "alloc A"),
      reco("concentration", 0.53, "conc A"),
    ]);
    const familles = new Set(out.map((r) => r.kind));
    expect(familles.size).toBe(5);
    // Les trois « risque » ne monopolisent plus la moitié de l'écran.
    expect(out.filter((r) => r.kind === "risque")).toHaveLength(2);
    // Le meilleur reste en tête.
    expect(out[0].title).toBe("risque A");
  });

  it("garde l'ordre d'impact à l'intérieur d'une même famille", () => {
    const out = applyCap([
      reco("frais", 0.4, "frais faible"),
      reco("frais", 0.9, "frais fort"),
    ]);
    expect(out.map((r) => r.title)).toEqual(["frais fort", "frais faible"]);
  });

  it("ne coupe rien tant qu'on tient dans le plafond", () => {
    const trois = [reco("frais", 0.9, "a"), reco("risque", 0.8, "b"), reco("allocation", 0.7, "c")];
    expect(applyCap(trois)).toHaveLength(3);
  });

  it("🛑 un portefeuille dégradé déclenche PLUS de règles qu'il n'y a de places", () => {
    // Le garde-fou de la troncature muette : si ce test tombe à 6 ou moins, le
    // compteur « N autres points non affichés » de l'écran devient inutile — et
    // s'il grimpe, c'est que l'écran en cache encore davantage.
    const charge = {
      correlation: [{ a: "A", b: "B", c: 0.94 }],
      names: { A: "Fonds Alpha", B: "Fonds Beta" },
      geo: [{ label: "États-Unis", weight: 72 }],
      sectors: [{ label: "Technologie", weight: 38 }],
      fees: [
        { isin: "A", name: "Cher", ter: 2.6, weight: 30 },
        { isin: "B", name: "Ok", ter: 0.9, weight: 40 },
        { isin: "C", name: "Ok2", ter: 1.0, weight: 30 },
      ],
      classBreakdown: [
        { assetClass: "diversifie" as const, label: "Allocations flexibles", weight: 48 },
        { assetClass: "fonds_euros" as const, label: "Fonds Euros", weight: 30 },
        { assetClass: "actions" as const, label: "Actions", weight: 22 },
      ],
      topHolding: { name: "Gros fonds", weight: 38 },
      supportsCount: 32,
      annualReturnPct: -1.5, volatilityPct: 13, terMoyenPct: 2.4,
      contractFeePct: 1.4, totalEur: 250_000,
      weightedSriValue: 5.5, clientRisk: "equilibre" as const,
      perteMax: "20" as const, maxDrawdownFrac: -0.31,
      overlaps: [{ name: "Apple", funds: [{ isin: "A", weight: 9 }, { isin: "B", weight: 8 }] }],
      fundWeights: { A: 30, B: 40, C: 30 },
      underperf: [{
        isin: "A", name: "Fonds Alpha", alpha3y: -4.2, alpha5y: -3.9,
        feePct: 2.6, weight: 30, benchmarkIsCategory: true, benchmarkIndex: "MSCI World",
      }],
    };
    const toutes = buildAllRecommendations(charge);
    const affichees = buildRecommendations(charge);
    expect(toutes.length).toBeGreaterThan(MAX_RECOMMENDATIONS);
    expect(affichees).toHaveLength(MAX_RECOMMENDATIONS);
    expect(toutes.length - affichees.length).toBeGreaterThan(0);
  });

  it("R5 s'affiche dès que le portefeuille n'est pas saturé", () => {
    // Contre-preuve de l'audit : R5 n'est pas « structurellement invisible ».
    // Il cède sa place sur un portefeuille qui a quinze problèmes, ce qui est le
    // comportement voulu ; il sort dès qu'il compte vraiment.
    const modere = {
      correlation: [{ a: "A", b: "B", c: 0.5 }],
      names: {},
      geo: [{ label: "Europe", weight: 45 }],
      sectors: [{ label: "Santé", weight: 20 }],
      fees: [
        { isin: "A", name: "Fonds Alpha", ter: 1.9, weight: 35 },
        { isin: "B", name: "Fonds Beta", ter: 1.0, weight: 35 },
        { isin: "C", name: "Fonds Gamma", ter: 1.1, weight: 30 },
      ],
      underperf: [{
        isin: "A", name: "Fonds Alpha", alpha3y: -3.8, alpha5y: -3.5,
        feePct: 1.9, weight: 35, benchmarkIsCategory: true, benchmarkIndex: "MSCI Europe",
      }],
    };
    expect(buildRecommendations(modere).some((r) => r.title.includes("retard durable"))).toBe(true);
  });
});
