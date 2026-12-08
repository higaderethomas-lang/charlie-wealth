// Moteur d'allocation — théorie moderne du portefeuille (Markowitz / max-Sharpe).
//
// Objectif (cf. spec) : parmi les fonds disponibles dans un contrat, proposer une
// allocation de 4 à 7 supports offrant le meilleur compromis risque/performance
// (ratio de Sharpe maximal), en respectant une répartition cible par classe
// d'actifs (ex. 60 % actions / 30 % obligations / 10 % crypto) et un plafond de
// risque (SRI).
//
// Paramètres exploités : SRI (risk_score), volatilité, performances historiques,
// corrélation entre actifs (matrice fournie), diversification. C'est le modèle
// classique qui exploite le PLUS de paramètres disponibles — d'où son choix.
//
// La corrélation intervient aux DEUX étages : à la sélection (gloutonne, chaque
// ajout est pénalisé par sa corrélation moyenne avec le panier courant — les
// fonds imposés par le client servant de panier de départ), puis à la
// pondération (covariance du max-Sharpe).
//
// Fonctions PURES et déterministes (mêmes entrées → même sortie) : tout le
// hasard est proscrit, l'optimiseur part d'un point initial fixe et itère.
// Le calcul des corrélations vit dans `./correlation` + le RPC SQL jumeau.

import {
  covarianceMatrix,
  averagePairwiseCorrelation,
  classCorrelation,
  missingPairCount,
} from "./correlation";
import { shrinkCorrelation, drawdownPenalty, aumBonus } from "./estimators";
import { hrpWeights } from "./hrp";
import {
  fundBreadth,
  thematicPenalty,
  isThematicBet,
  redundancyPenalty,
  housePenalty,
  ratingBonus,
  weightCaps,
  CORE_CLASS_MIN_TARGET,
  SATELLITE_WEIGHT_CAP,
  THEMATIC_WEIGHT_CAP,
} from "./portfolioQuality";

/** Classes d'actifs canoniques manipulées par le moteur (buckets d'allocation). */
/** Fenêtre d'historique d'une performance annualisée (transparence CGP). */
export type ReturnWindow = "3y" | "5y" | "1y";

export type AssetClass =
  | "actions"
  | "obligations"
  | "monetaire"
  | "diversifie"
  | "immobilier"
  | "alternatif"
  | "crypto"
  | "fonds_euros";

/** Un fonds candidat, avec les paramètres nécessaires à l'optimisation. */
export interface FundInput {
  isin: string;
  name: string;
  assetClass: AssetClass;
  /** Catégorie fine (ex. « Actions USA », « Obligations Crédit ») — restitution. */
  category?: string | null;
  /** SRI réglementaire 1–7 (risk_score). */
  sri?: number | null;
  /** Rendement annualisé attendu, en FRACTION (0.062 = 6,2 %). */
  expectedReturn: number;
  /** Fenêtre d'historique ayant produit `expectedReturn` (3A/5A/1A) — pure
   *  transparence (le CGP sait sur quelle profondeur repose le chiffre). */
  returnWindow?: ReturnWindow | null;
  /** Volatilité annualisée, en FRACTION (0.10 = 10 %). */
  volatility: number;
  /** Frais courants en fraction (0.015 = 1,5 %) — départage à qualité égale. */
  ter?: number | null;
  /**
   * Rétrocession distributeur en fraction de l'encours/an (0.008 = 0,8 %) —
   * estimée tant que les conventions réelles du cabinet ne sont pas saisies.
   * N'intervient QUE comme départage borné (cf. commissionTieBreak).
   */
  retrocession?: number | null;
  /** Article SFDR 6/8/9 — restitution durabilité. */
  sfdr?: number | null;
  /** Labels officiels durabilité (isr/greenfin/finansol) — proxy d'exclusions. */
  labels?: string[] | null;
  /**
   * Exclusions sectorielles documentées (EET/SFDR) : {clé: bool}. Clé présente =
   * politique documentée (true = le fonds exclut le secteur), clé absente =
   * inconnu → repli sur le proxy labels (cf. profileToConstraints).
   */
  esgExclusions?: Record<string, boolean> | null;
  managementStyle?: string | null;
  gestionnaire?: string | null;
  /** Type de produit (opcvm, etf, structuré, fcpi…) — sert l'éligibilité. */
  productType?: string | null;
  region?: string | null;
  /** Secteur normalisé (fonds sectoriels : « Énergie », « Santé »…) — sert aux
   *  exclusions éthiques du client (fossiles, armes…). */
  sector?: string | null;
  /** Politique d'exclusion DÉCLARÉE du fonds (annexe SFDR), tags normalisés
   *  « excl-fossiles », « excl-tabac », « excl-armes », « excl-jeux »,
   *  « excl-alcool ». Vide/absent = politique inconnue (≠ refus). */
  exclusionPolicies?: string[] | null;
  /** Notation Morningstar 1–5 étoiles (null si non noté, ex. SCPI). */
  rating?: number | null;
  /** Ancienneté du fonds, en années (depuis la création de la part). */
  trackRecordYears?: number | null;
  /** Encours sous gestion, en euros. */
  aum?: number | null;
  /** Perte maximale observée sur 3 ans, en FRACTION NÉGATIVE (-0.22 = -22 %).
   *  Double usage : tolérance déclarée du client (contrainte, portfolioQuality)
   *  et pénalité de queue de distribution du score de sélection — automatique,
   *  sans réglage client (estimators.drawdownPenalty, magnitude via |dd|). */
  maxDrawdown?: number | null;
  /** Complétude 0–100 — pénalise les fonds mal renseignés à la sélection. */
  dataCompleteness?: number | null;
  /**
   * Proxy « exposition/couverture euro » : true si la part est cotée en euro OU
   * explicitement couverte en euro (cf. allocationInput, dérivé de currency +
   * hedged). Sert UNIQUEMENT au tilt doux `preferHedged` de la sélection —
   * jamais à écarter un fonds. `undefined`/null = signal inconnu (neutre).
   */
  euroHedged?: boolean | null;
}

export interface OptimizerConstraints {
  /** Nombre minimum de supports (défaut 4). */
  minAssets: number;
  /** Nombre maximum de supports (défaut 7). */
  maxAssets: number;
  /**
   * Répartition cible par classe d'actifs, en POURCENTAGES (ex.
   * { actions: 60, obligations: 30, crypto: 10 }). Normalisée à 100 en interne.
   * Absente/vide → allocation libre (un seul bucket = 100 %).
   */
  classTargets?: Partial<Record<AssetClass, number>>;
  /**
   * Bandes DURES min/max par classe, en POURCENTAGES, posées par le conseiller
   * PAR-DESSUS `classTargets` : le poids agrégé de chaque classe doit rester dans
   * [min, max]. Un seul des deux bornes peut être fourni (min seul = plancher,
   * max seul = plafond). Elles écrasent/complètent la tolérance implicite autour
   * de `classTargets` en repliant la cible effective de la classe dans sa bande
   * AVANT projection des poids — donc respectées à l'identique par les DEUX
   * moteurs (sharpe et hrp), qui projettent tous deux sur ces cibles de groupe.
   * Une classe sans cible mais dotée d'un plancher > 0 est introduite dans la
   * répartition. Absentes → aucune contrainte de bande.
   */
  classBands?: Partial<Record<AssetClass, { min?: number; max?: number }>>;
  /**
   * Préférence de couverture de devise (privilégier les parts couvertes en euro).
   * TILT DOUX de sélection, jamais un filtre dur : à qualité comparable, un fonds
   * « euro-couvert » passe devant un fonds équivalent en devise étrangère non
   * couverte. Le proxy « euro-couvert » est documenté sur `FundInput.euroHedged`
   * (devise de cotation = EUR OU part explicitement couverte) — la donnée de
   * couverture stricte étant trop clairsemée en base pour un filtre fiable.
   */
  preferHedged?: boolean;
  /** Poids maximum d'un seul fonds, en fraction (défaut 0.35). */
  maxWeightPerFund: number;
  /** SRI moyen pondéré à ne pas dépasser (optionnel). */
  maxWeightedSri?: number | null;
  /**
   * SRI moyen pondéré PLANCHER (optionnel) — tient la promesse basse de la
   * bande affichée par profil (« Offensif : SRI 4–6 » doit produire ≥ 4,5, pas
   * 4,2). Toujours clampé ≤ maxWeightedSri par l'appelant.
   */
  minWeightedSri?: number | null;
  /** Taux sans risque annualisé, en fraction (défaut 0.02). */
  riskFree: number;
  /** ISIN à inclure obligatoirement (ex. contrainte « Hegoa » du template). */
  mustInclude?: string[];
  /**
   * Poids de la pénalité de corrélation dans la sélection gloutonne (défaut
   * 0.5) : le score d'un candidat est réduit de λ × (corrélation moyenne avec
   * les fonds déjà retenus). 0 = sélection au score individuel pur.
   */
  correlationPenalty: number;
  /**
   * Méthode de pondération : « sharpe » (max-Sharpe, défaut) ou « hrp »
   * (hierarchical risk parity — budgets de risque hiérarchiques, sans
   * rendements attendus, robuste aux matrices bruitées). Dans les deux cas les
   * contraintes (cibles de classes, plafond par fonds, SRI) sont respectées.
   */
  method: AllocationMethod;
  /**
   * Zones géographiques demandées par le client, chacune avec ses régions de
   * la base (cf. GEO_TO_REGIONS). La sélection s'efforce de représenter CHAQUE
   * zone par au moins un fonds actions (bonus glouton puis passe de
   * réparation) — « monde + Asie » doit donner un fonds monde ET un fonds
   * asiatique, pas deux fonds monde. Zone impossible à couvrir → note.
   */
  coverRegions?: { zone: string; regions: string[] }[];
  /**
   * Départage « rémunération cabinet » : tolérance de score en dessous de
   * laquelle deux candidats sont jugés ÉQUIVALENTS pour le client — parmi eux,
   * celui à la meilleure rétrocession est retenu. 0 (défaut) = désactivé.
   * L'adéquation client reste première : un fonds mieux rémunérateur mais
   * moins adapté (écart de score > tolérance) n'est JAMAIS préféré.
   */
  commissionTieBreak: number;
}

/** Tolérance de score standard du départage rétrocession (quasi-équivalence). */
export const COMMISSION_TIE_BREAK_TOL = 0.05;

export type AllocationMethod = "sharpe" | "hrp";

export const DEFAULT_CONSTRAINTS: OptimizerConstraints = {
  minAssets: 4,
  maxAssets: 7,
  maxWeightPerFund: 0.35,
  maxWeightedSri: null,
  minWeightedSri: null,
  riskFree: 0.02,
  mustInclude: [],
  correlationPenalty: 0.5,
  method: "sharpe",
  commissionTieBreak: 0,
};

export interface AllocationLine {
  isin: string;
  name: string;
  assetClass: AssetClass;
  category?: string | null;
  /** Poids en POURCENTAGE (0–100), arrondi à 0,1 %. */
  weight: number;
  sri?: number | null;
  sfdr?: number | null;
  ter?: number | null;
  /**
   * Type de produit (scpi, opcvm, etf…), repris du FundInput. Sans lui, la ligne
   * ne sait pas de quelle NATURE sont ses frais : ceux d'une SCPI se prélèvent
   * sur les loyers et son rendement publié en est déjà net, ils ne se moyennent
   * pas avec des TER (cf. weightedTer) et ne s'intitulent pas pareil
   * (cf. ongoingChargeLabel dans lib/format).
   */
  productType?: string | null;
  /** Rétrocession distributeur estimée (fraction/an) — cf. FundInput. */
  retrocession?: number | null;
  /** Notation Morningstar 1–5 étoiles (null si non noté). */
  rating?: number | null;
  region?: string | null;
  expectedReturn: number;
  /** Fenêtre d'historique du rendement (3A/5A/1A) — transparence. */
  returnWindow?: ReturnWindow | null;
  volatility: number;
  /** Perte maximale subie sur trois ans (fraction négative), si connue. */
  maxDrawdown?: number | null;
  /**
   * Le client demande des exclusions sectorielles et AUCUNE source (donnée EET,
   * politique déclarée en annexe SFDR, label garant) ne prouve que ce support
   * les respecte. Il n'est pas prouvé incompatible non plus — sinon il serait
   * écarté — mais le conseiller doit contrôler le DIC avant souscription, et le
   * document remis au client le dit. Posé par le service (markUnverifiedExclusions).
   */
  exclusionsUnverified?: boolean;
  /**
   * Labels officiels de durabilité (isr/greenfin/finansol) — restitution.
   * `filterUniverse` s'en sert déjà pour sélectionner sous la préférence
   * « Labellisé » (cf. profileToConstraints.ts), mais ce champ disparaissait
   * après la sélection : un CGP filtrant sur « Labellisé » recevait les bons
   * fonds sans que le document ne dise jamais pourquoi (seul l'article SFDR,
   * parfois Art. 6, s'affichait). Un label officiel et l'article SFDR sont
   * deux référentiels indépendants — un fonds peut légitimement porter l'un
   * sans l'autre.
   */
  labels?: string[] | null;
}

export interface AllocationResult {
  lines: AllocationLine[];
  /** Méthode de pondération effectivement utilisée. */
  method: AllocationMethod;
  /** Rendement annualisé attendu du portefeuille (fraction). */
  expectedReturn: number;
  /** Volatilité annualisée du portefeuille (fraction). */
  volatility: number;
  /** Ratio de Sharpe (annualisé). */
  sharpe: number;
  /** SRI moyen pondéré (1–7). */
  weightedSri: number | null;
  /**
   * Perte maximale historique des supports sur trois ans, pondérée par les poids
   * (fraction NÉGATIVE). Ce n'est PAS le drawdown du portefeuille — il serait
   * plus faible, la diversification amortissant les baisses qui ne surviennent
   * pas au même moment. C'est donc une lecture PRUDENTE, et c'est le chiffre
   * qu'un conseiller montre : « voilà ce que vos supports ont pu perdre ».
   * null si aucune ligne détenue ne porte l'information.
   */
  weightedMaxDrawdown?: number | null;
  /** Poids réalisés par classe d'actifs (pourcentages). */
  classWeights: Partial<Record<AssetClass, number>>;
  diversification: {
    /** Nombre effectif de lignes = 1 / Σ wᵢ² (Herfindahl inverse). */
    effectiveHoldings: number;
    /** Corrélation moyenne MESURÉE des paires retenues (null si indisponible). */
    averageCorrelation: number | null;
    /**
     * Corrélation moyenne APRÈS shrinkage — celle sur laquelle la covariance,
     * donc la volatilité annoncée, est réellement calculée. Le Pearson mesuré
     * sur 3 ans hebdo est bruité et ressort trop bas (0,047 mesuré sur un portefeuille AXA) :
     * juger la diversification dessus promettrait une décorrélation qui
     * n'existe pas. Null si aucune paire n'a d'historique commun.
     */
    averageCorrelationRobust: number | null;
    /** Nombre de classes d'actifs distinctes. */
    assetClasses: number;
  };
  /** Diagnostics non bloquants (contraintes assouplies, données manquantes…). */
  notes: string[];
  /**
   * DEMANDES DU CLIENT NON SATISFAITES : classe cible sans aucun fonds, zone
   * demandée non représentée, contrainte levée pour pouvoir construire. À la
   * différence des `notes` (diagnostics de confort), ces messages doivent être
   * VUS : l'écran de résultat les affiche en tête. Optionnel pour ne pas casser
   * les résultats reconstruits ailleurs (reweight les propage par spread).
   */
  warnings?: string[];
}

// ─── Sélection des supports ─────────────────────────────────────────────────

/** Score scalaire de sélection (plus haut = meilleur). Départage intra-classe. */
export function selectionScore(f: FundInput, riskFree: number): number {
  // Sharpe implicite (rendement excédentaire / risque) — cœur du score.
  const vol = f.volatility > 1e-6 ? f.volatility : 1e-6;
  const sharpe = (f.expectedReturn - riskFree) / vol;
  // Bonus faibles frais (0 frais → +0.05 ; 3 % → 0) et complétude des données.
  //
  // Amplitude divisée par trois depuis que les frais entrent dans l'ESPÉRANCE
  // du fonds (portfolioQuality.fundReturnPrior) : ils y ont leur sens exact — un
  // point de frais en plus est un point de rendement en moins — et se propagent
  // à la pondération comme à la projection. Les laisser peser 0,15 de plus ici
  // les comptait deux fois et rendait la gestion active inéligible d'office, ce
  // qui n'est pas la correction demandée. Ce bonus redevient ce que sa raison
  // d'être annonce : un départage à qualité égale.
  const ter = f.ter ?? 0.015;
  const feeBonus = Math.max(0, 0.05 * (1 - ter / 0.03));
  const completeness = (f.dataCompleteness ?? 50) / 100;
  // La notation Morningstar est le premier critère que regarde un conseiller et
  // le seul que connaisse le client : l'afficher dans le tableau sans jamais
  // s'en servir serait incohérent. Bonus modeste — elle regarde le passé.
  // Bonus d'encours (log, plafonné) : à qualité proche, le flagship connu prime
  // sur le fonds confidentiel — adéquation CGP (risque de véhicule + crédibilité
  // client), cf. estimators.aumBonus. Un Sharpe nettement supérieur gagne encore.
  // Pénalité de queue de distribution : la perte max historique au-delà de 10 %
  // coûte des points de score (σ symétrique ne la capte pas). Douce : elle fait
  // perdre les départages serrés, pas disqualifier un Sharpe nettement supérieur.
  // Automatique — aucun réglage demandé au client (complète la tolérance
  // DÉCLARÉE de portfolioQuality, qui reste une contrainte optionnelle).
  //
  // `thematicPenalty` est le seul terme qui ne regarde PAS le passé : Sharpe,
  // notation, encours et perte max le regardent tous, et sans contrepoids
  // structurel le remplissage revient au pari sectoriel le mieux placé sur la
  // fenêtre écoulée dès que la passe « cœur d'abord » a servi sa première ligne.
  return (
    sharpe + feeBonus + 0.2 * completeness + ratingBonus(f.rating) +
    aumBonus(f.aum) - drawdownPenalty(f.maxDrawdown) - thematicPenalty(f)
  );
}

/**
 * Répartit `budget` créneaux entre les classes cibles, ≥1 par classe présente,
 * proportionnellement au poids cible (plus grand reste), sans dépasser le nombre
 * de fonds réellement disponibles par classe.
 */
export function allocateSlots(
  targets: Record<string, number>,
  available: Record<string, number>,
  budget: number,
): Record<string, number> {
  const classes = Object.keys(targets).filter(
    (c) => targets[c] > 0 && (available[c] ?? 0) > 0,
  );
  const slots: Record<string, number> = {};
  for (const c of classes) slots[c] = 1; // socle : 1 par classe présente

  let used = classes.length;
  const totalTarget = classes.reduce((s, c) => s + targets[c], 0);

  // Distribution du reste par plus grand reste sur la part cible.
  while (used < budget) {
    let best: string | null = null;
    let bestRemainder = -Infinity;
    for (const c of classes) {
      if (slots[c] >= (available[c] ?? 0)) continue; // classe saturée
      const ideal = (targets[c] / totalTarget) * budget;
      const remainder = ideal - slots[c];
      if (remainder > bestRemainder) {
        bestRemainder = remainder;
        best = c;
      }
    }
    if (best === null) break; // toutes les classes saturées
    slots[best] += 1;
    used += 1;
  }
  return slots;
}

/**
 * Bonus de score quand un candidat représente une zone géographique demandée
 * encore absente du panier — assez fort pour faire passer un bon fonds de la
 * zone devant un très bon fonds redondant, sans écraser le score individuel.
 */
const GEO_COVER_BONUS = 0.5;

/**
 * Bonus de score d'un candidat euro-couvert quand `preferHedged` est actif.
 * DOUX à dessein (≪ GEO_COVER_BONUS) : il départage deux fonds proches sans
 * jamais faire passer un fonds nettement moins adapté devant un meilleur — le
 * proxy de couverture (currency/hedged) est indicatif, pas une contrainte de
 * mandat. Un signal inconnu (euroHedged null/undefined) ne reçoit rien.
 */
const HEDGE_TILT_BONUS = 0.08;

/**
 * Bonus de score d'un candidat assez dynamique quand le panier courant ne peut
 * pas tenir le PLANCHER de SRI demandé (bande du profil : « Offensif : 5-7 »).
 *
 * Même force et même rôle que `GEO_COVER_BONUS` : le plancher est une demande
 * STRUCTURELLE du dossier, au même titre qu'une zone à représenter, et un manque
 * structurel se comble à la sélection — pas en repondérant après coup.
 *
 * Sans lui, le plancher était inatteignable par construction : `selectionScore`
 * est dominé par le Sharpe, or un fonds SRI 6-7 porte plus de volatilité pour sa
 * performance et sort donc toujours derrière un SRI 4. Mesuré sur un univers de
 * 22 fonds dont 10 en SRI ≥ 5, la sélection retenait `[4,4,4,4,4,4,4]` : pas un
 * seul. Aucune repondération ne rattrape un panier qui ne contient rien d'assez
 * dynamique.
 */
const SRI_FLOOR_BONUS = 0.5;

/**
 * Score d'un candidat compte tenu du panier déjà constitué : score individuel
 * diminué de λ × (corrélation moyenne avec les fonds déjà retenus). La
 * corrélation d'une paire sans historique observable vaut le prior de classe
 * (`classCorrelation`) — jamais 0, sinon un trou de données passerait pour de
 * la diversification. Panier vide → score individuel pur.
 */
export function diversifiedScore(
  candidate: FundInput,
  basket: FundInput[],
  riskFree: number,
  penalty: number,
  corrOf: (a: string, b: string) => number | null,
): number {
  const base = selectionScore(candidate, riskFree);
  if (basket.length === 0) return base;
  // Redondance d'EXPOSITION (même zone, même secteur, même classe) : lue
  // directement sur les attributs, elle ne dépend d'aucune série. La corrélation
  // ci-dessous retombe sur un prior de classe quand l'historique commun manque,
  // et ce prior ne distingue pas deux fonds actions de deux continents.
  // Concentration de maison : quatre lignes sur sept chez le même gérant, cela
  // se voit à la première diapositive, et aucune matrice de corrélation ne le
  // capte.
  const redundancy = redundancyPenalty(candidate, basket) + housePenalty(candidate, basket);
  if (penalty <= 0) return base - redundancy;
  let sum = 0;
  for (const held of basket) {
    const rho = corrOf(candidate.isin, held.isin);
    sum += rho ?? classCorrelation(candidate.assetClass, held.assetClass);
  }
  return base - penalty * (sum / basket.length) - redundancy;
}

/**
 * Sélectionne les fonds de façon GLOUTONNE : les `mustInclude` (fonds imposés
 * par le client) forment le panier de départ, puis chaque ajout est le candidat
 * au meilleur `diversifiedScore` — score individuel pénalisé par sa corrélation
 * moyenne avec le panier courant. Les créneaux par classe cible sont respectés
 * (quotas `allocateSlots`), et la sélection complète jusqu'à `minAssets` si les
 * cibles n'y suffisent pas. Renvoie au plus `maxAssets` fonds. Déterministe
 * (départage par ISIN).
 */
export function selectFunds(
  funds: FundInput[],
  constraints: OptimizerConstraints,
  corrOf: (a: string, b: string) => number | null = () => null,
): { selected: FundInput[]; notes: string[]; warnings: string[] } {
  const notes: string[] = [];
  // Demandes non satisfaites (classe sans fonds, zone non représentée…) :
  // canal séparé des notes, affiché en tête des résultats.
  const warnings: string[] = [];
  const { minAssets, maxAssets, riskFree, correlationPenalty } = constraints;
  const byIsin = new Map(funds.map((f) => [f.isin, f]));

  const selected: FundInput[] = [];
  const chosen = new Set<string>();

  // Zones géographiques à représenter (chacune par ≥ 1 fonds actions).
  const coverage = (constraints.coverRegions ?? []).map((z) => ({
    zone: z.zone,
    set: new Set(z.regions),
  }));
  const coversZone = (f: FundInput, z: { set: Set<string> }): boolean =>
    f.assetClass === "actions" && f.region != null && z.set.has(f.region);
  const uncoveredZones = () =>
    coverage.filter((z) => !selected.some((f) => coversZone(f, z)));

  // Plancher de SRI : demande structurelle du dossier, à combler ICI. Les cibles
  // de classe servent au calcul (elles sont aussi celles de la pondération), on
  // les résout donc avant `pickBest`, qui les lit.
  const selTargets = normalizeTargets(constraints.classTargets);
  const sriFloor = constraints.minWeightedSri ?? null;
  /**
   * SRI moyen pondéré le PLUS HAUT que la pondération pourra tirer du panier
   * courant, cibles de classe et plafond par support respectés.
   *
   * On ne prend ni la moyenne (trop pessimiste : la projection peut charger les
   * supports dynamiques) ni le maximum (trop optimiste : le plafond par fonds
   * l'interdit) — on remplit chaque poche par SRI décroissant, plafond par
   * plafond, exactement comme la projection le fera. C'est ce qui répond à la
   * seule question utile : « le plancher est-il encore atteignable ? »
   */
  const sriAtteignable = (panier: FundInput[]): number | null => {
    const parClasse = selTargets
      ? Object.entries(selTargets)
      : [["*", 100] as [string, number]];
    let somme = 0;
    let poids = 0;
    for (const [cls, cible] of parClasse) {
      if (cible <= 0) continue;
      const dedans = panier
        .filter((f) => (selTargets ? f.assetClass === cls : true) && f.sri != null)
        .sort((a, b) => (b.sri ?? 0) - (a.sri ?? 0));
      if (dedans.length === 0) continue;
      // Poids en POINTS de la cible, chacun plafonné comme le fera la projection.
      const plafond = constraints.maxWeightPerFund * 100;
      let reste = cible;
      let sriClasse = 0;
      for (const f of dedans) {
        if (reste <= 0) break;
        const w = Math.min(plafond, reste);
        sriClasse += w * (f.sri ?? 0);
        reste -= w;
      }
      const servi = cible - reste;
      if (servi <= 0) continue;
      somme += sriClasse;
      poids += servi;
    }
    return poids > 0 ? somme / poids : null;
  };
  /** Le panier courant ne peut PAS tenir le plancher : il manque du dynamisme. */
  const manqueDeDynamisme = (): boolean => {
    if (sriFloor == null) return false;
    const atteignable = sriAtteignable(selected);
    return atteignable == null || atteignable < sriFloor;
  };

  // Meilleur candidat (score pénalisé par le panier courant) parmi `pool`.
  // Bonus si le candidat représente une zone demandée encore absente du panier.
  // Départage rétrocession (si activé) : parmi les candidats à ≤ `tieTol` du
  // meilleur score — donc équivalents pour le CLIENT — on retient celui qui
  // rémunère le mieux le cabinet. Jamais au-delà de la tolérance.
  const tieTol = Math.max(0, constraints.commissionTieBreak);
  const preferHedged = constraints.preferHedged === true;
  const pickBest = (pool: FundInput[]): FundInput | null => {
    const open = uncoveredZones();
    // Réévalué à CHAQUE tour, comme la couverture géographique : dès que le
    // panier peut tenir le plancher, le bonus s'éteint et le score reprend la
    // main. On ne pousse pas le portefeuille vers le risque au-delà du besoin.
    const dynamismeManquant = manqueDeDynamisme();
    const cands: { f: FundInput; s: number }[] = [];
    for (const f of pool) {
      if (chosen.has(f.isin)) continue;
      let s = diversifiedScore(f, selected, riskFree, correlationPenalty, corrOf);
      if (open.length > 0 && open.some((z) => coversZone(f, z))) s += GEO_COVER_BONUS;
      if (dynamismeManquant && f.sri != null && sriFloor != null && f.sri >= sriFloor) {
        s += SRI_FLOOR_BONUS;
      }
      // Tilt devise DOUX : privilégier une part euro-couverte à qualité comparable.
      if (preferHedged && f.euroHedged === true) s += HEDGE_TILT_BONUS;
      cands.push({ f, s });
    }
    if (cands.length === 0) return null;
    let maxS = -Infinity;
    for (const c of cands) if (c.s > maxS) maxS = c.s;
    const band = cands.filter((c) => c.s >= maxS - tieTol);
    band.sort((a, b) => {
      if (tieTol > 0) {
        const dr = (b.f.retrocession ?? 0) - (a.f.retrocession ?? 0);
        if (Math.abs(dr) > 1e-12) return dr;
      }
      return b.s - a.s || a.f.isin.localeCompare(b.f.isin);
    });
    return band[0].f;
  };

  // 1) Inclusions obligatoires : le panier de départ.
  for (const isin of constraints.mustInclude ?? []) {
    const f = byIsin.get(isin);
    if (f && !chosen.has(isin) && selected.length < maxAssets) {
      selected.push(f);
      chosen.add(isin);
    } else if (!f) {
      // Canal `warnings` (affiché en bandeau) : un fonds explicitement demandé
      // par le conseiller qui disparaît sans un mot est le genre d'écart que
      // le conseiller doit voir AVANT de remettre le document au client, pas
      // en le redécouvrant après coup.
      warnings.push(`Support imposé introuvable dans l'univers : ${isin}`);
    }
  }

  // Mêmes cibles que celles résolues plus haut pour le plancher de SRI : une
  // seule normalisation, sinon les deux étages peuvent lire des cibles distinctes.
  const targets = selTargets;

  if (targets) {
    // 2) Sélection pilotée par les classes cibles : quotas par classe, puis
    // remplissage glouton — chaque tour ajoute le meilleur candidat toutes
    // classes non saturées confondues.
    const available: Record<string, number> = {};
    const byClass: Record<string, FundInput[]> = {};
    for (const f of funds) {
      available[f.assetClass] = (available[f.assetClass] ?? 0) + 1;
      (byClass[f.assetClass] ??= []).push(f);
    }
    // Créneaux déjà pris par les inclusions obligatoires, par classe.
    const taken: Record<string, number> = {};
    for (const f of selected) taken[f.assetClass] = (taken[f.assetClass] ?? 0) + 1;

    const budget = Math.min(maxAssets, funds.length);
    const slots = allocateSlots(targets, available, budget);

    // 2a) CŒUR D'ABORD. Toute classe qui pèse assez pour structurer le
    // portefeuille reçoit d'abord une brique large (cf. fundBreadth), avant que
    // le glouton ne se serve. Sans cette passe, le meilleur Sharpe de la poche
    // actions est presque toujours un pari — small caps, un pays, un secteur —
    // et on obtient un portefeuille sans cœur : chaque ligne se défend seule,
    // l'ensemble ne se défend pas.
    for (const cls of Object.keys(slots)) {
      if (selected.length >= maxAssets) break;
      if ((targets[cls] ?? 0) < CORE_CLASS_MIN_TARGET) continue;
      if ((taken[cls] ?? 0) >= slots[cls]) continue;
      if (selected.some((f) => f.assetClass === cls && fundBreadth(f) === "coeur")) continue;
      const cores = (byClass[cls] ?? []).filter((f) => fundBreadth(f) === "coeur");
      const core = pickBest(cores);
      if (!core) continue; // aucune brique large dans cette classe : on n'en invente pas
      selected.push(core);
      chosen.add(core.isin);
      taken[cls] = (taken[cls] ?? 0) + 1;
    }

    for (;;) {
      if (selected.length >= maxAssets) break;
      const openPool: FundInput[] = [];
      for (const cls of Object.keys(slots)) {
        if ((taken[cls] ?? 0) < slots[cls]) openPool.push(...(byClass[cls] ?? []));
      }
      const f = pickBest(openPool);
      if (!f) break; // tous les créneaux servis ou saturés
      selected.push(f);
      chosen.add(f.isin);
      taken[f.assetClass] = (taken[f.assetClass] ?? 0) + 1;
    }

    for (const cls of Object.keys(targets)) {
      if (targets[cls] > 0 && !(available[cls] > 0)) {
        warnings.push(
          `Aucun fonds disponible pour la classe « ${cls} » (${Math.round(targets[cls] * 10) / 10}% cible), poids redistribué.`,
        );
      }
    }
  }

  // 3) Complément glouton pour atteindre minAssets, toutes classes confondues.
  while (selected.length < minAssets && selected.length < maxAssets) {
    const f = pickBest(funds);
    if (!f) break;
    selected.push(f);
    chosen.add(f.isin);
  }

  // 4) Réparation de couverture géographique : chaque zone demandée doit être
  // représentée par un fonds actions. Ajout si un créneau reste, sinon échange
  // avec le fonds actions le plus faible (jamais un fonds imposé, jamais le
  // dernier représentant d'une autre zone demandée). Même classe → les quotas
  // de classes restent intacts.
  const mustSet = new Set(constraints.mustInclude ?? []);
  for (const z of coverage) {
    if (selected.some((f) => coversZone(f, z))) continue; // couverte entre-temps
    const candidates = funds
      .filter((f) => !chosen.has(f.isin) && coversZone(f, z))
      .sort(
        (a, b) =>
          diversifiedScore(b, selected, riskFree, correlationPenalty, corrOf) -
            diversifiedScore(a, selected, riskFree, correlationPenalty, corrOf) ||
          a.isin.localeCompare(b.isin),
      );
    const cand = candidates[0];
    if (!cand) {
      warnings.push(
        `Zone « ${z.zone} » demandée : aucun fonds actions disponible pour la représenter dans cet univers.`,
      );
      continue;
    }
    if (selected.length < maxAssets) {
      selected.push(cand);
      chosen.add(cand.isin);
      continue;
    }
    const removable = selected.filter(
      (f) =>
        f.assetClass === "actions" &&
        !mustSet.has(f.isin) &&
        coverage.every(
          (oz) =>
            oz === z ||
            !coversZone(f, oz) ||
            selected.some((g) => g !== f && coversZone(g, oz)),
        ),
    );
    if (removable.length === 0) {
      warnings.push(
        `Zone « ${z.zone} » demandée : impossible à représenter sans casser une autre contrainte.`,
      );
      continue;
    }
    removable.sort(
      (a, b) =>
        selectionScore(a, riskFree) - selectionScore(b, riskFree) ||
        a.isin.localeCompare(b.isin),
    );
    const out = removable[0];
    selected[selected.indexOf(out)] = cand;
    chosen.delete(out.isin);
    chosen.add(cand.isin);
    notes.push(
      `« ${out.name} » remplacé par « ${cand.name} » pour représenter la zone « ${z.zone} » demandée.`,
    );
  }

  if (selected.length < minAssets) {
    warnings.push(
      `Univers trop petit : ${selected.length} fonds retenus (< ${minAssets} demandés).`,
    );
  }
  if (tieTol > 0) {
    // Canal `warnings` : facteur de rémunération dans le choix d'un support
    // (à adéquation client égale) — une information à portée MIF II, pas une
    // simple note de méthode. Elle doit être visible, pas enfouie.
    warnings.push(
      "Départage rémunération cabinet actif : à adéquation client équivalente, le fonds à la meilleure rétrocession (estimée) est retenu. Les critères client restent prioritaires.",
    );
  }
  return { selected, notes, warnings };
}

// ─── Optimisation des poids (max-Sharpe sous contraintes) ────────────────────

/**
 * Fusionne les bandes conseiller dans les cibles par classe (POURCENTAGES),
 * pour piloter la SÉLECTION : une classe absente des cibles mais dotée d'un
 * plancher > 0 est introduite (à son plancher) afin qu'un créneau lui soit
 * réservé ; une cible existante est repliée dans [min, max]. Le résultat n'est
 * PAS renormalisé (la projection des poids s'en charge via
 * `clampGroupTargetsToBands`) : il ne sert qu'à décider QUELLES classes doivent
 * être représentées. Renvoie undefined si ni cibles ni bandes utiles.
 */
export function mergeBandsIntoTargets(
  targets: Partial<Record<AssetClass, number>> | undefined,
  bands: Partial<Record<AssetClass, { min?: number; max?: number }>> | undefined,
): Partial<Record<AssetClass, number>> | undefined {
  if (!bands || Object.keys(bands).length === 0) return targets;
  const out: Partial<Record<AssetClass, number>> = { ...(targets ?? {}) };
  for (const [cls, b] of Object.entries(bands) as [AssetClass, { min?: number; max?: number }][]) {
    const min = b?.min;
    const max = b?.max;
    const cur = out[cls];
    if (cur != null) {
      let v = cur;
      if (min != null) v = Math.max(v, min);
      if (max != null) v = Math.min(v, max);
      out[cls] = v;
    } else if (min != null && min > 0) {
      out[cls] = min; // plancher : la classe doit être représentée
    }
  }
  const entries = Object.entries(out).filter(([, v]) => (v ?? 0) > 0);
  return entries.length > 0 ? out : targets;
}

/** Normalise les cibles en fractions sommant à 1 ; null si absentes/vides. */
export function normalizeTargets(
  raw: Partial<Record<AssetClass, number>> | undefined,
): Record<string, number> | null {
  if (!raw) return null;
  const entries = Object.entries(raw).filter(([, v]) => (v ?? 0) > 0);
  if (entries.length === 0) return null;
  const sum = entries.reduce((s, [, v]) => s + (v as number), 0);
  const out: Record<string, number> = {};
  for (const [k, v] of entries) out[k] = ((v as number) / sum) * 100;
  return out;
}

/**
 * Contrainte de SRI moyen pondéré pour la projection des poids. Les SRI
 * inconnus (`null`) comptent comme neutres pour la contrainte (équivalent à
 * `max` pour le plafond, `min` pour le plancher), ce qui la rend équivalente au
 * SRI moyen renormalisé sur les SRI connus — exactement la métrique restituée
 * (`weightedAverage`). Le plancher `min` sert les profils offensifs : sans lui,
 * l'optimiseur Sharpe atterrit naturellement vers SRI 4 (la plupart des fonds
 * actions classiques sont SRI 4) alors que l'UI promet « SRI 5-7 ».
 */
export interface SriConstraint {
  sri: (number | null)[];
  max: number;
  min?: number | null;
}

/**
 * Projette un vecteur de poids sur l'ensemble réalisable :
 *  - poids ≥ 0 et ≤ cap ;
 *  - somme de chaque groupe de classe = sa cible (fraction) ;
 *  - SRI moyen pondéré ≤ plafond (si `sriConstraint` fourni) — projection sur
 *    le demi-espace Σ (sri_i − max)·w_i ≤ 0, qui déplace du poids des fonds
 *    risqués vers les défensifs.
 * Itère clip+renormalisation+demi-espace (façon Dykstra) puis termine par un
 * clip+renormalisation pour garantir EXACTEMENT les sommes de groupe (le SRI
 * est alors satisfait à la tolérance d'itération près ; l'insatisfiabilité
 * éventuelle est diagnostiquée par l'appelant).
 */
export function projectWeights(
  w: number[],
  groups: number[][],
  groupTargets: number[],
  cap: number | number[],
  sriConstraint?: SriConstraint,
): number[] {
  const out = [...w];
  // Plafond PAR FONDS : un scalaire vaut pour tous, un vecteur permet de brider
  // les satellites plus sévèrement que les briques cœur (cf. weightCaps).
  const capOf = (i: number): number => (typeof cap === "number" ? cap : cap[i]);
  // Direction de la contrainte SRI plafond : a_i = sri_i − max (inconnu → 0, neutre).
  const a = sriConstraint
    ? sriConstraint.sri.map((s) => (s == null ? 0 : s - sriConstraint.max))
    : null;
  const aNorm2 = a ? a.reduce((s, x) => s + x * x, 0) : 0;
  // Direction du plancher : b_i = min − sri_i (Σ b_i·w_i ≤ 0 ⇔ SRI pondéré ≥ min).
  const bMin = sriConstraint?.min ?? null;
  const b =
    sriConstraint && bMin != null
      ? sriConstraint.sri.map((s) => (s == null ? 0 : bMin - s))
      : null;
  const bNorm2 = b ? b.reduce((s, x) => s + x * x, 0) : 0;

  // Projection EXACTE d'un groupe sur { 0 ≤ w ≤ cap, Σ = cible } : bissection
  // sur le décalage θ tel que Σ clamp(w_i − θ, 0, cap) = cible. Contrairement à
  // l'ancien écrêtage + renormalisation multiplicative (qui oscillait sans
  // converger quand la masse se concentrait sur peu de fonds, laissant des
  // poids AU-DESSUS du plafond), l'excédent se déverse ici sur les autres
  // fonds du groupe.
  const projectGroup = (idx: number[], target: number): void => {
    if (idx.length === 0) return;
    const capSum = idx.reduce((s, i) => s + capOf(i), 0);
    const capMax = Math.max(...idx.map((i) => capOf(i)));
    if (capSum <= target + 1e-12) {
      // Plafonds infaisables pour ce groupe (cas neutralisé en amont par le
      // relèvement du cap) : saturation uniforme, meilleur point atteignable.
      for (const i of idx) out[i] = capOf(i);
      return;
    }
    let lo = Math.min(...idx.map((i) => out[i])) - capMax - 1;
    let hi = Math.max(...idx.map((i) => out[i])) + 1;
    for (let k = 0; k < 60; k++) {
      const th = (lo + hi) / 2;
      const s = idx.reduce((acc, i) => acc + Math.min(Math.max(out[i] - th, 0), capOf(i)), 0);
      if (s > target) lo = th;
      else hi = th;
    }
    const th = (lo + hi) / 2;
    for (const i of idx) out[i] = Math.min(Math.max(out[i] - th, 0), capOf(i));
  };
  const projectGroups = (): void => {
    for (let g = 0; g < groups.length; g++) projectGroup(groups[g], groupTargets[g]);
  };

  projectGroups();
  // Alternance demi-espaces SRI (plafond puis plancher) ↔ groupes (façon
  // Dykstra) ; on TERMINE par les groupes pour garantir exactement bornes et
  // sommes (le SRI est alors satisfait à la tolérance d'itération près,
  // diagnostiqué par l'appelant).
  if ((a && aNorm2 > 1e-12) || (b && bNorm2 > 1e-12)) {
    for (let iter = 0; iter < 60; iter++) {
      let moved = false;
      if (a && aNorm2 > 1e-12) {
        const d = a.reduce((s, ai, i) => s + ai * out[i], 0);
        if (d > 1e-12) {
          for (let i = 0; i < out.length; i++) out[i] -= (d * a[i]) / aNorm2;
          projectGroups();
          moved = true;
        }
      }
      if (b && bNorm2 > 1e-12) {
        const d = b.reduce((s, bi, i) => s + bi * out[i], 0);
        if (d > 1e-12) {
          for (let i = 0; i < out.length; i++) out[i] -= (d * b[i]) / bNorm2;
          projectGroups();
          moved = true;
        }
      }
      if (!moved) break;
    }
  }
  return out;
}

/** Rendement, volatilité et Sharpe d'un portefeuille de poids `w` (fractions). */
export function portfolioStats(
  w: number[],
  mu: number[],
  cov: number[][],
  riskFree: number,
): { ret: number; vol: number; sharpe: number } {
  const n = w.length;
  let ret = 0;
  for (let i = 0; i < n; i++) ret += w[i] * mu[i];
  let variance = 0;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) variance += w[i] * cov[i][j] * w[j];
  const vol = Math.sqrt(Math.max(variance, 0));
  const sharpe = vol > 1e-9 ? (ret - riskFree) / vol : 0;
  return { ret, vol, sharpe };
}

/**
 * Maximise le ratio de Sharpe par montée de gradient projetée. Départ = poids
 * cibles répartis uniformément dans chaque classe ; à chaque pas on suit le
 * gradient de Sharpe puis on reprojette sur l'ensemble réalisable. On conserve
 * le meilleur point réalisable rencontré. Déterministe.
 */
export function maximizeSharpe(
  mu: number[],
  cov: number[][],
  groups: number[][],
  groupTargets: number[],
  cap: number | number[],
  riskFree: number,
  sriConstraint?: SriConstraint,
): number[] {
  const n = mu.length;
  // Départ : cible répartie uniformément dans chaque groupe (déjà réalisable).
  let w = new Array(n).fill(0);
  for (let g = 0; g < groups.length; g++) {
    const idx = groups[g];
    const even = groupTargets[g] / idx.length;
    for (const i of idx) w[i] = even;
  }
  w = projectWeights(w, groups, groupTargets, cap, sriConstraint);

  let best = [...w];
  let bestSharpe = portfolioStats(w, mu, cov, riskFree).sharpe;

  let lr = 0.5;
  for (let iter = 0; iter < 400; iter++) {
    const { ret, vol } = portfolioStats(w, mu, cov, riskFree);
    if (vol <= 1e-9) break;
    // ∇Sharpe = μ/σ − (μᵀw − rf)·(Σw)/σ³
    const excess = ret - riskFree;
    const sigma3 = vol * vol * vol;
    const grad = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      let cw = 0;
      for (let j = 0; j < n; j++) cw += cov[i][j] * w[j];
      grad[i] = mu[i] / vol - (excess * cw) / sigma3;
    }
    // Normalise le gradient (stabilité) et fait un pas décroissant.
    const gnorm = Math.sqrt(grad.reduce((s, x) => s + x * x, 0)) || 1;
    const step = (lr / gnorm) * (1 - iter / 400);
    const next = w.map((wi, i) => wi + step * grad[i]);
    w = projectWeights(next, groups, groupTargets, cap, sriConstraint);

    const s = portfolioStats(w, mu, cov, riskFree).sharpe;
    if (s > bestSharpe) {
      bestSharpe = s;
      best = [...w];
    }
    lr *= 0.997;
  }
  return best;
}

// ─── Orchestration ───────────────────────────────────────────────────────────

/**
 * Optimise l'allocation complète : sélection des supports, construction de la
 * covariance depuis la corrélation fournie, maximisation du Sharpe sous
 * contraintes de classes et de plafond, puis statistiques et diversification.
 *
 * @param funds     univers candidat (déjà pré-filtré au contrat en amont)
 * @param corrOf    corrélation entre deux ISIN (ou null si inconnue)
 */
export function optimizeAllocation(
  funds: FundInput[],
  corrOf: (a: string, b: string) => number | null,
  partial: Partial<OptimizerConstraints> = {},
): AllocationResult {
  const constraints: OptimizerConstraints = { ...DEFAULT_CONSTRAINTS, ...partial };

  // Bandes conseiller : elles fusionnent dans les cibles de SÉLECTION (une classe
  // à plancher > 0 doit être représentée, une cible existante est repliée dans sa
  // bande) et servent ensuite à replier les cibles de POIDS (cf. plus bas). Les
  // deux étages partagent donc les mêmes cibles effectives.
  const effClassTargets = mergeBandsIntoTargets(constraints.classTargets, constraints.classBands);
  const selConstraints: OptimizerConstraints = { ...constraints, classTargets: effClassTargets };
  const { selected, notes, warnings } = selectFunds(funds, selConstraints, corrOf);

  if (selected.length === 0) {
    return {
      lines: [],
      method: constraints.method,
      expectedReturn: 0,
      volatility: 0,
      sharpe: 0,
      weightedSri: null,
      classWeights: {},
      diversification: {
        effectiveHoldings: 0,
        averageCorrelation: null,
        averageCorrelationRobust: null,
        assetClasses: 0,
      },
      notes: [...notes, "Aucun fonds sélectionnable."],
      warnings,
    };
  }

  const mu = selected.map((f) => f.expectedReturn);
  const vols = selected.map((f) => f.volatility);

  // Matrice de corrélation du sous-ensemble retenu. Les paires sans historique
  // commun exploitable (null) reçoivent le prior de leur paire de classes
  // d'actifs — jamais 0, qui ferait passer un trou de données pour de la
  // diversification parfaite.
  const corr: (number | null)[][] = selected.map((fi, i) =>
    selected.map((fj, j) => (i === j ? 1 : corrOf(fi.isin, fj.isin))),
  );
  const missing = missingPairCount(corr);
  if (missing > 0) {
    notes.push(
      `${missing} paire(s) de fonds sans historique commun suffisant : corrélation prudente par classe d'actifs appliquée.`,
    );
  }
  // Corrélations SHRINKÉES pour la covariance (à la Ledoit-Wolf, cible = priors
  // de classe, cf. estimators) : ρ observé mélangé au prior de sa paire de
  // classes — amortit le bruit d'estimation (Pearson 3 ans hebdo) et rapproche
  // du comportement de crise (ρ↑). Paire sans historique → prior plein,
  // inchangé. La matrice OBSERVÉE `corr` reste celle du reporting
  // (averageCorrelation) : on restitue le mesuré, on optimise sur le robuste.
  const corrShrunk: number[][] = corr.map((row, i) =>
    row.map((c, j) =>
      i === j
        ? 1
        : shrinkCorrelation(
            c,
            classCorrelation(selected[i].assetClass, selected[j].assetClass),
          ),
    ),
  );
  const cov = covarianceMatrix(vols, corrShrunk, (i, j) =>
    classCorrelation(selected[i].assetClass, selected[j].assetClass),
  );

  // Groupes de contraintes : par classe cible, sinon un seul groupe = 100 %.
  // Les cibles effectives intègrent déjà les bandes (mergeBandsIntoTargets).
  const targets = normalizeTargets(effClassTargets);
  const { groups, groupTargets, classOf, adjNotes } = buildGroups(selected, targets);
  notes.push(...adjNotes);

  // Bandes DURES : on replie les cibles de groupe (fractions) dans [min, max] de
  // chaque classe présente, puis la projection des poids respecte EXACTEMENT ces
  // cibles → le poids agrégé de chaque classe tombe dans sa bande. Les bornes
  // sont exprimées en fractions (l'UI/API les passe en %). Sans classe cible,
  // le groupe unique porte les bornes de… aucune classe : on saute (les bandes
  // exigent des cibles de classe pour être appliquées finement).
  const bands = constraints.classBands;
  if (bands && Object.keys(bands).length > 0 && classOf.length === groups.length) {
    const bounds = classOf.map((cls) => {
      const b = cls ? bands[cls] : undefined;
      return b ? { min: b.min != null ? b.min / 100 : undefined, max: b.max != null ? b.max / 100 : undefined } : null;
    });
    const clamped = clampGroupTargetsToBands(groupTargets, bounds);
    // Contrôle de faisabilité : si le repli n'a pas pu satisfaire toutes les
    // bandes (Σmin > 100 % ou Σmax < 100 % sur les classes présentes), on le dit.
    const feasible = clamped.every((t, i) => {
      const lo = bounds[i]?.min ?? 0;
      const hi = bounds[i]?.max ?? 1;
      return t >= lo - 1e-6 && t <= hi + 1e-6;
    });
    for (let g = 0; g < groupTargets.length; g++) groupTargets[g] = clamped[g];
    if (!feasible) {
      notes.push(
        "Bandes par classe globalement infaisables sur ces classes (planchers ou plafonds incompatibles avec 100 %) : meilleure répartition atteignable retenue.",
      );
    }
  }

  // Plafond effectif : au moins target/taille pour que chaque groupe soit faisable.
  let cap = constraints.maxWeightPerFund;
  for (let g = 0; g < groups.length; g++) {
    const needed = groupTargets[g] / groups[g].length;
    if (needed > cap) cap = needed; // sinon le groupe ne peut pas atteindre sa cible
  }
  if (cap > constraints.maxWeightPerFund + 1e-9) {
    // Canal `warnings` : le plafond par fonds que le conseiller a POSÉ est
    // dépassé dans le résultat — un écart chiffré entre demande et résultat,
    // pas une note de méthode. Doit être visible avant l'envoi au client.
    warnings.push(
      `Plafond par fonds relevé à ${(cap * 100).toFixed(0)}% : une classe a trop peu de supports pour respecter ${(constraints.maxWeightPerFund * 100).toFixed(0)}%.`,
    );
  }

  // Plafonds LIGNE PAR LIGNE : les satellites (small caps, secteur, pays, indice
  // étroit) sont bridés plus bas que les briques cœur. Un groupe dont les
  // satellites ne peuvent plus atteindre la cible voit ses plafonds relevés
  // uniformément — mieux vaut un satellite un peu gros qu'une classe qui n'atteint
  // pas sa cible et déforme toute la répartition.
  const caps = weightCaps(selected, cap);
  let satelliteCapped = false;
  let thematicCapped = false;
  for (let g = 0; g < groups.length; g++) {
    const idx = groups[g];
    const sum = idx.reduce((s, i) => s + caps[i], 0);
    if (sum < groupTargets[g] - 1e-12) {
      for (const i of idx) caps[i] = cap;
    } else if (idx.some((i) => caps[i] < cap - 1e-9)) {
      // Deux plafonds coexistent : la note doit dire lequel a mordu, sinon elle
      // annonce 15 % sur une ligne bridée à 8 % et le conseiller ne retrouve
      // pas son chiffre dans le tableau.
      for (const i of idx) {
        if (caps[i] >= cap - 1e-9) continue;
        if (isThematicBet(selected[i])) thematicCapped = true;
        else satelliteCapped = true;
      }
    }
  }
  if (thematicCapped) {
    notes.push(
      `Paris sectoriels et thématiques plafonnés à ${(THEMATIC_WEIGHT_CAP * 100).toFixed(0)}% : un secteur est une conviction, pas une brique d'allocation.`,
    );
  }
  if (satelliteCapped) {
    notes.push(
      `Lignes satellites (petites capitalisations, zone étroite, indice concentré) plafonnées à ${(SATELLITE_WEIGHT_CAP * 100).toFixed(0)}% : elles complètent le portefeuille, elles ne le portent pas.`,
    );
  }

  // Plafond (et plancher éventuel) de SRI moyen pondéré : contrainte DURE de
  // l'optimisation (projection à chaque pas), pas un simple avertissement après
  // coup. Le plancher est clampé au plafond : jamais de bande vide.
  const sriFloor =
    constraints.minWeightedSri != null && constraints.maxWeightedSri != null
      ? Math.min(constraints.minWeightedSri, constraints.maxWeightedSri)
      : constraints.minWeightedSri ?? null;
  const sriConstraint: SriConstraint | undefined =
    constraints.maxWeightedSri != null || sriFloor != null
      ? {
          sri: selected.map((f) => f.sri ?? null),
          max: constraints.maxWeightedSri ?? 7,
          min: sriFloor,
        }
      : undefined;

  let wFrac: number[];
  if (constraints.method === "hrp") {
    // HRP : poids par budgets de risque hiérarchiques (aucun rendement attendu),
    // puis projection sur les contraintes produit — les cibles de classes fixent
    // les poids INTER-classes, HRP conserve les rapports INTRA-classe. Le
    // clustering utilise les mêmes corrélations shrinkées que la covariance.
    const raw = hrpWeights(cov, corrShrunk);
    wFrac = projectWeights(raw, groups, groupTargets, caps, sriConstraint);
    notes.push(
      "Pondération HRP (hierarchical risk parity) : répartition par budgets de risque hiérarchiques, indépendante des rendements attendus.",
    );
  } else {
    wFrac = maximizeSharpe(
      mu,
      cov,
      groups,
      groupTargets,
      caps,
      constraints.riskFree,
      sriConstraint,
    );
  }
  const stats = portfolioStats(wFrac, mu, cov, constraints.riskFree);

  // SRI moyen pondéré (ignore les SRI manquants en renormalisant leur poids).
  const weightedSri = weightedAverage(
    selected.map((f) => f.sri ?? null),
    wFrac,
  );
  // Encore au-dessus après optimisation sous contrainte : le plafond est
  // insatisfiable avec ce panier (classes cibles trop offensives / plafond par
  // fonds) — on le dit, on ne le masque pas.
  if (
    constraints.maxWeightedSri != null &&
    weightedSri != null &&
    weightedSri > constraints.maxWeightedSri + 0.05
  ) {
    warnings.push(
      `SRI moyen pondéré ${weightedSri.toFixed(1).replace(".", ",")} > plafond ${constraints.maxWeightedSri} malgré la contrainte : insatisfiable avec ces fonds. Durcir les cibles vers les classes défensives.`,
    );
  }
  // ⚠️ PAS DE SYMÉTRIQUE POUR LE PLANCHER (règle produit) : aucun diagnostic
  // « SRI moyen pondéré X < plancher Y … » à l'écran.
  //
  // Ce qu'il dirait est déjà à l'écran, en trois caractères : le bandeau de synthèse pose
  // la jauge SRI avec le SRI pondéré ET le nom du profil (« SRI 3,6/7 · Dynamique »). Le
  // paragraphe rajouterait un pavé d'avertissement en tête de page pour commenter ce que la
  // jauge montre, conseil de remédiation compris. C'est la redondance du principe 4 plus
  // le sous-titre explicatif du principe 2.
  //
  // Le jumeau PLAFOND, lui, reste : un portefeuille plus risqué que la bande du profil est
  // un écart d'adéquation qu'on ne laisse pas partir chez un client sans le dire, et la
  // jauge seule ne dit pas qu'il y avait une contrainte qu'on n'a pas pu tenir.
  //
  // 🛑 CETTE ASYMÉTRIE N'EST PAS UN OUBLI, ET NE SE « CORRIGE » PAS (ni en retirant le
  // plafond, ni en ajoutant le plancher).
  //
  // La raison n'est pas d'affichage, elle est de responsabilité. Les deux diagnostics
  // commentent bien la même jauge, et à ce titre les deux sont redondants. Mais ils ne
  // portent pas le même risque : sous la bande, le portefeuille est plus PRUDENT que le
  // profil, et personne n'est lésé si l'écran se tait. Au-dessus, il est plus risqué que
  // ce que le client a accepté — et il part dans un document signé. La phrase écrite est
  // alors la trace que l'écart a été vu, pas un commentaire de la jauge.

  const classWeights: Partial<Record<AssetClass, number>> = {};
  selected.forEach((f, i) => {
    classWeights[f.assetClass] = (classWeights[f.assetClass] ?? 0) + wFrac[i] * 100;
  });

  const poids = arrondirPoids(wFrac);
  const lines: AllocationLine[] = selected
    .map((f, i) => ({
      isin: f.isin,
      name: f.name,
      assetClass: f.assetClass,
      category: f.category ?? null,
      weight: poids[i],
      sri: f.sri ?? null,
      sfdr: f.sfdr ?? null,
      ter: f.ter ?? null,
      productType: f.productType ?? null,
      retrocession: f.retrocession ?? null,
      rating: f.rating ?? null,
      region: f.region ?? null,
      expectedReturn: f.expectedReturn,
      returnWindow: f.returnWindow ?? null,
      volatility: f.volatility,
      maxDrawdown: f.maxDrawdown ?? null,
      labels: f.labels ?? null,
    }))
    .sort((a, b) => b.weight - a.weight);

  // Un support IMPOSÉ qui ressort à 0 % : il a bien atteint l'optimiseur, mais
  // l'allocation ne lui a laissé aucune place. L'écran masque les lignes à zéro
  // — le conseiller en imposait trois, en voyait deux, et rien ne disait où
  // était passé le troisième. On ne force pas un poids (ce serait fausser
  // l'optimisation) : on le DIT.
  const sansPlace = lines
    .filter((l) => l.weight <= 0 && (constraints.mustInclude ?? []).some((i) => i.toUpperCase() === l.isin.toUpperCase()))
    .map((l) => l.name);
  if (sansPlace.length > 0) {
    notes.push(
      sansPlace.length === 1
        ? `Support imposé sans place dans l'allocation : ${sansPlace[0]}. Les contraintes (nombre de lignes, répartition, plafond de risque) ne lui laissent aucun poids. Assouplissez-les ou retirez-le.`
        : `Supports imposés sans place dans l'allocation : ${sansPlace.join(", ")}. Les contraintes ne leur laissent aucun poids. Assouplissez-les ou retirez-les.`,
    );
  }

  const effectiveHoldings = 1 / Math.max(wFrac.reduce((s, x) => s + x * x, 0), 1e-12);

  return {
    lines,
    method: constraints.method,
    expectedReturn: stats.ret,
    volatility: stats.vol,
    sharpe: stats.sharpe,
    weightedSri,
    weightedMaxDrawdown: weightedAverage(
      selected.map((f) => f.maxDrawdown ?? null),
      wFrac,
    ),
    classWeights,
    diversification: {
      effectiveHoldings,
      averageCorrelation: averagePairwiseCorrelation(corr),
      averageCorrelationRobust: averagePairwiseCorrelation(
        // On ne rend robuste QUE les paires réellement mesurées : une paire sans
        // historique commun valait déjà son prior, la compter ici gonflerait la
        // moyenne d'une information qu'on n'a jamais eue.
        corr.map((row, i) => row.map((c, j) => (c == null ? null : corrShrunk[i][j]))),
      ),
      assetClasses: new Set(selected.map((f) => f.assetClass)).size,
    },
    notes,
    warnings,
  };
}

/**
 * Recalcule un `AllocationResult` avec des poids IMPOSÉS par le conseiller
 * (curseurs de simulation du studio) : mêmes lignes, poids normalisés à 100 %,
 * et toutes les statistiques recalculées (rendement, volatilité, Sharpe, SRI
 * moyen pondéré, poids par classe, nombre effectif de lignes). L'ordre des
 * lignes est conservé (pas de re-tri : les curseurs ne doivent pas sauter).
 * Renvoie le résultat d'origine tel quel si les poids sont inutilisables
 * (longueur différente, total nul).
 *
 * @param weightsPct poids en POURCENTAGES (mêmes unités que les curseurs)
 * @param cov        covariance alignée sur result.lines
 */
export function reweightAllocation(
  result: AllocationResult,
  weightsPct: number[],
  cov: number[][],
  riskFree: number = DEFAULT_CONSTRAINTS.riskFree,
): AllocationResult {
  const n = result.lines.length;
  if (weightsPct.length !== n || cov.length !== n || n === 0) return result;
  const total = weightsPct.reduce((s, x) => s + Math.max(0, x), 0);
  if (total <= 1e-9) return result;

  const wFrac = weightsPct.map((x) => Math.max(0, x) / total);
  const mu = result.lines.map((l) => l.expectedReturn);
  const stats = portfolioStats(wFrac, mu, cov, riskFree);
  const weightedSri = weightedAverage(
    result.lines.map((l) => l.sri ?? null),
    wFrac,
  );
  const classWeights: Partial<Record<AssetClass, number>> = {};
  result.lines.forEach((l, i) => {
    classWeights[l.assetClass] = (classWeights[l.assetClass] ?? 0) + wFrac[i] * 100;
  });
  const poids = arrondirPoids(wFrac);
  const lines = result.lines.map((l, i) => ({
    ...l,
    weight: poids[i],
  }));
  const effectiveHoldings = 1 / Math.max(wFrac.reduce((s, x) => s + x * x, 0), 1e-12);

  return {
    ...result,
    lines,
    expectedReturn: stats.ret,
    volatility: stats.vol,
    sharpe: stats.sharpe,
    weightedSri,
    weightedMaxDrawdown: weightedAverage(
      result.lines.map((l) => l.maxDrawdown ?? null),
      wFrac,
    ),
    classWeights,
    diversification: { ...result.diversification, effectiveHoldings },
    notes: [
      ...result.notes,
      "Poids ajustés manuellement par le conseiller. Statistiques recalculées sur la pondération simulée.",
    ],
  };
}

/**
 * Épingle le poids d'UNE ligne à la valeur saisie et redistribue le reste
 * (100 − valeur) sur les autres lignes, EN GARDANT LEURS PROPORTIONS entre
 * elles. Contrairement aux curseurs (dont la valeur brute n'est que
 * PROPORTIONNELLE — `reweightAllocation` renormalise l'ensemble), une saisie
 * au clavier dans une cellule de tableau doit produire exactement le
 * pourcentage tapé, sinon chaque frappe fait dériver l'affichage sous les
 * doigts du conseiller (un contrôlé qui se réaffiche toujours DIFFÉRENT de ce
 * qui vient d'être tapé empêche de saisir un nombre à deux chiffres).
 *
 * @param weights    poids actuels, en POURCENTAGES, alignés sur les lignes
 * @param index      ligne éditée
 * @param targetPct  valeur saisie (clampée à [0, 100])
 * @returns nouveau tableau de poids, somme ≈ 100 ; identique à `weights` si
 *          `index` est hors bornes
 */
export function pinWeight(weights: number[], index: number, targetPct: number): number[] {
  const n = weights.length;
  if (index < 0 || index >= n) return weights;
  const target = Math.min(100, Math.max(0, targetPct));
  const restTotal = weights.reduce((s, w, i) => (i === index ? s : s + Math.max(0, w)), 0);
  const remaining = 100 - target;
  return weights.map((w, i) => {
    if (i === index) return target;
    if (restTotal <= 1e-9) {
      // Aucune autre ligne ne porte de poids (toutes à 0, ou n = 1) : le
      // reste se répartit à parts égales plutôt que de rester bloqué à 0.
      return n > 1 ? remaining / (n - 1) : 0;
    }
    return (Math.max(0, w) / restTotal) * remaining;
  });
}

/**
 * Construit les groupes de contraintes de classe. Redistribue la cible des
 * classes sans fonds retenu vers les classes présentes (au prorata). Sans
 * cibles, un seul groupe rassemble tous les fonds (somme = 100 %).
 */
export function buildGroups(
  selected: FundInput[],
  targets: Record<string, number> | null,
): { groups: number[][]; groupTargets: number[]; classOf: (AssetClass | null)[]; adjNotes: string[] } {
  const adjNotes: string[] = [];
  if (!targets) {
    // Groupe unique = 100 % : pas rattaché à une classe (classOf null).
    return {
      groups: [selected.map((_, i) => i)],
      groupTargets: [1],
      classOf: [null],
      adjNotes,
    };
  }
  const idxByClass: Record<string, number[]> = {};
  selected.forEach((f, i) => (idxByClass[f.assetClass] ??= []).push(i));

  const present = Object.keys(targets).filter((c) => (idxByClass[c]?.length ?? 0) > 0);
  const presentSum = present.reduce((s, c) => s + targets[c], 0);
  if (presentSum <= 0) {
    return { groups: [selected.map((_, i) => i)], groupTargets: [1], classOf: [null], adjNotes };
  }

  const groups: number[][] = [];
  const groupTargets: number[] = [];
  const classOf: (AssetClass | null)[] = [];
  for (const c of present) {
    groups.push(idxByClass[c]);
    // Renormalise sur les seules classes présentes → somme des cibles = 1.
    groupTargets.push(targets[c] / presentSum);
    classOf.push(c as AssetClass);
  }
  return { groups, groupTargets, classOf, adjNotes };
}

/**
 * Replie un vecteur de cibles de groupe (fractions sommant à 1) dans des bandes
 * dures [min, max] par groupe, tout en gardant la somme = 1 (redistribution de
 * l'excédent/du déficit sur les groupes encore libres). Fonction PURE et
 * déterministe. Utilisée par l'optimiseur pour matérialiser les bandes conseiller
 * (`classBands`) sur les cibles effectives AVANT projection des poids — les DEUX
 * moteurs (sharpe et hrp) projetant ensuite EXACTEMENT sur ces cibles, le poids
 * agrégé de chaque classe atterrit dans sa bande.
 *
 * Bornes en FRACTIONS. `min`/`max` absents = 0 / 1. Bandes globalement
 * infaisables (Σmin > 1 ou Σmax < 1) : on renvoie la meilleure projection
 * atteignable (clamp final), signalée en amont par une note.
 */
export function clampGroupTargetsToBands(
  groupTargets: number[],
  bounds: ({ min?: number; max?: number } | null)[],
): number[] {
  const n = groupTargets.length;
  if (n === 0) return [];
  const lo = bounds.map((b) => Math.max(0, b?.min ?? 0));
  const hi = bounds.map((b) => Math.min(1, b?.max ?? 1));
  const out = groupTargets.map((t, i) => Math.min(Math.max(t, lo[i]), hi[i]));
  // Ajuste la somme à 1 en déversant le résidu sur les groupes encore libres
  // dans le sens requis (déficit → vers les groupes sous leur max ; excédent →
  // vers ceux au-dessus de leur min), au prorata de la marge disponible.
  for (let iter = 0; iter < 100; iter++) {
    const sum = out.reduce((s, x) => s + x, 0);
    const gap = 1 - sum;
    if (Math.abs(gap) < 1e-12) break;
    // Marge de manœuvre de chaque groupe dans le sens du besoin.
    const room = out.map((x, i) => (gap > 0 ? hi[i] - x : x - lo[i]));
    const totalRoom = room.reduce((s, r) => s + Math.max(0, r), 0);
    if (totalRoom < 1e-12) break; // plus aucune marge : bandes infaisables
    for (let i = 0; i < n; i++) {
      if (room[i] <= 0) continue;
      out[i] += gap * (room[i] / totalRoom);
      out[i] = Math.min(Math.max(out[i], lo[i]), hi[i]);
    }
  }
  // Bandes infaisables (planchers cumulés > 1 ou plafonds cumulés < 1) : la
  // boucle ne peut plus fermer l'écart. On renormalise à 1 (les bandes sont
  // alors nécessairement violées — l'appelant le signale) pour garantir des
  // cibles de groupe valides en aval (Σ = 100 %).
  const finalSum = out.reduce((s, x) => s + x, 0);
  if (Math.abs(finalSum - 1) > 1e-9 && finalSum > 1e-12) {
    for (let i = 0; i < n; i++) out[i] /= finalSum;
  }
  return out;
}

/** Moyenne pondérée ignorant les valeurs nulles (renormalise leur poids). */
export function weightedAverage(
  values: (number | null)[],
  weights: number[],
): number | null {
  let acc = 0;
  let wsum = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v != null && Number.isFinite(v)) {
      acc += v * weights[i];
      wsum += weights[i];
    }
  }
  return wsum > 0 ? acc / wsum : null;
}

/**
 * Poids en pour cent, au dixième, dont la somme reste celle des fractions
 * (100 pour un portefeuille complet). Arrondir chaque ligne seule faisait
 * sommer six lignes à 100,1 % ; on attribue les dixièmes restants aux plus
 * grands restes (méthode de Hamilton), si bien qu'aucun poids ne bouge de plus
 * d'un dixième.
 */
export function arrondirPoids(fractions: number[]): number[] {
  const dixiemes = fractions.map((f) => Math.max(0, f) * 1000);
  const bas = dixiemes.map((d) => Math.floor(d + 1e-9));
  const cible = Math.round(dixiemes.reduce((a, b) => a + b, 0));
  let reste = cible - bas.reduce((a, b) => a + b, 0);
  const ordre = dixiemes
    .map((d, i) => ({ i, r: d - bas[i] }))
    .sort((a, b) => b.r - a.r);
  for (const { i } of ordre) {
    if (reste <= 0) break;
    bas[i] += 1;
    reste -= 1;
  }
  return bas.map((d) => d / 10);
}
