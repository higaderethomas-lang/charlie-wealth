import { describe, it, expect } from "vitest";
import {
  canonicalAssetClass,
  expectedAnnualReturnPct,
  expectedReturnWindow,
  toFundInput,
  toFundInputs,
  euroHedgedProxy,
  type FundRow,
  estimateRetrocession,
  FONDS_EUROS_VOL_CAP,
} from "../lib/allocationInput";

function row(over: Partial<FundRow> & { isin: string }): FundRow {
  return { name: over.isin, ...over };
}

describe("euroHedgedProxy", () => {
  it("vrai si la part est explicitement couverte", () => {
    expect(euroHedgedProxy({ hedged: true, currency: "USD" })).toBe(true);
  });
  it("vrai si la part est cotée en euro", () => {
    expect(euroHedgedProxy({ hedged: false, currency: "EUR" })).toBe(true);
    expect(euroHedgedProxy({ currency: "eur" })).toBe(true);
  });
  it("faux pour une devise étrangère connue sans couverture", () => {
    expect(euroHedgedProxy({ hedged: false, currency: "USD" })).toBe(false);
  });
  it("null quand aucun signal n'est exploitable", () => {
    expect(euroHedgedProxy({ hedged: false, currency: null })).toBeNull();
    expect(euroHedgedProxy({})).toBeNull();
  });
});

describe("canonicalAssetClass", () => {
  it("mappe asset_class_broad en priorité", () => {
    expect(canonicalAssetClass(row({ isin: "A", asset_class_broad: "action" }))).toBe("actions");
    expect(canonicalAssetClass(row({ isin: "A", asset_class_broad: "obligation" }))).toBe("obligations");
    expect(canonicalAssetClass(row({ isin: "A", asset_class_broad: "diversifie" }))).toBe("diversifie");
  });
  it("retombe sur product_type (SCPI → immobilier, livret → fonds euros)", () => {
    expect(canonicalAssetClass(row({ isin: "A", product_type: "scpi" }))).toBe("immobilier");
    expect(canonicalAssetClass(row({ isin: "A", product_type: "livret" }))).toBe("fonds_euros");
  });
  it("mappe le private equity vers alternatif (régression : plus jamais écarté)", () => {
    expect(canonicalAssetClass(row({ isin: "A", asset_class_broad: "alternatif" }))).toBe("alternatif");
    expect(canonicalAssetClass(row({ isin: "A", product_type: "private_equity" }))).toBe("alternatif");
    expect(canonicalAssetClass(row({ isin: "A", product_type: "fcpr" }))).toBe("alternatif");
  });
  it("renvoie null si non classable", () => {
    expect(canonicalAssetClass(row({ isin: "A", product_type: "opcvm" }))).toBeNull();
    expect(canonicalAssetClass(row({ isin: "A" }))).toBeNull();
  });
  it("est insensible à la casse et aux accents connus", () => {
    expect(canonicalAssetClass(row({ isin: "A", asset_class_broad: "Monétaire" }))).toBe("monetaire");
  });
});

describe("expectedAnnualReturnPct", () => {
  it("annualise le cumulé 3 ans en priorité", () => {
    // +33.1% cumulé sur 3 ans ≈ +10%/an
    const r = expectedAnnualReturnPct(row({ isin: "A", performance_3y: 33.1, performance_1y: 5 }));
    expect(r!).toBeCloseTo(10, 1);
  });
  it("retombe sur le 5 ans annualisé puis le 1 an", () => {
    const r5 = expectedAnnualReturnPct(row({ isin: "A", performance_5y: 61.05 }));
    expect(r5!).toBeCloseTo(10, 1);
    const r1 = expectedAnnualReturnPct(row({ isin: "A", performance_1y: 7 }));
    expect(r1).toBe(7);
  });
  it("renvoie null si aucune performance", () => {
    expect(expectedAnnualReturnPct(row({ isin: "A" }))).toBeNull();
  });
});

describe("expectedReturnWindow (transparence fenêtre 3A/5A/1A)", () => {
  it("étiquette la fenêtre retenue, même priorité que le calcul", () => {
    expect(expectedReturnWindow(row({ isin: "A", performance_3y: 33.1, performance_1y: 5 }))).toBe("3y");
    expect(expectedReturnWindow(row({ isin: "A", performance_5y: 61.05 }))).toBe("5y");
    expect(expectedReturnWindow(row({ isin: "A", performance_1y: 7 }))).toBe("1y");
    expect(expectedReturnWindow(row({ isin: "A" }))).toBeNull();
  });
});

describe("toFundInput — fenêtre de rendement portée", () => {
  it("porte returnWindow (3A ici)", () => {
    const fi = toFundInput(
      row({ isin: "A", asset_class_broad: "action", performance_3y: 33.1, volatility_3y: 15 }),
    )!;
    expect(fi.returnWindow).toBe("3y");
  });
});

describe("toFundInput — volatilité fonds euros plafonnée", () => {
  it("écrête la volatilité fantôme d'un fonds euros (VL annuelle → LOCF)", () => {
    const fi = toFundInput(
      row({ isin: "FE", asset_class_broad: "fonds_euros", performance_1y: 2.5, volatility_1y: 5 }),
    )!;
    expect(fi.assetClass).toBe("fonds_euros");
    expect(fi.volatility).toBe(FONDS_EUROS_VOL_CAP); // 5 % écrêté à 1 %
  });
  it("laisse une volatilité déjà basse et n'affecte pas les autres classes", () => {
    const feLow = toFundInput(
      row({ isin: "FE2", asset_class_broad: "fonds_euros", performance_1y: 2, volatility_1y: 0.3 }),
    )!;
    expect(feLow.volatility).toBeCloseTo(0.003, 6); // 0,3 % < plafond → inchangé
    const eq = toFundInput(
      row({ isin: "EQ", asset_class_broad: "action", performance_1y: 8, volatility_1y: 20 }),
    )!;
    expect(eq.volatility).toBeCloseTo(0.2, 6); // action : jamais plafonnée
  });
});

describe("toFundInput", () => {
  it("convertit une ligne complète en fractions", () => {
    const fi = toFundInput(
      row({
        isin: "EQ1",
        name: "ETF Monde",
        asset_class_broad: "action",
        category_normalized: "Actions Monde",
        performance_3y: 33.1,
        volatility_3y: 15,
        ongoing_charges: 0.002,
        risk_score: 5,
        sfdr_article: 6,
      }),
    )!;
    expect(fi).not.toBeNull();
    expect(fi.assetClass).toBe("actions");
    // 33,1 % cumulés sur 3 ans = 10 %/an observés. Le moteur ne reçoit PAS ce
    // chiffre brut : il est rétréci vers l'hypothèse du fonds, avec le poids du
    // prior à trois ans (0,55).
    //
    // L'hypothèse du fonds n'est pas celle de sa classe nue : c'est 6,5 %
    // corrigés de l'écart aux frais médians des actions (1,20 %). Cet ETF à
    // 0,20 % coûte 1 point de moins que la médiane, donc son prior monte à
    // 7,5 % → 0,55 × 0,075 + 0,45 × 0,10 = 0,08625.
    expect(fi.returnWindow).toBe("3y");
    expect(fi.expectedReturn).toBeCloseTo(0.08625, 5);
    expect(fi.volatility).toBeCloseTo(0.15, 6);
    expect(fi.ter).toBeCloseTo(0.002, 9);
    expect(fi.sri).toBe(5);
  });
  it("préfère ongoing_charges au ter, retombe sur volatility_1y", () => {
    const fi = toFundInput(
      row({ isin: "A", asset_class_broad: "obligation", performance_1y: 4, volatility_1y: 6, ter: 0.01 }),
    )!;
    expect(fi.volatility).toBeCloseTo(0.06, 6);
    expect(fi.ter).toBeCloseTo(0.01, 9);
  });
  it("écarte un fonds sans classe exploitable", () => {
    expect(toFundInput(row({ isin: "A", product_type: "opcvm", performance_1y: 5, volatility_1y: 8 }))).toBeNull();
  });
  it("écarte un fonds sans rendement ou sans volatilité", () => {
    expect(toFundInput(row({ isin: "A", asset_class_broad: "action", volatility_1y: 8 }))).toBeNull();
    expect(toFundInput(row({ isin: "A", asset_class_broad: "action", performance_1y: 5 }))).toBeNull();
  });
  it("écarte une volatilité nulle ou négative (division impossible)", () => {
    expect(toFundInput(row({ isin: "A", asset_class_broad: "action", performance_1y: 5, volatility_1y: 0 }))).toBeNull();
  });
});

describe("toFundInput — exception PE/SCPI (classes illiquides)", () => {
  // Un FCPR ou une SCPI n'a souvent ni perf 3 ans ni volatilité cotée : le
  // moteur ne les rejette plus, il leur donne les hypothèses de classe.
  it("convertit un fonds PE sans aucune donnée de marché : μ = prior, σ = hypothèse économique", () => {
    const fi = toFundInput(row({ isin: "PE1", product_type: "private_equity" }))!;
    expect(fi).not.toBeNull();
    expect(fi.assetClass).toBe("alternatif");
    expect(fi.expectedReturn).toBeCloseTo(0.035, 6); // CLASS_RETURN_PRIOR.alternatif
    expect(fi.volatility).toBeCloseTo(0.18, 6); // CLASS_VOL_PRIOR.alternatif
    expect(fi.returnWindow).toBeNull();
  });
  it("convertit une SCPI sans volatilité", () => {
    const fi = toFundInput(row({ isin: "SCPI1", product_type: "scpi", performance_3y: 12 }))!;
    expect(fi).not.toBeNull();
    expect(fi.assetClass).toBe("immobilier");
    expect(fi.volatility).toBeCloseTo(0.1, 6); // CLASS_VOL_PRIOR.immobilier
  });
  it("une mesure présente reste prioritaire sur l'hypothèse", () => {
    const fi = toFundInput(row({ isin: "PE2", product_type: "private_equity", performance_3y: 20, volatility_3y: 22 }))!;
    expect(fi.volatility).toBeCloseTo(0.22, 6);
    expect(fi.returnWindow).toBe("3y");
  });
  it("les classes cotées restent soumises à la règle (pas d'assouplissement général)", () => {
    expect(toFundInput(row({ isin: "A", asset_class_broad: "action" }))).toBeNull();
    expect(toFundInput(row({ isin: "B", asset_class_broad: "obligation", performance_1y: 3 }))).toBeNull();
  });
});

describe("toFundInput — durabilité (labels + esg_exclusions)", () => {
  it("mappe labels et esg_exclusions, null si absents", () => {
    const fi = toFundInput(
      row({
        isin: "A", asset_class_broad: "action", performance_1y: 8, volatility_1y: 14,
        labels: ["isr"], esg_exclusions: { tobacco: true, gambling: false },
      }),
    )!;
    expect(fi.labels).toEqual(["isr"]);
    expect(fi.esgExclusions).toEqual({ tobacco: true, gambling: false });
    const bare = toFundInput(
      row({ isin: "B", asset_class_broad: "action", performance_1y: 8, volatility_1y: 14 }),
    )!;
    expect(bare.labels).toBeNull();
    expect(bare.esgExclusions).toBeNull();
  });
});

describe("toFundInput — notation", () => {
  it("mappe morningstar_rating → rating (et null si absent)", () => {
    const rated = toFundInput(row({ isin: "A", asset_class_broad: "action", performance_1y: 8, volatility_1y: 14, morningstar_rating: 4 }));
    expect(rated!.rating).toBe(4);
    const unrated = toFundInput(row({ isin: "B", asset_class_broad: "action", performance_1y: 8, volatility_1y: 14 }));
    expect(unrated!.rating).toBeNull();
  });
});

describe("toFundInputs", () => {
  it("filtre les non-optimisables et compte les écarts", () => {
    const { inputs, dropped } = toFundInputs([
      row({ isin: "OK", asset_class_broad: "action", performance_1y: 8, volatility_1y: 14 }),
      row({ isin: "NO1", product_type: "opcvm", performance_1y: 8, volatility_1y: 14 }), // classe inconnue
      row({ isin: "NO2", asset_class_broad: "action" }), // pas de perf/vol
    ]);
    expect(inputs).toHaveLength(1);
    expect(inputs[0].isin).toBe("OK");
    expect(dropped).toBe(2);
  });
});

describe("estimateRetrocession", () => {
  it("gestion passive / ETF → 0 (pas de rétrocession sur l'indiciel)", () => {
    expect(estimateRetrocession(row({ isin: "A", management_style: "passif", ongoing_charges: 0.002 }))).toBe(0);
    expect(estimateRetrocession(row({ isin: "A", management_style: "Passive", ter: 0.003 }))).toBe(0);
    expect(estimateRetrocession(row({ isin: "A", product_type: "etf", ter: 0.002 }))).toBe(0);
  });
  it("gestion active → ~50 % des frais courants", () => {
    expect(estimateRetrocession(row({ isin: "A", management_style: "actif", ongoing_charges: 0.018 }))).toBeCloseTo(0.009, 9);
    // repli sur le TER quand ongoing_charges manque
    expect(estimateRetrocession(row({ isin: "A", management_style: "actif", ter: 0.016 }))).toBeCloseTo(0.008, 9);
  });
  it("frais inconnus → null (aucune estimation possible)", () => {
    expect(estimateRetrocession(row({ isin: "A", management_style: "actif" }))).toBeNull();
  });
});
