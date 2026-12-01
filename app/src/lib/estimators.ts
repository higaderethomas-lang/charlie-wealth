// Estimateurs robustes du moteur d'allocation. Trois corrections vivent ICI
// (shrinkage des corrélations, bonus d'encours, pénalité de drawdown) ; les
// deux autres (μ rétréci
// vers l'hypothèse du fonds selon la longueur d'historique, planchers de
// plausibilité de σ) vivent dans ./portfolioQuality (plannedReturn /
// plausibleVolatility) — ne pas dupliquer.
//
// Cette hypothèse est propre au fonds (classe corrigée de l'écart aux frais
// médians, cf. fundReturnPrior), pas uniforme sur la classe. Un prior uniforme
// ferait du rétrécissement une transformée affine identique pour toute la
// classe : il comprimerait les écarts de performance passée sans changer leur
// ORDRE, et le classement intra-classe resterait piloté à 100 % par la fenêtre
// écoulée.
//
// 1. SHRINKAGE DES CORRÉLATIONS (à la Ledoit-Wolf, cible = priors de classe).
//    Une corrélation Pearson estimée sur 3 ans de rendements hebdo est bruitée
//    et instable (elle monte vers 1 en crise, exactement quand la
//    diversification devrait protéger). Correction : mélanger chaque ρ observé
//    avec le prior de sa paire de classes (correlation.classCorrelation) — les
//    paires SANS historique commun gardent le prior plein, comme avant. La
//    covariance de l'optimiseur devient plus stable sans jeter l'observation,
//    et le reporting continue de restituer le ρ MESURÉ.
//
// 2. PÉNALITÉ DE DRAWDOWN À LA SÉLECTION. σ symétrique ne capte pas les queues
//    de distribution : à Sharpe égal, un fonds qui a perdu 45 % au pire
//    n'équivaut pas à un fonds qui a perdu 12 %. Pénalité DOUCE dans le score de
//    sélection au-delà d'une perte « normale » — automatique, aucun réglage
//    demandé au client (complète la tolérance DÉCLARÉE de portfolioQuality, qui
//    reste une contrainte optionnelle). Inconnu → 0 : on ne pénalise pas un trou
//    de données, cohérent avec la philosophie du moteur.
//
// Fonctions PURES et déterministes.

// ─── 1. Shrinkage des corrélations ───────────────────────────────────────────

/**
 * Poids de la corrélation OBSERVÉE dans la corrélation utilisée par la
 * covariance (le complément va au prior de classe). 0,7 : l'observation domine
 * quand elle existe, le prior amortit le bruit d'estimation et rapproche les
 * paires d'une même classe de leur comportement de crise (ρ↑).
 */
export const CORR_OBSERVED_WEIGHT = 0.7;

/**
 * ρ robuste : mélange observation/prior. `observed` null (pas d'historique
 * commun) → prior plein, comportement historique du moteur inchangé.
 */
export function shrinkCorrelation(observed: number | null, prior: number): number {
  if (observed == null) return prior;
  return CORR_OBSERVED_WEIGHT * observed + (1 - CORR_OBSERVED_WEIGHT) * prior;
}

// ─── 2. Bonus d'encours (sélection) — préférence flagship ────────────────────

/** Bonus maximal d'encours (points de score) — l'ordre du bonus frais. */
export const AUM_BONUS_MAX = 0.15;
/** Encours à partir duquel le bonus démarre (100 M€ → 0 point). */
const AUM_BONUS_FLOOR_EUR = 100_000_000;
/** Décades au-dessus du plancher pour atteindre le bonus max (2 → 10 Md€). */
const AUM_BONUS_DECADES = 2;

/**
 * Bonus de score LOGARITHMIQUE pour l'encours (règle produit) :
 * un CGP propose plus volontiers un flagship connu qu'un fonds confidentiel —
 * l'encours est une vraie dimension d'adéquation (risque de fermeture/fusion et
 * d'illiquidité des petits véhicules, crédibilité en rendez-vous client). Barème :
 * 100 M€ → 0 ; 1 Md€ → +0,075 ; ≥ 10 Md€ → +0,15 (plafonné). L'échelle log
 * récompense la taille sans écraser le reste du score : à qualité PROCHE le
 * gros fonds gagne, un Sharpe nettement supérieur l'emporte toujours.
 * Encours inconnu → 0 (pas de bonus, pas de pénalité — le plancher dur
 * MIN_AUM_EUR de portfolioQuality gère déjà les véhicules trop petits).
 */
export function aumBonus(aum: number | null | undefined): number {
  if (aum == null || !Number.isFinite(aum) || aum <= AUM_BONUS_FLOOR_EUR) return 0;
  const decades = Math.log10(aum / AUM_BONUS_FLOOR_EUR);
  return AUM_BONUS_MAX * Math.min(decades / AUM_BONUS_DECADES, 1);
}

// ─── 3. Pénalité de drawdown (sélection) ─────────────────────────────────────

/** Perte max « normale » (fraction) : aucune pénalité en dessous de 10 %. */
export const DD_PENALTY_THRESHOLD = 0.1;
/** Pente de la pénalité au-delà du seuil (points de score par fraction de perte). */
export const DD_PENALTY_SLOPE = 0.5;

/**
 * Pénalité de score pour la perte maximale historique. Accepte la fraction
 * SIGNÉE de FundInput.maxDrawdown (-0.35) comme une magnitude (0.35). Douce et
 * bornée par construction : un fonds à −40 % perd 0,15 point de score (l'ordre
 * de grandeur du bonus frais) — il reste sélectionnable si son Sharpe l'emporte
 * nettement, mais ne gagne plus les départages serrés. null/inconnu → 0.
 */
export function drawdownPenalty(maxDrawdown: number | null | undefined): number {
  if (maxDrawdown == null || !Number.isFinite(maxDrawdown)) return 0;
  return DD_PENALTY_SLOPE * Math.max(0, Math.abs(maxDrawdown) - DD_PENALTY_THRESHOLD);
}
