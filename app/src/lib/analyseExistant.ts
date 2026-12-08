// Moteur de recommandations de l'onglet « Analyse de l'existant »
// (docs/analyse-existant-spec.md §5). Principe : on ne refait PAS le
// portefeuille — chaque brique analytique produit un DIAGNOSTIC ciblé
// (constat chiffré → conseil minimal), trié par impact, plafonné pour éviter
// l'effet « tout rouge ».
//
// NUMÉROTATION. Les R… renvoient à la table de la spec, et à elle seule.
// 🛑 Ce fichier a appelé un temps « R5 » et « R6 » deux diagnostics qui ne
// sont pas ceux de la spec (R5 y est la sous-performance vs indice, R6
// l'inadéquation au profil) : le backlog se lisait plus avancé qu'il n'était.
// Les diagnostics nés du code, hors table, portent désormais un S…
//   Livrés de la spec : R1 corrélation · R2 doublons de sous-jacents
//                       · R3 concentration · R4 frais de ligne
//                       · R5 sous-performance durable · R6 profil de risque
//                       · R7 trou de diversification · R9 perte encaissée
//                       · R10 frais du contrat
//   Hors table        : S1 classes surpondérées · S2 couple rendement/risque
//                       · S3 dispersion · R3 bis ligne dominante
//                       · R4 bis frais moyens du portefeuille
//   Backlog spec      : R8 (attend le taux servi par contrat)

import type { PortfolioCorrelation } from "@/lib/portfolio";
import type { Expo } from "@/lib/lookthrough";
import type { AssetClass } from "@/lib/optimizer";
import { sriBandFor, targetsForProfile } from "@/lib/profileToConstraints";
import { CLASS_LABEL } from "@/lib/allocationRationale";
import { RISK_LABEL, type RiskProfile, type PerteMax } from "@/lib/clientProfile";

/** Nombre au format français (virgule décimale) pour les textes de conseil. */
const fr = (v: number, d = 2) => v.toFixed(d).replace(".", ",");

/** Montant en euros arrondi à l'unité, pour chiffrer un surcoût annuel. */
const eur0 = new Intl.NumberFormat("fr-FR", {
  style: "currency", currency: "EUR", maximumFractionDigits: 0,
});

type RecoKind =
  | "correlation"
  | "concentration"
  | "allocation"
  | "liquidite"
  | "risque"
  | "frais";

export interface Recommendation {
  kind: RecoKind;
  /** Titre court affichable (« Fonds très corrélés »). */
  title: string;
  /** Constat chiffré, prêt à afficher. */
  detail: string;
  /** Impact relatif (tri décroissant) — 0..1, heuristique par règle. */
  impact: number;
}

// Seuils spec §5 (à calibrer avec l'usage — documentés dans le PDF client).
const CORRELATION_PAIR_THRESHOLD = 0.9;
const CORRELATION_AVG_THRESHOLD = 0.75;
const GEO_CONCENTRATION_MAX = 60; // % du portefeuille sur une zone
const SECTOR_CONCENTRATION_MAX = 35; // % sur un secteur
const EXPENSIVE_DELTA_PT = 0.5; // pt de TER au-dessus de la médiane
const EXPENSIVE_MIN_WEIGHT = 3; // % du portefeuille minimum
export const MAX_RECOMMENDATIONS = 6;

// Repères d'allocation (spec §5) : au-delà, la classe appelle un commentaire
// structurel — opacité (gestion déléguée), sur-sécurisation, illiquidité, cash-drag.
const CLASS_WEIGHT_LIMITS: Partial<Record<AssetClass, number>> = {
  diversifie: 40, // allocations flexibles = boîte noire déléguée, frais élevés
  fonds_euros: 50, // capital garanti mais rendement réel ~nul après inflation
  immobilier: 25, // SCPI/SCI = liquidité lente, frais d'entrée élevés
  monetaire: 15, // au-delà du besoin de liquidité = frein à la performance
};
const TOP_HOLDING_MAX = 25; // % sur une seule ligne = concentration mono-support
const TER_PORTFOLIO_HIGH = 2.0; // %/an de frais courants moyens = portefeuille cher
const DISPERSION_MAX = 25; // nb de supports au-delà duquel la perf se dilue
const RISK_VOL_FLOOR = 8; // % de vol mini pour juger le couple rendement/risque
const RISK_REWARD_MIN = 0.4; // rendement/vol en deçà = risque mal rémunéré

// R10 — frais du CONTRAT (l'enveloppe), distincts des frais des supports.
// Repères mesurés sur `investissement_av_contract_terms` :
// 799 contrats renseignés, Q1 0,845 · médiane 0,96 · Q3 1,00 · P95 1,17 · max 2,00.
// La distribution est SERRÉE : 45 contrats dépassent 1,10 %, 13 dépassent 1,26 %.
// D'où deux paliers plutôt qu'un seuil unique — le premier dit « au-dessus du
// marché », le second « nettement au-dessus ». Le seuil de la spec (médiane
// + 0,3 pt = 1,26) ne visait que 1,6 % des contrats : trop tardif pour un
// diagnostic dont l'intérêt est justement d'être dit tôt.
// 🛑 Ces repères ne se déduisent pas d'un ordre de grandeur, ils se MESURENT :
// les remesurer par `percentile_cont` avant de les changer, jamais à vue.
export const CONTRACT_FEE_MARKET_MEDIAN = 0.96; // %/an, frais de gestion UC
const CONTRACT_FEE_ABOVE_MARKET_PT = 0.14; // → 1,10 % : au-dessus du marché
const CONTRACT_FEE_WELL_ABOVE_PT = 0.3; // → 1,26 % : nettement au-dessus (seuil spec)

/** Paire de fonds sur-corrélés (R1). */
export interface CorrelatedPair {
  a: string;
  b: string;
  rho: number;
}

/**
 * R1 — paires au-dessus du seuil, triées par corrélation décroissante.
 * `correlation` vient du RPC inv_portfolio_analyze ({a, b, c}).
 */
export function overCorrelatedPairs(
  correlation: PortfolioCorrelation[],
  threshold = CORRELATION_PAIR_THRESHOLD,
): CorrelatedPair[] {
  return correlation
    .filter((p) => p.c !== null && p.c >= threshold && p.a !== p.b)
    .map((p) => ({ a: p.a, b: p.b, rho: p.c as number }))
    .sort((x, y) => y.rho - x.rho);
}

/** Corrélation moyenne des paires (null si aucune paire renseignée). */
export function averageCorrelation(
  correlation: PortfolioCorrelation[],
): number | null {
  const vals = correlation.filter((p) => p.c !== null && p.a !== p.b).map((p) => p.c as number);
  if (vals.length === 0) return null;
  return vals.reduce((s, v) => s + v, 0) / vals.length;
}

/** Ligne enrichie pour le diagnostic frais (R4). */
export interface FeeLine {
  isin: string;
  name: string;
  /** TER en % (ex. 1.8), null si inconnu. */
  ter: number | null;
  /** Poids en % du portefeuille (0-100). */
  weight: number;
}

/** Médiane des TER connus (null si aucun). */
export function medianTer(lines: FeeLine[]): number | null {
  const known = lines.map((l) => l.ter).filter((t): t is number => t !== null).sort((a, b) => a - b);
  if (known.length === 0) return null;
  const mid = Math.floor(known.length / 2);
  return known.length % 2 === 1 ? known[mid] : (known[mid - 1] + known[mid]) / 2;
}

/**
 * R4 — lignes sensiblement plus chères que la médiane du portefeuille
 * (TER > médiane + delta) ET pesant assez pour que ça compte. Triées par
 * surcoût pondéré décroissant.
 */
export function expensiveLines(
  lines: FeeLine[],
  deltaPt = EXPENSIVE_DELTA_PT,
  minWeight = EXPENSIVE_MIN_WEIGHT,
): (FeeLine & { median: number; surcost: number })[] {
  const median = medianTer(lines);
  if (median === null) return [];
  return lines
    .filter((l) => l.ter !== null && l.ter > median + deltaPt && l.weight >= minWeight)
    .map((l) => ({
      ...l,
      median,
      // Surcoût annuel en pt de portefeuille : (TER - médiane) × poids.
      surcost: ((l.ter as number) - median) * (l.weight / 100),
    }))
    .sort((a, b) => b.surcost - a.surcost);
}

// R5 — retard durable face au repère. Le seuil n'est pas zéro, et ce n'est pas
// un chiffre choisi : c'est LE COÛT DU FONDS LUI-MÊME.
//
// 🛑 Ce que compare réellement la donnée (mesure sur la base). Sur les 7 519
// OPCVM qui portent un alpha 3 ans ET 5 ans, **8** sont comparés à l'indice
// qu'ils RÉPLIQUENT ; pour tous les autres, le pipeline de données a assigné un
// indice-repère par règle (classe d'actifs + région). Ce n'est ni une moyenne
// de pairs, ni l'indice de référence officiel du fonds : c'est un proxy.
// Le diagnostic doit donc NOMMER le repère et non le sous-entendre.
//
// 🛑 Et un seuil à zéro ne discriminerait rien : **55,4 %** des fonds ont un
// alpha négatif sur les deux fenêtres, mécaniquement — le repère est calculé
// brut de frais, si bien que le fonds médian le manque d'exactement son coût
// (médiane de l'alpha −1,09 %/an contre 1,07 %/an de frais médians, mesuré).
// Un diagnostic qui parle sur une ligne sur deux ne dirait rien au conseiller.
// On compare donc l'alpha aux FRAIS : au-delà, le retard n'est plus explicable
// par le seul coût, dont R4 parle déjà. Sur la population : 43,4 %.
//
// 🛑 CE QUE LE DIAGNOSTIC NE DIT PAS, ET POURQUOI. Contrôle positif fait sur les
// six pires OPCVM : « Active Solar » (−29,9 %/an), « BNP Energy Transition »
// (−20,5), « Clean Energy Solutions » (−20,4)… tous comparés au MSCI World, tous
// thématiques. Leur retard mesure d'abord l'écart entre un THÈME et le marché
// large — le gérant a fait exactement ce pour quoi il est mandaté. Conclure « ce
// n'est pas le tarif, c'est la gestion » serait faux ici, et pousserait à vendre
// le bas d'un cycle sectoriel. La règle constate donc l'écart, nomme le repère,
// et laisse la cause au conseiller : c'est lui qui sait si la ligne est un pari
// thématique assumé ou un fonds de fond de portefeuille qui déçoit.
const UNDERPERF_MIN_WEIGHT = 3; // % du portefeuille, comme R4

/** Ligne en retard durable sur son référentiel (R5). */
export interface UnderperformingLine {
  isin: string;
  name: string;
  /** Écart annualisé sur 3 ans, en points (négatif). */
  alpha3y: number;
  /** Écart annualisé sur 5 ans, en points (négatif). */
  alpha5y: number;
  /** Frais courants du fonds en %/an, qui servent de seuil. */
  feePct: number;
  /** Poids dans le portefeuille (0-100). */
  weight: number;
  /** true si le repère a été ASSIGNÉ par règle, false si le fonds le réplique. */
  vsCategory: boolean;
  /** Nom du repère (« MSCI World »), pour que le conseiller juge sa pertinence. */
  benchmarkIndex: string | null;
  /** Retard net de frais sur la fenêtre la moins mauvaise, en points/an. */
  netLagPt: number;
}

/**
 * R5 — le fonds fait-il durablement moins bien que son référentiel, au-delà de
 * ce que ses frais expliquent ?
 *
 * Trois conditions cumulatives, aucune arbitraire :
 *   1. l'écart est négatif au-delà des frais sur 3 ans **et** sur 5 ans — la
 *      persistance est ce qui sépare un accident de marché d'une gestion en
 *      retard, et c'est la formulation de la spec ;
 *   2. le fonds pèse au moins `minWeight` % — arbitrer une ligne à 1 % ne
 *      change rien au portefeuille (même seuil que R4) ;
 *   3. les frais sont connus — sans eux il n'y a pas de seuil, et un 0 par
 *      défaut ferait passer la moitié du catalogue pour défaillante.
 *
 * 🛑 `feePct` et `alpha*` doivent arriver dans la MÊME unité (points de
 * pourcentage). En base ils ne le sont pas — le TER y est une fraction, l'alpha
 * un pourcentage — et la comparaison brute passerait au vert sans rien
 * détecter. La conversion appartient à `/api/releve` (`feeFracToPct`), pas ici.
 */
export function underperformingLines(
  lines: UnderperfInput[],
  minWeight = UNDERPERF_MIN_WEIGHT,
): UnderperformingLine[] {
  const out: UnderperformingLine[] = [];
  for (const l of lines) {
    const { alpha3y, alpha5y, feePct, weight } = l;
    if (alpha3y == null || alpha5y == null) continue;
    if (!Number.isFinite(alpha3y) || !Number.isFinite(alpha5y)) continue;
    if (feePct == null || !Number.isFinite(feePct) || feePct <= 0) continue;
    if (weight < minWeight) continue;
    // Le retard doit excéder les frais sur les DEUX fenêtres.
    if (!(alpha3y < -feePct && alpha5y < -feePct)) continue;
    // Retard net de frais : on retient la fenêtre la PLUS FAVORABLE au fonds,
    // pour ne jamais surestimer le grief qu'on lui fait.
    const netLagPt = Math.min(-alpha3y - feePct, -alpha5y - feePct);
    out.push({
      isin: l.isin,
      name: l.name,
      alpha3y, alpha5y, feePct, weight,
      vsCategory: l.benchmarkIsCategory !== false,
      benchmarkIndex: l.benchmarkIndex ?? null,
      netLagPt,
    });
  }
  // Tri par impact réel sur le portefeuille : un gros retard sur une petite
  // ligne pèse moins qu'un retard moyen sur une ligne dominante.
  return out.sort((a, b) => b.netLagPt * b.weight - a.netLagPt * a.weight);
}

/** Ligne candidate au diagnostic de sous-performance (R5). */
export interface UnderperfInput {
  isin: string;
  name: string;
  /** Écart annualisé 3 ans en POINTS (−2,4 pour 2,4 pts de retard/an). */
  alpha3y: number | null;
  /** Écart annualisé 5 ans en POINTS. */
  alpha5y: number | null;
  /** Frais courants en %/an (1,8 pour 1,8 %) — MÊME unité que l'alpha. */
  feePct: number | null;
  /** Poids dans le portefeuille (0-100). */
  weight: number;
  /** false = le fonds réplique cet indice ; true/null = repère assigné par règle. */
  benchmarkIsCategory?: boolean | null;
  /** Nom du repère utilisé (« MSCI World »), s'il est connu. */
  benchmarkIndex?: string | null;
}

/** Alerte de concentration (R3). */
export interface ConcentrationAlert {
  scope: "zone" | "secteur";
  label: string;
  weight: number;
  max: number;
}

/**
 * R3 — zone > GEO_CONCENTRATION_MAX % ou secteur > SECTOR_CONCENTRATION_MAX %.
 * `geo`/`sectors` : sorties de weightedExposure (poids en %, 0-100).
 */
export function concentrationAlerts(
  geo: Expo[],
  sectors: Expo[],
  geoMax = GEO_CONCENTRATION_MAX,
  sectorMax = SECTOR_CONCENTRATION_MAX,
): ConcentrationAlert[] {
  const out: ConcentrationAlert[] = [];
  for (const g of geo) {
    if (g.weight > geoMax) out.push({ scope: "zone", label: g.label, weight: g.weight, max: geoMax });
  }
  for (const s of sectors) {
    if (s.weight > sectorMax) out.push({ scope: "secteur", label: s.label, weight: s.weight, max: sectorMax });
  }
  return out.sort((a, b) => b.weight / b.max - a.weight / a.max);
}

/** SRI pondéré du portefeuille (null si aucun SRI connu). */
export function weightedSri(
  lines: { sri: number | null; weight: number }[],
): number | null {
  let acc = 0;
  let wsum = 0;
  for (const l of lines) {
    if (l.sri === null || !Number.isFinite(l.weight) || l.weight <= 0) continue;
    acc += l.sri * l.weight;
    wsum += l.weight;
  }
  return wsum > 0 ? Math.round((acc / wsum) * 10) / 10 : null;
}

/**
 * Part de l'encours couverte par les 20 premières positions (poids
 * décroissant) — la limite technique de l'API de corrélation/backtest
 * (inv_portfolio_analyze, plafonnée à 20 fonds). `consolidated` doit déjà
 * être trié par montant décroissant (cf. `consolidate()` dans lib/releve.ts).
 * `null` si le total est nul ou négatif (rien à couvrir).
 */
export function top20CoveragePct(
  consolidated: { amount: number }[],
  total: number,
): number | null {
  if (total <= 0) return null;
  const top20 = consolidated.slice(0, 20).reduce((s, p) => s + p.amount, 0);
  return (top20 / total) * 100;
}

/** Une classe d'actifs structurellement surpondérée (S1). */
export interface ClassAlert {
  assetClass: AssetClass;
  label: string;
  weight: number;
  limit: number;
}

/**
 * S1 — classes d'actifs au-delà de leur repère structurel (CLASS_WEIGHT_LIMITS),
 * triées par dépassement relatif décroissant. `rows` = répartition par classe
 * (poids en %, 0-100), telle que produite par classBreakdownFromLines.
 */
export function heavyClassAlerts(
  rows: { assetClass: AssetClass; label: string; weight: number }[],
  limits: Partial<Record<AssetClass, number>> = CLASS_WEIGHT_LIMITS,
): ClassAlert[] {
  const out: ClassAlert[] = [];
  for (const r of rows) {
    const limit = limits[r.assetClass];
    if (limit != null && r.weight > limit) {
      out.push({ assetClass: r.assetClass, label: r.label, weight: r.weight, limit });
    }
  }
  return out.sort((a, b) => b.weight / b.limit - a.weight / a.limit);
}

/**
 * S2 — couple rendement/volatilité mal margé : soit une perte assortie de risque,
 * soit une rémunération du risque insuffisante (ratio rendement/vol < seuil). On
 * ne juge qu'au-dessus d'un plancher de volatilité (sinon le risque est trop
 * faible pour conclure). Rendements/vol en % (annualisés).
 */
export function poorRiskReward(
  annualReturnPct: number | null | undefined,
  volatilityPct: number | null | undefined,
): { ret: number; vol: number; ratio: number } | null {
  if (annualReturnPct == null || volatilityPct == null) return null;
  if (!Number.isFinite(annualReturnPct) || !Number.isFinite(volatilityPct)) return null;
  if (volatilityPct < RISK_VOL_FLOOR) return null;
  const ratio = annualReturnPct / volatilityPct;
  if (ratio >= RISK_REWARD_MIN) return null;
  return { ret: annualReturnPct, vol: volatilityPct, ratio };
}

// R2 — doublons de sous-jacents. Seuil ancré sur la règle UCITS 5/10/40 : un OPCVM
// ne peut engager plus de 5 % de son actif sur un même émetteur (10 % par exception,
// dans la limite de 40 % cumulés). Un titre qui dépasse 5 % du portefeuille CONSOLIDÉ
// franchit donc, en transparence, la limite que chaque fonds respecte séparément —
// c'est précisément le risque qu'aucun relevé pris isolément ne montre.
const OVERLAP_WEIGHT_MIN = 5; // % du portefeuille consolidé
const OVERLAP_MIN_FUNDS = 2; // via au moins deux lignes

/** Un sous-jacent détenu via plusieurs fonds (R2), tel que rendu par findOverlaps. */
export interface OverlapInput {
  name: string;
  /** Poids de la position DANS chaque fonds, en % (0-100). */
  funds: { isin: string; weight: number }[];
}

/** Un sous-jacent dont le poids consolidé dépasse le seuil (R2). */
export interface HiddenOverlap {
  name: string;
  /** Poids dans le portefeuille entier, en % — la somme des contributions. */
  weight: number;
  /** Nombre de fonds par lesquels il est détenu. */
  count: number;
}

/**
 * R2 — le poids d'un même titre une fois les fonds mis en transparence.
 *
 * 🛑 `findOverlaps` rend le poids de la position DANS chaque fonds, pas dans le
 * portefeuille : « Apple 8 % » d'un fonds qui pèse lui-même 10 % de l'encours ne
 * fait pas 8 % du portefeuille, il en fait 0,8 %. Additionner les poids bruts
 * surestimerait le cumul d'un facteur dix. On repondère donc chaque contribution
 * par le poids du fonds porteur, et c'est tout l'intérêt du diagnostic.
 *
 * `fundWeights` : poids de chaque fonds dans le portefeuille, en % (0-100).
 */
export function hiddenOverlaps(
  overlaps: OverlapInput[],
  fundWeights: Record<string, number>,
  minWeight: number = OVERLAP_WEIGHT_MIN,
): HiddenOverlap[] {
  const out: HiddenOverlap[] = [];
  for (const o of overlaps) {
    const porteurs = o.funds.filter((f) => (fundWeights[f.isin] ?? 0) > 0);
    if (porteurs.length < OVERLAP_MIN_FUNDS) continue;
    const weight = porteurs.reduce(
      (s, f) => s + (f.weight / 100) * (fundWeights[f.isin] as number), 0,
    );
    if (weight >= minWeight) out.push({ name: o.name, weight, count: porteurs.length });
  }
  return out.sort((a, b) => b.weight - a.weight);
}

// R7 — trou de diversification structurelle. Une classe ne « manque » que si
// l'allocation type du profil lui donne un rôle STRUCTURANT (≥ 15 %) : sous ce
// poids, son absence est un arbitrage, pas un trou. Et elle ne manque vraiment
// que si elle est absente ou résiduelle (< 5 % du portefeuille) — en dessous,
// une poche existe mais ne pèse rien, ce qui est un autre sujet.
const MISSING_CLASS_TARGET_MIN = 15; // % dans l'allocation type
const MISSING_CLASS_ACTUAL_MAX = 5; // % réel en deçà duquel la poche est absente

/** Une poche structurante du profil, absente du portefeuille (R7). */
export interface MissingClass {
  assetClass: AssetClass;
  label: string;
  /** Poids de la classe dans l'allocation type du profil, en %. */
  cible: number;
  /** Poids réel dans le portefeuille, en %. */
  reel: number;
}

/**
 * R7 — les poches que le profil appelle et que le portefeuille n'a pas.
 *
 * 🛑 Comme R6, exige un profil DÉCLARÉ : sans lui, il n'existe pas d'allocation
 * type à laquelle comparer, et inventer une cible reviendrait à reprocher au
 * conseiller de ne pas suivre un modèle qu'il n'a pas choisi.
 *
 * La cible vient de `targetsForProfile`, la même table que le moteur utilise
 * pour CONSTRUIRE — un portefeuille jugé ici sur un barème, et proposé ailleurs
 * sur un autre, dirait deux choses contradictoires du même client.
 */
export function missingClasses(
  classBreakdown: { assetClass: AssetClass; label: string; weight: number }[] | undefined,
  risk: RiskProfile | null | undefined,
): MissingClass[] {
  if (!risk || !classBreakdown) return [];
  const reelPar = new Map<AssetClass, number>();
  for (const c of classBreakdown) {
    reelPar.set(c.assetClass, (reelPar.get(c.assetClass) ?? 0) + c.weight);
  }
  const cibles = targetsForProfile(risk);
  const out: MissingClass[] = [];
  for (const [cls, cible] of Object.entries(cibles) as [AssetClass, number][]) {
    if (cible < MISSING_CLASS_TARGET_MIN) continue;
    const reel = reelPar.get(cls) ?? 0;
    if (reel >= MISSING_CLASS_ACTUAL_MAX) continue;
    out.push({ assetClass: cls, label: CLASS_LABEL[cls] ?? cls, cible, reel });
  }
  return out.sort((a, b) => b.cible - a.cible);
}

/** Écart entre le risque réel du portefeuille et la bande du profil déclaré (R6). */
export interface ProfileMismatch {
  /** SRI moyen pondéré mesuré. */
  sri: number;
  /** Bornes de la bande du profil déclaré. */
  min: number;
  max: number;
  /** Libellé du profil déclaré (« Équilibré »). */
  label: string;
  /** true si le portefeuille est PLUS risqué que la bande. */
  au_dessus: boolean;
  /** Écart au bord de bande le plus proche, en points de SRI. */
  ecart: number;
}

/**
 * R6 — le portefeuille tient-il dans la bande de risque du profil déclaré ?
 *
 * 🛑 Ce diagnostic exige un profil DÉCLARÉ par le conseiller. Le comparer au
 * profil que `profileFromSri` déduit du SRI serait une tautologie : on
 * comparerait le SRI à lui-même, et la règle ne pourrait jamais se déclencher.
 * Sans saisie, elle reste donc muette — c'est voulu.
 *
 * 🛑 Les bornes viennent de `sriBandFor`, la table du MOTEUR, jamais d'un
 * « ± 1 » recopié. Les bandes ont déjà vécu en double dans ce projet (le
 * formulaire promettait « Équilibré 3-5 » quand le moteur produisait 3,50) et
 * c'est le client qui lisait la contradiction.
 *
 * La tolérance de 0,2 point absorbe l'arrondi d'affichage : un portefeuille à
 * 4,05 pour une bande qui s'arrête à 4 n'est pas une inadéquation, c'est un
 * arrondi.
 */
const PROFILE_SRI_TOLERANCE = 0.2;

export function profileMismatch(
  weightedSriValue: number | null | undefined,
  risk: RiskProfile | null | undefined,
): ProfileMismatch | null {
  if (weightedSriValue == null || !Number.isFinite(weightedSriValue) || !risk) return null;
  const { min, max } = sriBandFor(risk);
  const label = RISK_LABEL[risk];
  if (weightedSriValue > max + PROFILE_SRI_TOLERANCE) {
    return { sri: weightedSriValue, min, max, label, au_dessus: true, ecart: weightedSriValue - max };
  }
  if (weightedSriValue < min - PROFILE_SRI_TOLERANCE) {
    return { sri: weightedSriValue, min, max, label, au_dessus: false, ecart: min - weightedSriValue };
  }
  return null;
}

/** Perte passée du portefeuille au-delà de ce que le client a déclaré accepter (R9). */
export interface DrawdownBreach {
  /** Perte maximale historique, en % positif (12,4 pour −12,4 %). */
  drawdown: number;
  /** Plafond déclaré, en %. */
  plafond: number;
}

/**
 * R9 — la pire perte qu'a réellement encaissée ce portefeuille, face à la perte
 * maximale que le client a déclaré accepter.
 *
 * 🛑 Le seuil vient de la DÉCLARATION du client (`perte_max` du questionnaire
 * MIF), jamais d'un barème par profil : il n'en existe pas dans ce projet, et en
 * inventer un ferait juger un portefeuille sur une règle que personne n'a
 * choisie. Sans déclaration — ou avec « illimitée » — la règle est muette.
 *
 * `max_drawdown` arrive NÉGATIF du RPC (une perte), en fraction. On le compare
 * en valeur absolue, en points de pourcentage.
 */
export function drawdownBreach(
  maxDrawdownFrac: number | null | undefined,
  perteMax: PerteMax | null | undefined,
): DrawdownBreach | null {
  if (maxDrawdownFrac == null || !Number.isFinite(maxDrawdownFrac)) return null;
  if (!perteMax || perteMax === "illimitee") return null;
  const plafond = Number(perteMax);
  if (!Number.isFinite(plafond) || plafond <= 0) return null;
  const drawdown = Math.abs(maxDrawdownFrac) * 100;
  if (drawdown <= plafond) return null;
  return { drawdown, plafond };
}

/** Écart de frais du contrat lui-même face au marché (R10). */
export interface ContractFeeGap {
  /** Frais de gestion UC du contrat détenu, en %/an. */
  feePct: number;
  /** Écart au marché, en points (positif seulement). */
  excessPt: number;
  /** Surcoût annuel en euros, si l'encours est connu. */
  annualCostEur: number | null;
  /** true au-delà du second palier (nettement au-dessus du marché). */
  wellAbove: boolean;
}

/**
 * R10 — le contrat est-il cher EN SOI ? C'est le seul diagnostic qui ne porte
 * pas sur les supports : aucun arbitrage interne ne compense une enveloppe trop
 * chargée, la seule réponse est un transfert ou un nouveau contrat.
 *
 * `feePct` est saisi à la main par le conseiller (l'auto-détection du contrat a
 * été retirée : un reporting agrège souvent plusieurs contrats). Sans saisie, la
 * règle est muette — elle ne SUPPOSE jamais un niveau de frais.
 *
 * 🛑 Un 0 saisi n'est pas une gratuité, c'est un champ vide : on l'ignore, comme
 * le fait le tableau réglementaire A522-1 qui écrit « NA » et non « 0,00 % ».
 */
export function contractFeeGap(
  feePct: number | null | undefined,
  totalEur?: number | null,
  medianPct: number = CONTRACT_FEE_MARKET_MEDIAN,
): ContractFeeGap | null {
  if (feePct == null || !Number.isFinite(feePct) || feePct <= 0) return null;
  const excessPt = feePct - medianPct;
  if (excessPt < CONTRACT_FEE_ABOVE_MARKET_PT) return null;
  const encours = totalEur != null && Number.isFinite(totalEur) && totalEur > 0 ? totalEur : null;
  return {
    feePct,
    excessPt,
    annualCostEur: encours != null ? (encours * excessPt) / 100 : null,
    wellAbove: excessPt >= CONTRACT_FEE_WELL_ABOVE_PT,
  };
}

/** Traduit une classe surpondérée en diagnostic ciblé (constat chiffré + conseil). */
function classAlertReco(c: ClassAlert): Recommendation {
  const w = fr(c.weight, 0);
  const base = Math.min(1, 0.35 + (c.weight / c.limit - 1));
  switch (c.assetClass) {
    case "diversifie":
      return {
        kind: "allocation",
        title: "Allocations flexibles prépondérantes",
        detail:
          `Les allocations flexibles pèsent ${w} % du portefeuille : gestion déléguée et peu ` +
          `transparente (le sous-jacent réel n'est pas piloté), frais généralement plus élevés. ` +
          `Contrôler la valeur ajoutée nette de frais et reprendre la main sur une part de l'allocation cœur.`,
        impact: base,
      };
    case "fonds_euros":
      return {
        kind: "allocation",
        title: "Fonds euros surpondéré",
        detail:
          `Le fonds euros représente ${w} % de l'encours : capital garanti, mais rendement réel ` +
          `proche de zéro après inflation. Redéployer une part vers des supports de rendement ` +
          `cohérents avec l'horizon et le profil de risque.`,
        impact: base,
      };
    case "immobilier":
      return {
        kind: "liquidite",
        title: "Immobilier non coté concentré",
        detail:
          `L'immobilier (SCPI/SCI/OPCI) pèse ${w} % : revenu récurrent, mais liquidité lente, ` +
          `frais d'entrée élevés et revalorisations décalées. Calibrer selon l'horizon et ` +
          `diversifier les véhicules.`,
        impact: Math.min(0.7, base),
      };
    case "monetaire":
      return {
        kind: "allocation",
        title: "Poche monétaire élevée",
        detail:
          `${w} % en monétaire : au-delà du besoin de liquidité, cette poche ne rapporte quasi ` +
          `rien et freine la performance long terme. Réinvestir l'excédent selon l'horizon.`,
        impact: Math.min(0.6, base),
      };
    default:
      return {
        kind: "allocation",
        title: `Classe surpondérée : ${c.label}`,
        detail: `${c.label} pèse ${w} % du portefeuille (repère : ${c.limit} %). Vérifier que cette concentration est intentionnelle.`,
        impact: Math.min(0.6, base),
      };
  }
}

/**
 * Assemble la liste finale : chaque règle contribue au plus une recommandation
 * synthétique (les détails restent affichés par les composants dédiés), tri
 * par impact, plafond MAX_RECOMMENDATIONS. Les champs de structure (classes,
 * ligne dominante, perf/vol, frais moyens…) sont optionnels : absents, la règle
 * correspondante est simplement muette.
 */
function buildRecommendationsRaw(input: RecommendationInput): Recommendation[] {
  return collectRecommendations(input);
}

/** Entrée des diagnostics : chaque champ optionnel absent rend sa règle muette. */
export interface RecommendationInput {
  correlation: PortfolioCorrelation[];
  names: Record<string, string>;
  geo: Expo[];
  sectors: Expo[];
  fees: FeeLine[];
  /** Répartition par classe d'actifs (poids en %), pour les diagnostics de structure. */
  classBreakdown?: { assetClass: AssetClass; label: string; weight: number }[];
  /** Ligne au poids le plus élevé (concentration mono-support). */
  topHolding?: { name: string; weight: number } | null;
  /** Nombre de supports distincts du portefeuille consolidé. */
  supportsCount?: number;
  /** Performance annualisée réalisée (%), null si indisponible. */
  annualReturnPct?: number | null;
  /** Volatilité annualisée réalisée (%), null si indisponible. */
  volatilityPct?: number | null;
  /** Frais courants moyens pondérés du portefeuille (%). */
  terMoyenPct?: number | null;
  /** SRI moyen pondéré du portefeuille (R6). */
  weightedSriValue?: number | null;
  /** Profil de risque DÉCLARÉ par le conseiller (R6) — jamais déduit du SRI. */
  clientRisk?: RiskProfile | null;
  /** Perte maximale acceptée, déclarée au questionnaire MIF (R9). */
  perteMax?: PerteMax | null;
  /** Perte maximale historique du portefeuille, en fraction NÉGATIVE (R9). */
  maxDrawdownFrac?: number | null;
  /** Sous-jacents détenus via plusieurs fonds (R2), issus de findOverlaps. */
  overlaps?: OverlapInput[];
  /** Poids de chaque fonds dans le portefeuille, en % (0-100), pour R2. */
  fundWeights?: Record<string, number>;
  /** Frais de gestion annuels du CONTRAT (%/an), saisis par le conseiller (R10). */
  contractFeePct?: number | null;
  /** Encours total analysé (€), pour chiffrer le surcoût du contrat en euros. */
  totalEur?: number | null;
  /** Lignes avec leur écart au benchmark et leurs frais, en points (R5). */
  underperf?: UnderperfInput[];
}

/** Applique chaque règle et rend TOUS les diagnostics déclenchés, non triés. */
function collectRecommendations(input: RecommendationInput): Recommendation[] {
  const out: Recommendation[] = [];
  const nameOf = (isin: string) => input.names[isin] ?? isin;

  const pairs = overCorrelatedPairs(input.correlation);
  if (pairs.length > 0) {
    const p = pairs[0];
    out.push({
      kind: "correlation",
      title: pairs.length > 1 ? `${pairs.length} paires de fonds très corrélées` : "Deux fonds très corrélés",
      detail:
        `« ${nameOf(p.a)} » et « ${nameOf(p.b)} » évoluent quasi à l'identique ` +
        `(corrélation ${fr(p.rho)}). Détenir les deux n'apporte pas de diversification ; ` +
        `en remplacer un par un support décorrélé éligible au même contrat.`,
      impact: Math.min(1, 0.6 + 0.1 * pairs.length),
    });
  } else {
    const avg = averageCorrelation(input.correlation);
    if (avg !== null && avg >= CORRELATION_AVG_THRESHOLD) {
      out.push({
        kind: "correlation",
        title: "Portefeuille globalement très corrélé",
        detail:
          `Corrélation moyenne de ${fr(avg)} entre les supports : les lignes se ressemblent ` +
          `plus qu'elles ne se complètent. Introduire une poche décorrélée (obligations, immobilier…).`,
        impact: 0.5,
      });
    }
  }

  // R2 — un même titre détenu via plusieurs fonds. Placé après la corrélation :
  // c'est la même idée poussée jusqu'au sous-jacent, et la plus démontrable des deux.
  const doublons = hiddenOverlaps(input.overlaps ?? [], input.fundWeights ?? {});
  if (doublons.length > 0) {
    const d = doublons[0];
    const autres = doublons.length - 1;
    out.push({
      kind: "concentration",
      title: doublons.length > 1
        ? `${doublons.length} titres détenus via plusieurs fonds`
        : "Un titre détenu via plusieurs fonds",
      detail:
        `« ${d.name} » pèse ${fr(d.weight, 1)} % du portefeuille consolidé, via ${d.count} fonds ` +
        `différents` +
        (autres > 0 ? ` (et ${autres} autre${autres > 1 ? "s" : ""} titre${autres > 1 ? "s" : ""} dans ce cas)` : "") +
        `. Cette exposition n'apparaît sur aucun relevé pris isolément : chaque fonds ` +
        `respecte ses limites, le cumul non. Vérifier que cette conviction est voulue, ` +
        `sinon remplacer l'un des porteurs par un support qui ne la porte pas.`,
      impact: Math.min(1, 0.45 + d.weight / 40),
    });
  }

  for (const a of concentrationAlerts(input.geo, input.sectors).slice(0, 2)) {
    out.push({
      kind: "concentration",
      title: a.scope === "zone" ? `Concentration géographique : ${a.label}` : `Concentration sectorielle : ${a.label}`,
      detail:
        `${a.label} pèse ${fr(a.weight, 0)} % du portefeuille consolidé (repère : ${a.max} %). ` +
        `Cette exposition n'apparaît dans aucun relevé pris isolément ; rééquilibrer progressivement.`,
      impact: Math.min(1, a.weight / a.max / 2),
    });
  }

  const exp = expensiveLines(input.fees);
  if (exp.length > 0) {
    const l = exp[0];
    out.push({
      kind: "frais",
      title: exp.length > 1 ? `${exp.length} lignes sensiblement plus chères que le reste` : "Une ligne sensiblement plus chère que le reste",
      detail:
        `« ${l.name} » facture ${fr(l.ter as number)} %/an de frais courants, contre ` +
        `${fr(l.median)} % (médiane du portefeuille), soit environ ${fr(l.surcost * 100, 0)} bp de ` +
        `surcoût annuel au niveau du portefeuille. Chercher un équivalent moins chargé dans le même contrat.`,
      impact: Math.min(1, 0.3 + exp.reduce((s, e) => s + e.surcost, 0) * 10),
    });
  }

  // R5 — la gestion est-elle durablement en retard, au-delà de ses frais ?
  // Placé juste après R4 : les deux parlent du rapport qualité/prix d'une ligne,
  // mais R4 dit « elle coûte plus cher que ses voisines » et R5 « elle rend
  // moins que son référentiel même en tenant compte de ce qu'elle coûte ».
  const lag = underperformingLines(input.underperf ?? []);
  if (lag.length > 0) {
    const l = lag[0];
    // On NOMME le repère quand on le connaît. Un « MSCI World » affiché en toutes
    // lettres devant un fonds sectoriel se juge d'un coup d'œil ; un « son indice »
    // vague laisserait croire à une comparaison que la donnée ne fait pas.
    const ref = l.benchmarkIndex
      ? (l.vsCategory ? `son repère de catégorie (${l.benchmarkIndex})` : `son indice (${l.benchmarkIndex})`)
      : (l.vsCategory ? "son repère de catégorie" : "son indice");
    const autres = lag.length - 1;
    out.push({
      kind: "risque",
      title: lag.length > 1
        ? `${lag.length} fonds en retard durable sur leur repère`
        : "Un fonds en retard durable sur son repère",
      detail:
        `« ${l.name} » rend ${fr(-l.alpha3y)} points de moins par an que ${ref} sur 3 ans ` +
        `(${fr(-l.alpha5y)} sur 5 ans), pour ${fr(l.feePct)} % de frais courants : ` +
        `le retard dépasse son coût de ${fr(l.netLagPt)} point${l.netLagPt >= 2 ? "s" : ""} par an, ` +
        `sur les deux périodes` +
        (autres > 0 ? `, comme ${autres} autre${autres > 1 ? "s lignes" : " ligne"} du portefeuille` : "") +
        `. ` +
        (l.vsCategory
          // Le repère est un proxy assigné par règle : sur un fonds thématique ou
          // sectoriel, l'écart peut venir du thème et non du gérant. On rend la
          // question au conseiller au lieu de trancher à sa place.
          ? `Le repère est assigné par classe d'actifs et zone, non choisi par le fonds : ` +
            `vérifier si l'écart tient au mandat du support (pari thématique ou sectoriel assumé) ` +
            `ou à sa gestion, avant d'envisager un équivalent éligible au même contrat.`
          : `Le fonds réplique cet indice : un tel écart relève de la réplication elle-même. ` +
            `Comparer aux autres supports indiciels éligibles au contrat.`),
      impact: Math.min(1, 0.35 + (l.netLagPt * l.weight) / 200),
    });
  }

  // S1 — structure d'allocation : classes structurellement lourdes (au plus 2).
  for (const c of heavyClassAlerts(input.classBreakdown ?? []).slice(0, 2)) {
    out.push(classAlertReco(c));
  }

  // R3 bis — ligne unique dominante (concentration mono-support).
  if (input.topHolding && input.topHolding.weight > TOP_HOLDING_MAX) {
    const t = input.topHolding;
    out.push({
      kind: "concentration",
      title: "Ligne dominante",
      detail:
        `« ${t.name} » concentre ${fr(t.weight, 0)} % de l'encours. Un aléa spécifique à ce seul ` +
        `support pèse fortement sur l'ensemble ; plafonner autour de 15 à 20 % par ligne.`,
      impact: Math.min(1, 0.4 + (t.weight - TOP_HOLDING_MAX) / 100),
    });
  }

  // S2 — couple rendement / risque (perf réalisée face à la volatilité).
  const rr = poorRiskReward(input.annualReturnPct, input.volatilityPct);
  if (rr) {
    out.push({
      kind: "risque",
      title: "Rendement / risque déséquilibré",
      detail:
        rr.ret < 0
          ? `Sur la période analysée, ${fr(rr.ret, 1)} %/an pour ${fr(rr.vol, 1)} % de volatilité : ` +
            `le risque pris n'a pas été rémunéré. Revoir les supports moteurs et la cohérence risque/horizon.`
          : `${fr(rr.ret, 1)} %/an de performance pour ${fr(rr.vol, 1)} % de volatilité ` +
            `(ratio ${fr(rr.ratio, 2)}) : le risque pris est faiblement rémunéré. Chercher des supports ` +
            `mieux margés en risque à volatilité comparable.`,
      impact: rr.ret < 0 ? 0.85 : 0.55,
    });
  }

  // R4 bis — frais courants moyens élevés au niveau du portefeuille (distinct de
  // la ligne isolée trop chère : ici c'est l'ensemble qui est chargé).
  if (input.terMoyenPct != null && input.terMoyenPct > TER_PORTFOLIO_HIGH) {
    out.push({
      kind: "frais",
      title: "Frais courants élevés",
      detail:
        `Frais courants moyens de ${fr(input.terMoyenPct)} %/an au niveau du portefeuille, au-dessus ` +
        `d'un diversifié standard (~1,2 à 1,5 %). Chaque demi-point ampute directement le rendement ` +
        `net ; arbitrer les lignes les plus chargées vers des équivalents moins coûteux (ETF, clean shares).`,
      impact: Math.min(1, 0.45 + (input.terMoyenPct - TER_PORTFOLIO_HIGH) * 0.3),
    });
  }

  // R7 — les poches structurantes du profil qui manquent au portefeuille.
  const manquantes = missingClasses(input.classBreakdown, input.clientRisk);
  if (manquantes.length > 0) {
    const m = manquantes[0];
    const autres = manquantes.slice(1);
    const listeAutres = autres.map((x) => x.label.toLowerCase()).join(" et ");
    out.push({
      kind: "allocation",
      title: manquantes.length > 1 ? "Poches absentes du portefeuille" : `Poche absente : ${m.label}`,
      detail:
        `${m.label} ne pèse que ${fr(m.reel, 0)} % du portefeuille, quand une allocation ` +
        `type de profil ${RISK_LABEL[input.clientRisk as RiskProfile]} lui donne ${fr(m.cible, 0)} %` +
        (autres.length > 0 ? ` (même constat pour ${listeAutres})` : "") +
        `. Ce n'est pas une ligne de plus à ajouter : c'est une brique du couple ` +
        `rendement/risque qui n'est pas là, et que rien d'autre ne remplace.`,
      impact: Math.min(1, 0.4 + (m.cible - m.reel) / 100),
    });
  }

  // R6 — le portefeuille tient-il dans la bande de risque du profil déclaré ?
  const ecartProfil = profileMismatch(input.weightedSriValue, input.clientRisk);
  if (ecartProfil) {
    const e = ecartProfil;
    out.push({
      kind: "risque",
      title: e.au_dessus ? "Portefeuille plus risqué que le profil" : "Portefeuille plus prudent que le profil",
      detail: e.au_dessus
        ? `Risque moyen pondéré de ${fr(e.sri, 1)} pour un profil ${e.label} ` +
          `(bande SRI ${Math.floor(e.min)} à ${e.max}). Le portefeuille expose le client ` +
          `au-delà de ce qu'il a déclaré accepter : dérisquer partiellement, ou faire ` +
          `constater et signer le nouveau profil. Un écart non tracé se retourne contre ` +
          `le conseil au premier marché baissier.`
        : `Risque moyen pondéré de ${fr(e.sri, 1)} pour un profil ${e.label} ` +
          `(bande SRI ${Math.floor(e.min)} à ${e.max}). Le portefeuille prend moins de risque ` +
          `que le client ne l'accepte : à horizon long, c'est un rendement laissé de côté, ` +
          `pas une sécurité gagnée.`,
      // Le sur-risque prime sur le sous-risque : c'est celui qui engage le conseil.
      impact: Math.min(1, (e.au_dessus ? 0.75 : 0.45) + e.ecart * 0.15),
    });
  }

  // R9 — la perte réellement encaissée face à celle que le client accepte.
  const perte = drawdownBreach(input.maxDrawdownFrac, input.perteMax);
  if (perte) {
    out.push({
      kind: "risque",
      title: "Perte passée au-delà de ce que le client accepte",
      detail:
        `Ce portefeuille a perdu jusqu'à ${fr(perte.drawdown, 1)} % sur la période analysée, ` +
        `quand le client a déclaré accepter ${fr(perte.plafond, 0)} % au maximum. Ce n'est pas ` +
        `une projection : c'est arrivé. Réduire l'exposition, ou reprendre la déclaration de ` +
        `tolérance avec lui, puis la faire signer.`,
      impact: Math.min(1, 0.6 + (perte.drawdown - perte.plafond) / 60),
    });
  }

  // R10 — les frais du CONTRAT, distincts de ceux des supports. Placé après les
  // diagnostics de supports : c'est la conclusion qui les relativise tous.
  const gap = contractFeeGap(input.contractFeePct, input.totalEur);
  if (gap) {
    const cout = gap.annualCostEur != null
      ? `, soit environ ${eur0.format(Math.round(gap.annualCostEur))} par an sur l'encours analysé`
      : "";
    out.push({
      kind: "frais",
      title: gap.wellAbove ? "Contrat nettement plus cher que le marché" : "Contrat plus cher que le marché",
      detail:
        `Le contrat prélève ${fr(gap.feePct)} %/an sur les unités de compte, contre ` +
        `${fr(CONTRACT_FEE_MARKET_MEDIAN)} % pour la médiane du marché${cout}. ` +
        `Ce coût s'ajoute aux frais des supports et frappe l'encours entier : aucun arbitrage ` +
        `entre supports ne le compense. Comparer avec un transfert (PER) ou un nouveau contrat.`,
      impact: Math.min(1, (gap.wellAbove ? 0.7 : 0.5) + gap.excessPt * 0.5),
    });
  }

  // S3 — dispersion : trop de lignes diluent la performance sans vrai gain.
  if ((input.supportsCount ?? 0) > DISPERSION_MAX) {
    out.push({
      kind: "allocation",
      title: "Portefeuille dispersé",
      detail:
        `${input.supportsCount} supports : au-delà d'une vingtaine de lignes, la performance se dilue ` +
        `et le suivi se complique, souvent sans gain réel de diversification (doublons). Consolider ` +
        `vers les meilleures convictions.`,
      impact: 0.3,
    });
  }

  return out;
}

/**
 * Les diagnostics retenus pour l'écran : tout ce qui s'est déclenché, départagé
 * pour les `MAX_RECOMMENDATIONS` places disponibles.
 */
export function buildRecommendations(input: RecommendationInput): Recommendation[] {
  return applyCap(buildRecommendationsRaw(input));
}

/**
 * Départage les diagnostics déclenchés pour les `MAX_RECOMMENDATIONS` places
 * de l'écran.
 *
 * 🛑 Le tri par impact seul ne suffit plus, et c'est une mesure qui l'a montré.
 * Les bases d'impact ont été fixées règle par règle, à mesure que les règles
 * s'ajoutaient, sans jamais être recalibrées entre elles : R4 démarre à 0,30 et
 * R5 à 0,35 quand sept autres règles démarrent entre 0,40 et 0,60. Sur un
 * portefeuille qui déclenche beaucoup de règles, les deux diagnostics de rapport
 * qualité/prix étaient donc évincés les premiers — non parce qu'ils comptent
 * moins, mais parce que leur barème avait été écrit plus tôt.
 *
 * On sert donc d'abord le **meilleur diagnostic de chaque famille** (`kind`),
 * dans l'ordre d'impact, puis on complète avec le reste. Un portefeuille dont
 * tout va mal montre ainsi un problème de chaque nature plutôt que six variantes
 * de la même — ce qui est aussi ce qu'un conseiller attend d'une revue.
 */
export function applyCap(recos: Recommendation[]): Recommendation[] {
  const byImpact = [...recos].sort((a, b) => b.impact - a.impact);
  const premierDeSaFamille: Recommendation[] = [];
  const reste: Recommendation[] = [];
  const vues = new Set<RecoKind>();
  for (const r of byImpact) {
    if (vues.has(r.kind)) reste.push(r);
    else { vues.add(r.kind); premierDeSaFamille.push(r); }
  }
  return [...premierDeSaFamille, ...reste].slice(0, MAX_RECOMMENDATIONS);
}

/**
 * Les diagnostics déclenchés, AVANT la coupe — pour mesurer ce que l'écran
 * laisse de côté. Même entrée que `buildRecommendations`, dont c'est la source.
 */
export function buildAllRecommendations(input: RecommendationInput): Recommendation[] {
  return buildRecommendationsRaw(input);
}
