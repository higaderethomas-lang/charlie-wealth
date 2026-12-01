// Stress test et sensibilité du portefeuille — logique pure.
//
// Le moteur d'estimation vit dans le RPC inv_fund_factor_betas (bêtas par fonds
// contre trois indices : actions monde, souverain euro, haut rendement euro).
// Ici on fait trois choses, toutes sans réseau : agréger ces bêtas aux poids
// courants, décider ce qui est PUBLIABLE, et appliquer les scénarios.
//
// L'agrégation est exacte, pas approchée : la régression étant linéaire, le bêta
// d'un portefeuille est la somme pondérée des bêtas de ses lignes. C'est ce qui
// permet aux curseurs de poids de bouger sans rappeler la base.

// Une ligne de portefeuille se décrit ici comme partout ailleurs : c'est le
// `Holding` du moteur, pas un jumeau local. En redéclarer un à l'identique
// laisserait deux définitions du même objet qui divergeraient au premier champ
// ajouté d'un seul côté.
import type { Holding } from "@/lib/portfolio";

export type { Holding };

/** Bêtas d'un fonds, tels que renvoyés par inv_fund_factor_betas. */
export interface FundBetas {
  isin: string;
  /** Sensibilité aux actions monde (MSCI World, EUR). */
  beta_eq: number;
  /** Sensibilité au souverain euro. Sa BAISSE est la hausse des taux. */
  beta_govt: number;
  /** Sensibilité au haut rendement euro (crédit). */
  beta_hy: number;
  /** Part de variance expliquée par les trois facteurs. `null` si capital garanti. */
  r2: number | null;
  volatility: number;
  /** Risque annuel que les facteurs n'expliquent PAS. La garde anti-série-cassée. */
  residual_vol: number;
  n_points: number | null;
  /** `garanti` = fonds euros, insensible par construction et non par estimation. */
  basis: "estime" | "garanti";
}

export interface FactorBetasResponse {
  meta: {
    start: string | null;
    end: string | null;
    years: number;
    min_points: number;
    max_gap: number;
    requested: number;
    used: number;
  };
  funds: FundBetas[];
  excluded: string[];
}

/** Un choc, exprimé en variation de chacun des trois indices (fractions). */
export interface Scenario {
  key: string;
  label: string;
  eq: number;
  govt: number;
  hy: number;
  /** D'où viennent ces chiffres. Affiché : un scénario sans provenance ne vaut rien. */
  calibration: string;
  /** `true` si le scénario a été MESURÉ dans nos séries, `false` s'il est posé. */
  observed: boolean;
}

/**
 * Trois scénarios, dont deux relevés dans nos propres séries d'indices — un
 * choc n'est crédible devant un client que si on peut dire quand il a eu lieu.
 *
 * Ce que nous NE proposons pas : 2008 et le Covid. Nos VL de fonds ne commencent
 * qu'en 2021 (aucun fonds ne couvre 2008, 34 couvrent mars 2020) : un scénario
 * « crise de 2008 » serait un chiffre inventé sur des bêtas estimés ailleurs.
 * Le krach sévère ci-dessous tient ce rôle, sans prétendre rejouer une date.
 */
export const SCENARIOS: Scenario[] = [
  {
    key: "actions",
    label: "Choc actions",
    eq: -0.20,
    govt: 0.005,
    hy: -0.011,
    calibration: "Mesuré du 17 février au 21 avril 2025 : actions monde −19,8 %.",
    observed: true,
  },
  {
    key: "taux",
    label: "Inflation et remontée des taux",
    eq: -0.14,
    govt: -0.18,
    hy: -0.142,
    calibration:
      "Mesuré du 3 janvier au 14 octobre 2022 : souverain euro −18,0 %, actions −14,0 %.",
    observed: true,
  },
  {
    key: "krach",
    label: "Krach sévère",
    eq: -0.39,
    govt: 0.05,
    hy: -0.25,
    calibration:
      "Hypothèse, non observée dans nos séries : choc actions de type 1 de Solvabilité II (−39 %).",
    observed: false,
  },
];

/**
 * Une estimation est publiable si le modèle DÉCRIT le fonds (r2 ≥ 0,6), ou si le
 * fonds ne bouge pas assez pour que ça compte (risque inexpliqué ≤ 3 %/an, cas
 * du monétaire — « insensible » y est la bonne réponse, pas un aveu d'échec).
 *
 * Les deux conditions sont nécessaires ensemble : le r2 seul rejetterait les
 * monétaires, dont il est normalement nul ; le risque résiduel seul rejetterait
 * les fonds actions, volatils par nature. C'est leur conjonction qui isole le
 * vrai cas à écarter — un fonds qui bouge beaucoup sans qu'on sache pourquoi,
 * signature d'une série de VL cassée.
 */
export const R2_MIN = 0.6;
export const RESIDUAL_VOL_MAX = 0.03;

export function isPublishable(b: FundBetas): boolean {
  if (b.basis === "garanti") return true;
  return (b.r2 != null && b.r2 >= R2_MIN) || b.residual_vol <= RESIDUAL_VOL_MAX;
}

/**
 * Part du portefeuille sous laquelle on n'affiche pas de chiffre. Sous ce seuil,
 * l'impact calculé ne porterait que sur une minorité de l'encours et se lirait
 * pourtant comme le résultat du portefeuille entier — même raisonnement que le
 * plancher de couverture des camemberts de répartition.
 */
export const COVERAGE_MIN = 0.6;

export interface AggregatedBetas {
  eq: number;
  govt: number;
  hy: number;
  /** Part des poids (0-1) réellement couverte par une estimation publiable. */
  coverage: number;
  /** Lignes écartées, pour les nommer au lieu de les taire. */
  uncovered: string[];
  /** Part couverte qui l'est par capital garanti plutôt que par estimation. */
  guaranteedWeight: number;
}

/**
 * Bêtas du portefeuille : somme des bêtas pondérée par les poids, sur les seules
 * lignes publiables.
 *
 * Les poids sont normalisés sur le TOTAL du portefeuille, pas sur les seules
 * lignes couvertes. Renormaliser sur les lignes couvertes ferait disparaître le
 * trou : un portefeuille à moitié illisible afficherait l'impact de sa moitié
 * lisible comme s'il valait pour le tout. Ici, une ligne non couverte tire
 * l'impact vers zéro ET fait baisser `coverage`, qui est affiché.
 */
export function aggregateBetas(
  holdings: Holding[],
  betas: FundBetas[],
): AggregatedBetas {
  const byIsin = new Map(betas.map((b) => [b.isin, b]));
  const total = holdings.reduce((s, h) => s + Math.max(0, h.weight), 0);
  if (total <= 0) {
    return { eq: 0, govt: 0, hy: 0, coverage: 0, uncovered: [], guaranteedWeight: 0 };
  }

  let eq = 0, govt = 0, hy = 0, covered = 0, guaranteed = 0;
  const uncovered: string[] = [];

  for (const h of holdings) {
    const w = Math.max(0, h.weight) / total;
    if (w <= 0) continue;
    const b = byIsin.get(h.isin);
    if (!b || !isPublishable(b)) {
      uncovered.push(h.isin);
      continue;
    }
    eq += w * b.beta_eq;
    govt += w * b.beta_govt;
    hy += w * b.beta_hy;
    covered += w;
    if (b.basis === "garanti") guaranteed += w;
  }

  return { eq, govt, hy, coverage: covered, uncovered, guaranteedWeight: guaranteed };
}

/**
 * Impact d'un scénario, en fraction de l'encours total (−0,12 = −12 %).
 * Modèle linéaire : impact = Σ bêta_facteur × choc_facteur.
 *
 * `+ 0` normalise le zéro négatif : un portefeuille intégralement en fonds euros
 * a tous ses bêtas à zéro, et 0 × (−0,20) rend `-0` en JavaScript, que
 * `Intl.NumberFormat` écrit « −0,0 % ». Un capital garanti annoncerait une perte.
 */
export function scenarioImpact(b: AggregatedBetas, s: Scenario): number {
  return b.eq * s.eq + b.govt * s.govt + b.hy * s.hy + 0;
}

/** Impact en euros, si le conseiller a saisi un montant. */
export function impactEur(impact: number, amountEur: number | null): number | null {
  return amountEur == null || !Number.isFinite(amountEur) ? null : impact * amountEur;
}
