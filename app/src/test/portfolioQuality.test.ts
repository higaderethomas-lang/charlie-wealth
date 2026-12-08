import { describe, it, expect } from "vitest";
import {
  ineligibilityReason,
  filterAllocatable,
  plannedReturn,
  fundReturnPrior,
  fundBreadth,
  isThematicBet,
  thematicPenalty,
  weightCaps,
  redundancyPenalty,
  CLASS_RETURN_PRIOR,
  CLASS_MEDIAN_TER,
  FEE_PRIOR_SPREAD_CAP,
  PRIOR_WEIGHT,
  SATELLITE_WEIGHT_CAP,
  THEMATIC_WEIGHT_CAP,
  THEMATIC_SCORE_PENALTY,
  REDUNDANCY_PENALTY,
  plausibleVolatility,
  CLASS_VOL_FLOOR,
  vehicleWeakness,
  vehicleWeaknessLabel,
  maxDrawdownAllowed,
  withinDrawdownTolerance,
  housePenalty,
  ratingBonus,
  MIN_TRACK_RECORD_YEARS,
  MIN_AUM_EUR,
  HOUSE_PENALTY,
  RATING_BONUS_PER_STAR,
} from "../lib/portfolioQuality";
import type { FundInput } from "../lib/optimizer";

// Les garde-fous qui séparent une optimisation correcte d'une allocation
// présentable. Chaque règle a été écrite contre un portefeuille réel produit par
// le moteur nu — les cas ci-dessous sont ceux qui avaient traversé.

function f(over: Partial<FundInput> & { isin: string }): FundInput {
  return {
    name: over.isin,
    assetClass: "actions",
    expectedReturn: 0.06,
    volatility: 0.12,
    ...over,
  };
}

describe("ineligibilityReason — ce qu'on ne choisit jamais à la place du conseiller", () => {
  it("écarte les ETF à levier et inverses", () => {
    expect(ineligibilityReason(f({ isin: "A", name: "AMUNDI ETF SHORT CAC 40 DAILY UCITS ETF" }))).toBe("levier");
    expect(ineligibilityReason(f({ isin: "B", name: "Elan France Bear" }))).toBe("levier");
    expect(ineligibilityReason(f({ isin: "C", name: "Amundi MSCI USA Daily (2x) Leveraged UCITS ETF" }))).toBe("levier");
    expect(ineligibilityReason(f({ isin: "D", name: "AMUNDI EURO STOXX 50 DAILY (-2X) INVERSE UCITS ETF" }))).toBe("levier");
    expect(ineligibilityReason(f({ isin: "E", name: "XTRACK S&P500 2X INV DAIL SWAP UCITS ETF" }))).toBe("levier");
    expect(ineligibilityReason(f({ isin: "F", name: "AMUNDI IBEX 35 DOBLE APALANCADO DIARIO (2X) UCITS ETF" }))).toBe("levier");
    expect(ineligibilityReason(f({ isin: "G", name: "Xtrackers Euro Stoxx 50 Short Daily Swap UCITS ETF" }))).toBe("levier");
  });

  it("ne prend pas un obligataire courte durée ni un long/short pour un tracker inverse", () => {
    // 458 des 554 fonds dont le nom contient « short » sont des obligataires
    // courte durée : une règle sur « short » seul aurait vidé la poche
    // obligataire de l'univers.
    for (const name of [
      "AXA Euro Credit Short Duration",
      "PICTET - USD SHORT MID-TERM BONDS",
      "Ostrum Credit Ultra Short Plus I/C EUR",
      "Evli Short Corporate Bond Units IB EUR",
      "JPM EUR ULT SHORT INC UCITS ETF EUR ACC",
      "CANDRIAM LONG SHORT CREDIT",
      "Carmignac Portfolio Long-Short European Equities A EUR Acc",
      "MONETA LONG SHORT",
    ]) {
      expect(ineligibilityReason(f({ isin: name, name }))).toBeNull();
    }
  });

  it("ne prend pas un code de part « X2 » pour un levier", () => {
    // iShares, BGF et Janus Henderson nomment ainsi des parts de fonds
    // indiciels larges : les écarter reviendrait à supprimer de l'univers les
    // briques cœur qu'on cherche justement à privilégier.
    for (const name of [
      "iShares World Equity Index Fund (LU) X2 EUR",
      "iShares Euro Aggregate Bond Index Fund (LU) X2 EUR",
      "BGF Euro-Markets X2",
      "Janus Henderson Hrzn Euroland X2 EUR",
    ]) {
      expect(ineligibilityReason(f({ isin: name, name }))).toBeNull();
    }
  });

  it("écarte les produits structurés à échéance, au nom comme au type", () => {
    expect(ineligibilityReason(f({ isin: "A", name: "OPPORTUNITE AUTOCALL EURO STOXX BANKS" }))).toBe("structure");
    expect(ineligibilityReason(f({ isin: "B", name: "Phoenix Memoire Euro Stoxx 50 Avril 26" }))).toBe("structure");
    expect(ineligibilityReason(f({ isin: "C", name: "ATHENA PREMIUM EURO STOXX BANKS OCTOBRE 2031" }))).toBe("structure");
    expect(ineligibilityReason(f({ isin: "D", name: "Reverse Eurostoxx 5A Mars 2024" }))).toBe("structure");
    expect(ineligibilityReason(f({ isin: "E", name: "PHENIX MEMOIRE FTSE TOTALENERGIES DECREMENT 3.30 EUR" }))).toBe("structure");
    // Type de produit renseigné : le nom n'a plus besoin de trahir la mécanique.
    expect(ineligibilityReason(f({ isin: "F", name: "Objectif Rendement 2031", productType: "structuré" }))).toBe("structure");
  });

  it("écarte les supports à capital bloqué", () => {
    for (const pt of ["fcpi", "fip", "fcpr", "fpci", "fps"]) {
      expect(ineligibilityReason(f({ isin: pt, name: "Fonds " + pt, productType: pt }))).toBe("bloque");
    }
  });

  it("exception PE : un FCPR redevient éligible quand sa classe est demandée", () => {
    const fcpr = f({ isin: "PE", name: "Fonds PE Millésime 2026", productType: "fcpr", assetClass: "alternatif" });
    // Sans demande explicite d'alternatif : capital bloqué, on ne le choisit pas.
    expect(ineligibilityReason(fcpr)).toBe("bloque");
    expect(ineligibilityReason(fcpr, new Set(["actions"]))).toBe("bloque");
    // Le client demande l'alternatif : l'illiquidité est la prime recherchée.
    expect(ineligibilityReason(fcpr, new Set(["alternatif"]))).toBeNull();
    // Les produits fiscaux restent bloqués quoi qu'il arrive.
    const fcpi = f({ isin: "F", name: "FCPI Innovation", productType: "fcpi", assetClass: "alternatif" });
    expect(ineligibilityReason(fcpi, new Set(["alternatif"]))).toBe("bloque");
  });

  it("écarte un monétaire en devise étrangère non couverte : la poche de sécurité d'un client en euros", () => {
    const usd = f({ isin: "LU0261952922", name: "Fidelity Funds US Dollar Cash A Acc USD", assetClass: "monetaire", euroHedged: false });
    expect(ineligibilityReason(usd)).toBe("devise");
    // Euro ou couvert en euro : c'est bien de la trésorerie.
    expect(ineligibilityReason(f({ isin: "E", name: "Ostrum SRI Cash", assetClass: "monetaire", euroHedged: true }))).toBeNull();
    // Devise inconnue : aucun signal, on ne présume pas.
    expect(ineligibilityReason(f({ isin: "U", name: "Tresorerie", assetClass: "monetaire", euroHedged: null }))).toBeNull();
    // La règle vise la trésorerie seule : une action en dollars reste éligible.
    expect(ineligibilityReason(f({ isin: "A", name: "US Equity", assetClass: "actions", euroHedged: false }))).toBeNull();
    // Un monétaire en dollars imposé par le conseiller reste logeable.
    expect(filterAllocatable([usd], ["LU0261952922"]).funds).toHaveLength(1);
  });

  it("laisse passer un fonds ordinaire, y compris quand son nom cite un indice", () => {
    expect(ineligibilityReason(f({ isin: "A", name: "Amundi S&P 500 UCITS ETF", productType: "etf" }))).toBeNull();
    expect(ineligibilityReason(f({ isin: "B", name: "Carmignac Patrimoine", productType: "opcvm" }))).toBeNull();
    // « Digital » n'est pas « Digit » (produit structuré) : pas de faux positif.
    expect(ineligibilityReason(f({ isin: "C", name: "Fidelity Global Digital Transformation" }))).toBeNull();
  });
});

describe("filterAllocatable", () => {
  it("compte les écartés par motif", () => {
    const { funds, dropped } = filterAllocatable([
      f({ isin: "OK1", name: "Amundi MSCI World" }),
      f({ isin: "SH1", name: "ETF SHORT CAC 40 Daily" }),
      f({ isin: "ST1", name: "Autocall Euro Stoxx" }),
      f({ isin: "BL1", name: "FCPI Innovation 2024", productType: "fcpi" }),
    ]);
    expect(funds.map((x) => x.isin)).toEqual(["OK1"]);
    expect(dropped).toEqual({ levier: 1, structure: 1, bloque: 1 });
  });

  it("laisse passer un support imposé par le conseiller, quel qu'il soit", () => {
    // On refuse de CHOISIR un structuré, pas de le loger : le conseiller qui
    // l'impose sait ce qu'il fait, et le bloquer casserait sa construction.
    const { funds, dropped } = filterAllocatable(
      [f({ isin: "ST1", name: "Autocall Euro Stoxx" }), f({ isin: "SH1", name: "AMUNDI ETF SHORT MSCI USA DAILY UCITS ETF" })],
      ["st1"], // casse indifférente
    );
    expect(funds.map((x) => x.isin)).toEqual(["ST1"]);
    expect(dropped).toEqual({ levier: 1 });
  });

  it("ne signale rien quand tout l'univers est éligible", () => {
    const { funds, dropped } = filterAllocatable([f({ isin: "A", name: "Amundi MSCI World" })]);
    expect(funds).toHaveLength(1);
    expect(dropped).toEqual({});
  });
});

describe("plannedReturn — la performance passée n'est pas une espérance", () => {
  it("rétrécit d'autant plus fort que l'historique est court", () => {
    const obs = 0.2; // 20 %/an observés sur une classe actions
    const p = CLASS_RETURN_PRIOR.actions;
    expect(plannedReturn(obs, "actions", "5y", null)).toBeCloseTo(0.4 * p + 0.6 * obs, 10);
    expect(plannedReturn(obs, "actions", "3y", null)).toBeCloseTo(0.55 * p + 0.45 * obs, 10);
    expect(plannedReturn(obs, "actions", "1y", null)).toBeCloseTo(0.8 * p + 0.2 * obs, 10);
    // Plus la fenêtre est courte, plus on colle au prior.
    expect(plannedReturn(obs, "actions", "1y", null)).toBeLessThan(plannedReturn(obs, "actions", "3y", null));
    expect(plannedReturn(obs, "actions", "3y", null)).toBeLessThan(plannedReturn(obs, "actions", "5y", null));
  });

  it("remonte une performance médiocre vers le prior, comme il rabat une performance flatteuse", () => {
    expect(plannedReturn(0.0, "actions", "3y", null)).toBeGreaterThan(0);
    expect(plannedReturn(0.3, "actions", "3y", null)).toBeLessThan(0.3);
  });

  it("sans historique, le prior fait seul — on ne fabrique pas d'espérance", () => {
    expect(plannedReturn(null, "obligations", null, null)).toBe(CLASS_RETURN_PRIOR.obligations);
    expect(plannedReturn(0.09, "obligations", null, null)).toBe(CLASS_RETURN_PRIOR.obligations);
    expect(plannedReturn(null, "actions", "3y", null)).toBe(CLASS_RETURN_PRIOR.actions);
  });

  it("conserve l'ordre entre deux fonds de même classe et même fenêtre", () => {
    const bon = plannedReturn(0.12, "actions", "3y", null);
    const moins = plannedReturn(0.08, "actions", "3y", null);
    expect(bon).toBeGreaterThan(moins);
  });

  it("chaque classe a un prior et un poids par fenêtre", () => {
    expect(Object.keys(PRIOR_WEIGHT).sort()).toEqual(["1y", "3y", "5y"]);
    for (const v of Object.values(CLASS_RETURN_PRIOR)) {
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThan(0.15); // aucune hypothèse de placement à deux chiffres
    }
    // Chaque classe a AUSSI des frais médians : sans eux, l'ajustement de frais
    // centrerait sur 0 et déplacerait tout le niveau des hypothèses.
    expect(Object.keys(CLASS_MEDIAN_TER).sort()).toEqual(Object.keys(CLASS_RETURN_PRIOR).sort());
  });
});

describe("fundReturnPrior — les frais, seul écart connu d'avance", () => {
  it("laisse le prior de classe intact au fonds aux frais médians", () => {
    expect(fundReturnPrior("actions", CLASS_MEDIAN_TER.actions)).toBeCloseTo(CLASS_RETURN_PRIOR.actions, 10);
    // Frais inconnus : on n'invente pas d'écart.
    expect(fundReturnPrior("actions", null)).toBe(CLASS_RETURN_PRIOR.actions);
  });

  it("sépare deux fonds d'une même classe que la performance passée ne séparait pas", () => {
    // LE correctif. Avec un prior uniforme, `plannedReturn` était une
    // transformation affine identique pour toute la classe : elle comprimait
    // les écarts de performance passée sans jamais changer leur ORDRE. Le
    // classement de la poche actions restait donc piloté à 100 % par les trois
    // dernières années.
    const etf = fundReturnPrior("actions", 0.002); // ETF large
    const actif = fundReturnPrior("actions", 0.0264); // fonds sectoriel actif
    expect(etf).toBeGreaterThan(CLASS_RETURN_PRIOR.actions);
    expect(actif).toBeLessThan(CLASS_RETURN_PRIOR.actions);
    // L'écart de prior est exactement l'écart de frais (1 point de frais en
    // plus = 1 point de rendement en moins), tant qu'il reste sous la borne.
    expect(etf - actif).toBeCloseTo(0.0264 - 0.002, 10);
  });

  it("borne l'écart pour ne pas effacer une SCPI de son propre marché", () => {
    // Frais courants prélevés sur les loyers : 13 % non borné donnerait −7 %/an
    // d'espérance et sortirait toutes les SCPI de l'allocation immobilière.
    const scpi = fundReturnPrior("immobilier", 0.13);
    expect(scpi).toBeCloseTo(CLASS_RETURN_PRIOR.immobilier - FEE_PRIOR_SPREAD_CAP, 10);
    expect(scpi).toBeGreaterThan(0);
    // La borne joue dans les deux sens.
    expect(fundReturnPrior("actions", 0)).toBeLessThanOrEqual(
      CLASS_RETURN_PRIOR.actions + FEE_PRIOR_SPREAD_CAP,
    );
  });

  it("exempte le fonds euros, dont le taux servi est déjà net", () => {
    expect(fundReturnPrior("fonds_euros", 0.008)).toBe(CLASS_RETURN_PRIOR.fonds_euros);
  });

  it("se propage à plannedReturn sans changer son rétrécissement", () => {
    // Même observé, même fenêtre : seuls les frais séparent les deux fonds.
    const cher = plannedReturn(0.12, "actions", "3y", 0.0264);
    const pasCher = plannedReturn(0.12, "actions", "3y", 0.002);
    expect(pasCher).toBeGreaterThan(cher);
    expect(pasCher - cher).toBeCloseTo(PRIOR_WEIGHT["3y"] * (0.0264 - 0.002), 10);
    // Frais inconnus (`null` explicite) : on retombe sur le prior de classe nu,
    // le comportement d'avant l'ajustement.
    expect(plannedReturn(0.12, "actions", "3y", null)).toBeCloseTo(
      PRIOR_WEIGHT["3y"] * CLASS_RETURN_PRIOR.actions + (1 - PRIOR_WEIGHT["3y"]) * 0.12,
      10,
    );
  });
});

describe("fundBreadth — cœur ou satellite", () => {
  it("reconnaît un cœur actions : zone large, multisecteur", () => {
    expect(fundBreadth(f({ isin: "A", name: "Amundi MSCI World", region: "world", sector: "Multisecteur" }))).toBe("coeur");
    expect(fundBreadth(f({ isin: "B", name: "iShares Core S&P 500", region: "usa" }))).toBe("coeur");
  });

  it("classe en satellite les paris qui avaient porté le portefeuille", () => {
    // Les trois lignes du portefeuille non présentable produit par le moteur nu.
    expect(fundBreadth(f({ isin: "A", name: "INDEPENDANCE AM EUROPE SMALL CLASS X", region: "europe" }))).toBe("satellite");
    expect(fundBreadth(f({ isin: "B", name: "iShares Dow Jones Industrial Average UCITS ETF", region: "usa" }))).toBe("satellite");
    expect(fundBreadth(f({ isin: "C", name: "Morgan Stanley Asia Equity Fund", region: "asia" }))).toBe("satellite");
  });

  it("lit le secteur DANS LE NOM quand la colonne le dit multisecteur", () => {
    // Cas réel : « Xtrackers MSCI Europe Financials Screened UCITS ETF » porte
    // sector='Multisecteur' en base et partait à 22 % du portefeuille comme une
    // brique large. Le nom, lui, ne ment pas sur ce point.
    for (const name of [
      "Xtrackers MSCI Europe Financials Screened UCITS ETF",
      "Amundi MSCI World Financials UCITS ETF DR EUR (C)",
      "iShares Agribusiness UCITS ETF USD (Acc)",
      "VanEck Space Innovators UCITS ETF",
      "Amundi Global Bioenergy UCITS ETF EUR Acc",
      "Jpm Carbon Transit Glb Eq Ctb Ucits Etf",
      "Fidelity Global Technology",
      "iShares Edge MSCI USA Momentum Factor UCITS ETF",
    ]) {
      expect(fundBreadth(f({ isin: name, name, region: "world", sector: "Multisecteur" }))).toBe("satellite");
    }
  });

  it("ne prend pas un filtre de durabilité ni un nom contenant « agri » pour un thème", () => {
    // SRI, ESG, « screened », « sustainable » s'appliquent à un univers LARGE :
    // un MSCI USA SRI reste un fonds actions américaines diversifié. Et « agri »
    // sans sa suite attrape « AGRICA », qui n'est pas un fonds agricole.
    for (const name of [
      "iShares MSCI USA SRI UCITS ETF Hedged DIST EUR",
      "Amundi S&P 500 ESG - UCITS ETF DR (C)",
      "BNP PARIBAS EASY MSCI USA SRI PAB",
      "AGRICA EPARGNE DYNAMIQUE",
      "CM-AM USA Sélection SRI",
    ]) {
      expect(fundBreadth(f({ isin: name, name, region: "usa", sector: "Multisecteur" }))).toBe("coeur");
    }
  });

  it("classe en satellite un fonds sectoriel, factoriel ou de pays", () => {
    expect(fundBreadth(f({ isin: "A", name: "Fonds Santé", sector: "Santé", region: "world" }))).toBe("satellite");
    expect(fundBreadth(f({ isin: "B", name: "MSCI USA Momentum", region: "usa", managementStyle: "smart_beta" }))).toBe("satellite");
    expect(fundBreadth(f({ isin: "C", name: "Fonds Chine", region: "china" }))).toBe("satellite");
    expect(fundBreadth(f({ isin: "D", name: "Actions France", region: "france" }))).toBe("satellite");
  });

  it("crypto et alternatif sont satellites par nature, monétaire et fonds euros ne le sont pas", () => {
    expect(fundBreadth(f({ isin: "A", name: "Bitcoin ETP", assetClass: "crypto" }))).toBe("satellite");
    expect(fundBreadth(f({ isin: "B", name: "Fonds alternatif", assetClass: "alternatif" }))).toBe("satellite");
    // Poches de réserve : les plafonner comme un pari les empêcherait de jouer
    // leur rôle d'amortisseur.
    expect(fundBreadth(f({ isin: "C", name: "Monétaire", assetClass: "monetaire" }))).toBe("coeur");
    expect(fundBreadth(f({ isin: "D", name: "Fonds euros", assetClass: "fonds_euros" }))).toBe("coeur");
  });

  it("une zone non renseignée ne condamne pas un fonds", () => {
    // Punir un trou de base plafonnerait des fonds parfaitement larges (même
    // convention que les filtres d'univers : la donnée absente ne compte pas
    // contre le support).
    expect(fundBreadth(f({ isin: "A", name: "Fonds Actions Monde", region: null }))).toBe("coeur");
  });

  it("un fonds obligataire sans secteur nommé est un cœur", () => {
    expect(fundBreadth(f({ isin: "A", name: "Crédit Euro IG", assetClass: "obligations", region: "eurozone" }))).toBe("coeur");
  });
});

describe("weightCaps", () => {
  it("bride les satellites, laisse le plafond du conseiller aux cœurs", () => {
    const caps = weightCaps(
      [
        f({ isin: "CORE", name: "MSCI World", region: "world" }),
        f({ isin: "SAT", name: "Small Caps Europe", region: "europe" }),
      ],
      0.25,
    );
    expect(caps).toEqual([0.25, SATELLITE_WEIGHT_CAP]);
  });

  it("bride un pari SECTORIEL plus bas qu'un satellite de zone ou de taille", () => {
    // Un secteur n'est pas une exposition de marché découpée plus finement :
    // rien ne dit que son écart à son propre marché se refermera.
    const caps = weightCaps(
      [
        f({ isin: "ZONE", name: "Small Caps Europe", region: "europe" }),
        f({ isin: "SECT", name: "Fonds Santé", sector: "Santé", region: "world" }),
        f({ isin: "BANK", name: "Axiom European Banks Equity", sector: "Multisecteur", region: "europe" }),
      ],
      0.25,
    );
    expect(caps).toEqual([SATELLITE_WEIGHT_CAP, THEMATIC_WEIGHT_CAP, THEMATIC_WEIGHT_CAP]);
    expect(THEMATIC_WEIGHT_CAP).toBeLessThan(SATELLITE_WEIGHT_CAP);
  });

  it("ne relève jamais le plafond d'un satellite au-dessus de celui du conseiller", () => {
    const caps = weightCaps([f({ isin: "SAT", name: "Small Caps Europe", region: "europe" })], 0.1);
    expect(caps).toEqual([0.1]);
    expect(weightCaps([f({ isin: "SECT", name: "Fonds Santé", sector: "Santé" })], 0.05)).toEqual([0.05]);
  });

  it("ne bride pas à 8 % une classe dont le thème EST la classe", () => {
    // Une SCPI dont le nom contient « immobilier », ou un fonds alternatif :
    // les plafonner comme un pari sectoriel empêcherait leur poche d'atteindre
    // sa cible.
    const caps = weightCaps(
      [
        f({ isin: "SCPI", name: "SCPI Immobilier Europe", assetClass: "immobilier" }),
        f({ isin: "ALT", name: "Fonds Infrastructure", assetClass: "alternatif" }),
      ],
      0.25,
    );
    expect(caps).toEqual([SATELLITE_WEIGHT_CAP, SATELLITE_WEIGHT_CAP]);
  });
});

describe("isThematicBet / thematicPenalty — le pari sectoriel ne s'impose plus par son passé", () => {
  it("reconnaît le pari sectoriel même quand la colonne `sector` dit « Multisecteur »", () => {
    // Cas réel : sur les 6 976 fonds actions primaires de la base, 5 883 portent
    // un secteur « Multisecteur » ou vide — dont ce fonds de banques.
    const banques = f({ isin: "BANK", name: "Axiom European Banks Equity", sector: "Multisecteur", region: "europe" });
    expect(isThematicBet(banques)).toBe(true);
    expect(thematicPenalty(banques)).toBe(THEMATIC_SCORE_PENALTY);
  });

  it("épargne un satellite de zone ou de taille : diversifier n'est pas parier", () => {
    // Pénaliser le fonds Asie ferait préférer deux fonds monde à un fonds monde
    // plus un fonds Asie — combattre la diversification au nom de la
    // diversification.
    for (const g of [
      f({ isin: "ASIA", name: "Morgan Stanley Asia Equity Fund", region: "asia" }),
      f({ isin: "SMALL", name: "Small Caps Europe", region: "europe" }),
      f({ isin: "CORE", name: "MSCI World", region: "world" }),
    ]) {
      expect(isThematicBet(g)).toBe(false);
      expect(thematicPenalty(g)).toBe(0);
    }
  });

  it("reste un départage, pas une disqualification", () => {
    // Même ordre de grandeur que le bonus de notation : un fonds sectoriel
    // nettement supérieur passe encore, il ne passe plus par défaut.
    expect(THEMATIC_SCORE_PENALTY).toBeLessThan(REDUNDANCY_PENALTY);
  });
});

describe("redundancyPenalty — ne pas empiler deux fois le même pari", () => {
  it("pénalise une zone déjà représentée dans la même classe", () => {
    const basket = [f({ isin: "H", assetClass: "actions", region: "usa" })];
    expect(redundancyPenalty(f({ isin: "C", assetClass: "actions", region: "usa" }), basket)).toBeCloseTo(REDUNDANCY_PENALTY, 10);
    expect(redundancyPenalty(f({ isin: "C", assetClass: "actions", region: "asia" }), basket)).toBe(0);
  });

  it("pénalise un secteur déjà représenté, mais pas « Multisecteur »", () => {
    const basket = [f({ isin: "H", assetClass: "actions", region: "world", sector: "Santé" })];
    expect(redundancyPenalty(f({ isin: "C", assetClass: "actions", region: "usa", sector: "Santé" }), basket)).toBeCloseTo(REDUNDANCY_PENALTY, 10);
    const large = [f({ isin: "H", assetClass: "actions", region: "usa", sector: "Multisecteur" })];
    expect(redundancyPenalty(f({ isin: "C", assetClass: "actions", region: "asia", sector: "Multisecteur" }), large)).toBe(0);
  });

  it("ne compare pas des classes différentes", () => {
    const basket = [f({ isin: "H", assetClass: "obligations", region: "world" })];
    expect(redundancyPenalty(f({ isin: "C", assetClass: "actions", region: "world" }), basket)).toBe(0);
  });

  it("s'additionne quand plusieurs lignes portent déjà la même exposition", () => {
    const basket = [
      f({ isin: "H1", assetClass: "actions", region: "usa" }),
      f({ isin: "H2", assetClass: "actions", region: "usa" }),
    ];
    expect(redundancyPenalty(f({ isin: "C", assetClass: "actions", region: "usa" }), basket)).toBeCloseTo(2 * REDUNDANCY_PENALTY, 10);
  });

  it("panier vide : aucune pénalité", () => {
    expect(redundancyPenalty(f({ isin: "C", assetClass: "actions", region: "usa" }), [])).toBe(0);
  });
});

describe("plausibleVolatility — une mesure invraisemblable ne fabrique pas un Sharpe", () => {
  it("relève une volatilité actions non crédible au plancher de la classe", () => {
    // Cas réel : « BEE LTS », Actions Monde, volatilité mesurée à 3,31 %/an.
    // Sans plancher, son Sharpe écrasait tout l'univers et il partait à 25 %.
    expect(plausibleVolatility(0.0331, "actions")).toBeCloseTo(CLASS_VOL_FLOOR.actions, 10);
  });

  it("ne touche pas une volatilité plausible", () => {
    expect(plausibleVolatility(0.16, "actions")).toBeCloseTo(0.16, 10);
    expect(plausibleVolatility(0.04, "obligations")).toBeCloseTo(0.04, 10);
  });

  it("chaque classe a un plancher, et le monétaire reste quasi nul", () => {
    for (const cls of Object.keys(CLASS_VOL_FLOOR) as (keyof typeof CLASS_VOL_FLOOR)[]) {
      expect(CLASS_VOL_FLOOR[cls]).toBeGreaterThanOrEqual(0);
    }
    expect(CLASS_VOL_FLOOR.monetaire).toBeLessThan(CLASS_VOL_FLOOR.obligations);
    expect(CLASS_VOL_FLOOR.obligations).toBeLessThan(CLASS_VOL_FLOOR.actions);
    // Fonds euros : plafonné à la source, aucun plancher (capital garanti).
    expect(CLASS_VOL_FLOOR.fonds_euros).toBe(0);
  });
});

describe("vehicleWeakness — ce qu'un comité de sélection regarde avant la performance", () => {
  it("écarte un fonds trop jeune et un fonds trop petit", () => {
    expect(vehicleWeakness(f({ isin: "A", trackRecordYears: 1.5, aum: 500e6 }))).toBe("jeune");
    expect(vehicleWeakness(f({ isin: "B", trackRecordYears: 8, aum: 8e6 }))).toBe("trop_petit");
  });

  it("suit les seuils du CABINET quand il en a posé, en plus strict comme en plus souple", () => {
    const jeune = f({ isin: "A", trackRecordYears: 4, aum: 500e6 });
    // Plancher de place (3 ans) : ce fonds passe.
    expect(vehicleWeakness(jeune)).toBeNull();
    // Comité exigeant cinq ans : il ne passe plus.
    expect(vehicleWeakness(jeune, { minTrackRecordYears: 5 })).toBe("jeune");

    const petit = f({ isin: "B", trackRecordYears: 8, aum: 20e6 });
    expect(vehicleWeakness(petit)).toBe("trop_petit");
    // Cabinet qui accepte plus petit que le plancher de place.
    expect(vehicleWeakness(petit, { minAumEur: 10e6 })).toBeNull();
  });

  it("un seuil absent retombe sur le plancher de place, jamais sur zéro", () => {
    const petit = f({ isin: "B", trackRecordYears: 8, aum: 8e6 });
    expect(vehicleWeakness(petit, { minTrackRecordYears: null, minAumEur: null })).toBe("trop_petit");
    expect(vehicleWeakness(petit, {})).toBe("trop_petit");
  });

  it("le libellé de restitution annonce le seuil RÉELLEMENT appliqué", () => {
    expect(vehicleWeaknessLabel("jeune")).toBe("moins de 3 ans d'historique");
    expect(vehicleWeaknessLabel("jeune", { minTrackRecordYears: 5 })).toBe("moins de 5 ans d'historique");
    expect(vehicleWeaknessLabel("trop_petit")).toBe("encours inférieur à 50 M€");
    expect(vehicleWeaknessLabel("trop_petit", { minAumEur: 200e6 })).toBe("encours inférieur à 200 M€");
  });

  it("laisse passer un fonds établi", () => {
    expect(vehicleWeakness(f({ isin: "A", trackRecordYears: 8, aum: 500e6 }))).toBeNull();
    expect(vehicleWeakness(f({ isin: "B", trackRecordYears: MIN_TRACK_RECORD_YEARS, aum: MIN_AUM_EUR }))).toBeNull();
  });

  it("ne condamne pas sur une donnée absente", () => {
    // Même convention que les filtres d'univers : on écarte sur un fait établi,
    // pas sur un trou de base.
    expect(vehicleWeakness(f({ isin: "A", trackRecordYears: null, aum: null }))).toBeNull();
    expect(vehicleWeakness(f({ isin: "B", trackRecordYears: 1, aum: null }))).toBe("jeune");
  });

  it("exception PE/SCPI : les classes illiquides échappent à la règle des 3 ans, pas à l'encours", () => {
    // Un FCPR millésimé ou une SCPI récente n'a structurellement pas 3 ans de
    // part cotée : ce n'est pas un défaut du véhicule, c'est sa nature.
    expect(vehicleWeakness(f({ isin: "PE", assetClass: "alternatif", trackRecordYears: 1.5, aum: 500e6 }))).toBeNull();
    expect(vehicleWeakness(f({ isin: "SCPI", assetClass: "immobilier", trackRecordYears: 1, aum: 500e6 }))).toBeNull();
    // L'encours minimal reste exigé : fait établi, indépendant de la cotation.
    expect(vehicleWeakness(f({ isin: "PE", assetClass: "alternatif", trackRecordYears: 1.5, aum: 8e6 }))).toBe("trop_petit");
  });

  it("exempte les fonds euros : la garantie tient lieu de solidité", () => {
    expect(vehicleWeakness(f({ isin: "FE", assetClass: "fonds_euros", trackRecordYears: 1, aum: 1e6 }))).toBeNull();
  });
});

describe("tolérance de perte — répondre à la question posée, pas à une autre", () => {
  it("traduit la perte déclarée en perte tolérée sur un support, avec marge", () => {
    // Un support pris isolément peut avoir perdu plus que le portefeuille qui le
    // contient : sans marge, « pas plus de 10 % » ne laisserait que du monétaire.
    expect(maxDrawdownAllowed(10)).toBeCloseTo(0.15, 10);
    expect(maxDrawdownAllowed(30)).toBeCloseTo(0.45, 10);
    expect(maxDrawdownAllowed(null)).toBeNull();
    expect(maxDrawdownAllowed(0)).toBeNull();
  });

  it("écarte un support qui a perdu plus que ce que le client supporte", () => {
    const allowed = maxDrawdownAllowed(10); // 15 % tolérés sur un support
    expect(withinDrawdownTolerance(f({ isin: "A", maxDrawdown: -0.12 }), allowed)).toBe(true);
    expect(withinDrawdownTolerance(f({ isin: "B", maxDrawdown: -0.35 }), allowed)).toBe(false);
  });

  it("perte inconnue ou tolérance non déclarée : on conserve", () => {
    expect(withinDrawdownTolerance(f({ isin: "A", maxDrawdown: null }), 0.15)).toBe(true);
    expect(withinDrawdownTolerance(f({ isin: "B", maxDrawdown: -0.9 }), null)).toBe(true);
  });
});

describe("housePenalty — ne pas remplir le portefeuille d'une seule gamme", () => {
  it("pénalise chaque ligne déjà présente de la même société de gestion", () => {
    const basket = [f({ isin: "H1", gestionnaire: "Amundi" }), f({ isin: "H2", gestionnaire: "Amundi" })];
    expect(housePenalty(f({ isin: "C", gestionnaire: "Amundi" }), basket)).toBeCloseTo(2 * HOUSE_PENALTY, 10);
    expect(housePenalty(f({ isin: "C", gestionnaire: "Carmignac" }), basket)).toBe(0);
  });

  it("reste plus douce que la redondance d'exposition : c'est un départage", () => {
    expect(HOUSE_PENALTY).toBeLessThan(REDUNDANCY_PENALTY);
  });

  it("gestionnaire inconnu : neutre", () => {
    expect(housePenalty(f({ isin: "C", gestionnaire: null }), [f({ isin: "H", gestionnaire: null })])).toBe(0);
  });
});

describe("ratingBonus — la notation compte, sans commander", () => {
  it("ne récompense qu'au-dessus de trois étoiles, et modestement", () => {
    expect(ratingBonus(5)).toBeCloseTo(2 * RATING_BONUS_PER_STAR, 10);
    expect(ratingBonus(4)).toBeCloseTo(RATING_BONUS_PER_STAR, 10);
    expect(ratingBonus(3)).toBe(0);
    expect(ratingBonus(1)).toBe(0); // jamais de pénalité : la notation regarde le passé
    expect(ratingBonus(null)).toBe(0); // non noté (SCPI, fonds récent) : neutre
  });

  it("le bonus maximal reste inférieur au bonus de faibles frais", () => {
    // Sinon la notation, rétrospective, l'emporterait sur un coût certain.
    expect(ratingBonus(5)).toBeLessThan(0.15);
  });
});

describe("obligations en devise étrangère non couverte, profil prudent", () => {
  const usd = f({ isin: "USD1", name: "US Treasury Bond USD", assetClass: "obligations", euroHedged: false });
  const eur = f({ isin: "EUR1", name: "Euro Government Bond", assetClass: "obligations", euroHedged: true });
  const inconnu = f({ isin: "INC1", name: "Global Bond", assetClass: "obligations", euroHedged: null });

  it("plafond SRI de 3 ou moins : écartées, et comptées", () => {
    const { funds, dropped } = filterAllocatable([usd, eur], [], new Set(), { maxWeightedSri: 3 });
    expect(funds.map((x) => x.isin)).toEqual(["EUR1"]);
    expect(dropped).toEqual({ devise_obligataire: 1 });
  });
  it("profil plus dynamique ou sans plafond : gardées", () => {
    expect(filterAllocatable([usd, eur], [], new Set(), { maxWeightedSri: 4 }).funds).toHaveLength(2);
    expect(filterAllocatable([usd, eur], [], new Set(), {}).funds).toHaveLength(2);
  });
  it("aucune obligation en euros pour les remplacer : on garde plutôt que de vider la classe", () => {
    const { funds, dropped } = filterAllocatable([usd], [], new Set(), { maxWeightedSri: 2 });
    expect(funds).toHaveLength(1);
    expect(dropped.devise_obligataire).toBeUndefined();
  });
  it("devise inconnue ou fonds imposé : gardés", () => {
    expect(filterAllocatable([usd, eur, inconnu], ["usd1"], new Set(), { maxWeightedSri: 3 }).funds).toHaveLength(3);
  });
});
