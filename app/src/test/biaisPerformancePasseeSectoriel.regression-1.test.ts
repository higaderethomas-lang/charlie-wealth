import { describe, it, expect } from "vitest";
import { toFundInput, type FundRow } from "../lib/allocationInput";
import { selectionScore, type FundInput } from "../lib/optimizer";
import {
  plannedReturn,
  weightCaps,
  isThematicBet,
  ratingBonus,
  THEMATIC_WEIGHT_CAP,
  THEMATIC_SCORE_PENALTY,
} from "../lib/portfolioQuality";
import { aumBonus, drawdownPenalty } from "../lib/estimators";
import { annualizeCumul } from "../lib/format";

// Régression — « la construction s'appuie sur les performances passées, ce qui
// crée un biais en faveur des meilleurs fonds d'hier ».
//
// Retour d'un conseiller sur une allocation actions équilibrée qui portait 10 %
// d'un fonds de banques européennes, meilleure performance de sa catégorie sur
// trois ans. Le reproche visait juste, mais pas là où on le croyait : le moteur
// ne prenait déjà PAS la performance brute — `plannedReturn` la rétrécit vers
// une hypothèse de classe. Le défaut était que ce prior valait le MÊME 6,5 %
// pour tous les fonds actions, ce qui fait du rétrécissement une transformation
// affine identique pour toute la classe : elle comprime les écarts de
// performance passée sans jamais changer leur ORDRE. Le classement de la poche
// actions restait donc piloté à 100 % par les trois dernières années.

const RISK_FREE = 0.02; // défaut de l'API d'allocation

/**
 * Le score de sélection TEL QU'IL ÉTAIT : prior de classe uniforme, bonus de
 * frais à 0,15, aucun terme structurel. Reproduit ici pour que l'effet du
 * correctif soit mesuré et non affirmé.
 */
function ancienScore(perf3yCumul: number, f: FundInput): number {
  // Même annualisation que le moteur (arrondie au centième de point), sinon la
  // comparaison mesurerait aussi l'écart de formule.
  const annualise = annualizeCumul(perf3yCumul, 3)! / 100;
  // `null` VOULU : c'est ce qui reproduit le prior de classe nu d'avant.
  const ancienER = plannedReturn(annualise, "actions", "3y", null);
  const ter = f.ter ?? 0.015;
  return (
    (ancienER - RISK_FREE) / f.volatility +
    Math.max(0, 0.15 * (1 - ter / 0.03)) +
    0.2 * ((f.dataCompleteness ?? 50) / 100) +
    ratingBonus(f.rating) +
    aumBonus(f.aum) -
    drawdownPenalty(f.maxDrawdown)
  );
}

// ─── Le cas signalé, avec les chiffres réels de la base au 16/08/2026 ────────

const AXIOM: FundRow = {
  isin: "LU1876459212",
  name: "AXIOM LUX AXIOM EUROPEAN BANKS EQUITY HC EUR(V) ACCUMULATION",
  asset_class_broad: "action",
  category_normalized: "Actions Sectorielles",
  sector: "Finance",
  region_normalized: "europe",
  management_style: "actif",
  risk_score: 5,
  ongoing_charges: 0.0264,
  aum_eur: 605_000_000,
  morningstar_rating: 5,
  performance_3y: 43.19,
  volatility_3y: 18.7186,
  max_drawdown_3y: -19.1021,
  track_record_years: 7.4,
  data_completeness: 100,
};

const ETF_EUROPE: FundRow = {
  isin: "LU0274209237",
  name: "XTRACKERS MSCI EUROPE UCITS ETF",
  asset_class_broad: "action",
  category_normalized: "Actions",
  sector: "Multisecteur",
  region_normalized: "europe",
  management_style: "passif",
  risk_score: 5,
  ongoing_charges: 0.0012,
  aum_eur: 7_721_000_000,
  morningstar_rating: 4,
  performance_3y: 20.07,
  volatility_3y: 14.9605,
  max_drawdown_3y: -11.3616,
  track_record_years: 19.6,
  data_completeness: 100,
};

describe("le cas signalé : 10 % d'un fonds de banques européennes", () => {
  const axiom = toFundInput(AXIOM)!;
  const etf = toFundInput(ETF_EUROPE)!;

  it("l'écart en faveur de la brique large est nettement creusé", () => {
    // Sur CE duel, la brique large gagnait déjà — l'ancien bonus de frais à
    // 0,15 lui donnait 0,126 d'avance, que les 12,7 %/an du fonds sectoriel ne
    // rattrapaient pas tout à fait. Le fonds entrait donc dans le portefeuille
    // non pas en battant l'ETF, mais en gagnant le créneau SUIVANT de la poche
    // actions, face à des candidats que sa fenêtre de trois ans écrasait.
    //
    // Ce que le correctif change se mesure sur la marge : elle passe d'un
    // départage serré à un écart franc, malgré la division par trois du bonus
    // de frais (qui, lui, comptait les frais une seconde fois).
    const avant = ancienScore(20.07, etf) - ancienScore(43.19, axiom);
    const apres = selectionScore(etf, RISK_FREE) - selectionScore(axiom, RISK_FREE);
    expect(avant).toBeGreaterThan(0);
    expect(apres).toBeGreaterThan(avant * 1.5);
  });

  it("sans que la performance passée ait été effacée pour autant", () => {
    // Le correctif ne nie pas ce que le fonds a fait : son espérance reste
    // au-dessus de l'hypothèse de sa classe et de celle de l'ETF. Ce qui a
    // changé, c'est que trois ans de dispersion sectorielle ne suffisent plus
    // à emporter la sélection à eux seuls.
    expect(axiom.expectedReturn).toBeGreaterThan(etf.expectedReturn);
    expect(axiom.expectedReturn).toBeGreaterThan(0.065);
  });

  it("les frais séparent enfin deux fonds que le prior de classe confondait", () => {
    // 2,64 % contre 0,12 % : le seul écart entre ces deux fonds qui soit connu
    // d'avance plutôt qu'observé. Il ne jouait jusqu'ici que comme départage
    // dans le score, jamais dans l'espérance.
    const memeFondsMoinsCher = toFundInput({ ...AXIOM, isin: "TEST", ongoing_charges: 0.0012 })!;
    expect(memeFondsMoinsCher.expectedReturn).toBeGreaterThan(axiom.expectedReturn);
  });

  it("et le pari sectoriel est plafonné à 8 %, pas à 15 %", () => {
    // Les 10 % vus par le conseiller passaient SOUS le plafond satellite : le
    // garde-fou avait joué, il était seulement trop lâche pour un secteur
    // unique dans une allocation présentée comme équilibrée. Noter que la
    // colonne `sector` ne suffisait pas à le reconnaître sur toutes ses parts —
    // certaines portent « Multisecteur ». C'est le nom qui tranche.
    expect(isThematicBet(axiom)).toBe(true);
    expect(isThematicBet(toFundInput({ ...AXIOM, isin: "X", sector: "Multisecteur" })!)).toBe(true);
    expect(isThematicBet(etf)).toBe(false);
    const [capAxiom, capEtf] = weightCaps([axiom, etf], 0.35);
    expect(capAxiom).toBe(THEMATIC_WEIGHT_CAP);
    expect(capEtf).toBe(0.35);
    expect(capAxiom).toBeLessThan(0.1); // les 10 % signalés ne repassent pas
  });
});

// ─── Le duel que le correctif renverse vraiment ──────────────────────────────

/**
 * Deux fonds actions Europe rigoureusement identiques — mêmes frais (ceux de la
 * médiane de leur classe, donc même prior), même notation, même encours, même
 * perte max, même complétude. SEULE différence : l'un est un pari sectoriel dont
 * la fenêtre de trois ans a été meilleure.
 *
 * C'est la configuration où le biais se voyait à l'état pur : rien d'autre que
 * la performance passée ne les départageait, et elle suffisait.
 */
const base: Partial<FundRow> = {
  asset_class_broad: "action",
  region_normalized: "europe",
  ongoing_charges: 0.012, // frais médians des actions : le prior est identique
  aum_eur: 1_000_000_000,
  morningstar_rating: 4,
  max_drawdown_3y: -15,
  track_record_years: 8,
  data_completeness: 100,
  risk_score: 5,
};

const SECTORIEL: FundRow = {
  ...base,
  isin: "FR0000000001",
  name: "Fonds Actions Santé Europe",
  sector: "Santé",
  performance_3y: 30, // 9,1 %/an
  volatility_3y: 17,
} as FundRow;

const LARGE: FundRow = {
  ...base,
  isin: "FR0000000002",
  name: "ETF Actions Europe",
  sector: "Multisecteur",
  performance_3y: 20, // 6,3 %/an
  volatility_3y: 14,
} as FundRow;

describe("à frais et qualité égaux, le passé ne suffit plus à emporter le créneau", () => {
  const sectoriel = toFundInput(SECTORIEL)!;
  const large = toFundInput(LARGE)!;

  it("le pari sectoriel gagnait le départage", () => {
    expect(ancienScore(30, sectoriel)).toBeGreaterThan(ancienScore(20, large));
  });

  it("il le perd désormais", () => {
    expect(selectionScore(large, RISK_FREE)).toBeGreaterThan(selectionScore(sectoriel, RISK_FREE));
  });

  it("l'écart tient au seul terme structurel, les frais étant identiques", () => {
    // Même prior (mêmes frais), donc la seule chose qui a bougé entre les deux
    // scores est le malus sectoriel. Vérifié plutôt que supposé : si l'écart
    // valait autre chose, c'est qu'un second terme jouerait à leur insu.
    const ecartAvant = ancienScore(30, sectoriel) - ancienScore(20, large);
    const ecartApres = selectionScore(sectoriel, RISK_FREE) - selectionScore(large, RISK_FREE);
    expect(ecartAvant - ecartApres).toBeCloseTo(THEMATIC_SCORE_PENALTY, 10);
  });

  it("mais un fonds sectoriel nettement supérieur reste sélectionnable", () => {
    // C'est un départage, pas une disqualification : le malus vaut 0,08, un
    // écart de Sharpe franc le dépasse sans peine.
    const tresSuperieur = toFundInput({ ...SECTORIEL, isin: "FR0000000003", performance_3y: 60 })!;
    expect(selectionScore(tresSuperieur, RISK_FREE)).toBeGreaterThan(
      selectionScore(large, RISK_FREE),
    );
  });
});
