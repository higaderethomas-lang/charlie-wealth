import { db } from "@/lib/db";
import {
  optimizeAllocation,
  selectionScore,
  COMMISSION_TIE_BREAK_TOL,
  type FundInput,
  type AssetClass,
  type AllocationMethod,
  type OptimizerConstraints,
  type AllocationResult,
} from "./optimizer";
import { toFundInputs, canonicalAssetClass, type FundRow } from "./allocationInput";
import { SPEC_GEO_ZONES, libelleUnivers } from "./portfolioSpec";
import { fondsEurosDesContrats, type TermesEuro } from "./fondsEurosContrat";
import {
  buildPresentation,
  PROFILS_MIF,
  CLASS_LABEL,
  type AllocationPresentation,
} from "./allocationRationale";
import {
  filterUniverse,
  toSectorExclusions,
  satisfiesDeclaredExclusions,
  isTerExempt,
  GEO_TO_REGIONS,
} from "./profileToConstraints";
import {
  filterAllocatable,
  vehicleWeakness,
  withinDrawdownTolerance,
  maxDrawdownAllowed,
  INELIGIBILITY_LABEL,
  vehicleWeaknessLabel,
  MIN_TRACK_RECORD_YEARS,
  type IneligibilityReason,
} from "./portfolioQuality";

// Service serveur du moteur d'allocation : partagé par la route JSON
// (/api/portfolio/optimize) et la route PDF (…/pdf) pour ne pas dupliquer la
// chaîne DB → optimisation → restitution. Ne fait AUCUN rendu : renvoie les
// données ; la sérialisation (JSON/PDF) est le rôle des routes.

const VIEW = "investissement_funds_cgp_ref";
const COLS =
  "isin, name, product_type, asset_class_broad, category_normalized, " +
  "region_normalized, sector, labels, esg_exclusions, management_style, gestionnaire, " +
  "risk_score, sfdr_article, morningstar_rating, ter, ongoing_charges, " +
  "track_record_years, aum_eur, max_drawdown_3y, " +
  "performance_1y, performance_3y, performance_5y, volatility_1y, volatility_3y, " +
  "data_completeness, currency, hedged";

export interface OptimizeParams {
  /**
   * Contrats retenus, clés « Assureur::Contrat ». Plusieurs = l'univers est
   * l'UNION de leurs référencements : un CGP compare une allocation d'une
   * gamme à l'autre, ou construit un modèle logeable sur plusieurs contrats.
   * Vide = pas de contrainte de contrat.
   */
  contracts: string[];
  /**
   * Assureurs retenus. L'univers = l'union de TOUS leurs contrats. Ignoré dès
   * qu'un contrat précis est fourni (le contrat est plus restrictif).
   */
  insurers?: string[];
  classTargets?: Partial<Record<AssetClass, number>>;
  /** Bandes DURES min/max % par classe posées par le conseiller (par-dessus le profil). */
  classBands?: Partial<Record<AssetClass, { min?: number; max?: number }>>;
  /** Préférence de couverture de devise (privilégier les parts euro-couvertes) — tilt doux. */
  preferHedged?: boolean;
  minAssets: number;
  maxAssets: number;
  /** Poids maximum d'un support, en FRACTION (0.25 = 25 %). Absent → défaut moteur. */
  maxWeightPerFund?: number | null;
  maxWeightedSri: number | null;
  /** Plancher de SRI moyen pondéré (bande basse du profil) — clampé ≤ plafond. */
  minWeightedSri?: number | null;
  riskFree: number; // fraction
  years: number;
  mustInclude: string[];
  advisorName?: string | null;
  asOfLabel?: string;
  /**
   * Profil MIF choisi par le conseiller (« Équilibré »…). Absent, la présentation
   * en déduit un du SRI réalisé — utile pour un portefeuille sans profil déclaré,
   * mais faux quand il y en a un : les bandes du formulaire (Équilibré = SRI 3–4)
   * et les seuils de `profileFromSri` (Équilibré = 3,5–4,5) ne se recouvrent pas.
   */
  profileLabel?: string | null;
  /** Zones géographiques du profil (vocabulaire UI : monde, europe, amerique_nord…). */
  geographies?: string[];
  /** Préférence ESG (art8 / art9). */
  esg?: string | null;
  /** Frais courants max, en pourcentage. */
  terMax?: number | null;
  /** Styles de gestion admis (« actif », « passif »). Vide = tous. */
  managementStyles?: string[];
  /** Plafond SRI par fonds (adéquation MIF). */
  sriMax?: number | null;
  /**
   * Ancienneté minimale d'un support, en ANNÉES, et encours minimal, en EUROS.
   * Politique du cabinet (« Mon cabinet » → Univers) ; absents, le moteur garde
   * ses planchers de place (trois ans, 50 M€). Comme eux, ce sont des critères
   * de préférence forte : levés en le disant si l'univers restant ne permet
   * plus de diversifier, jamais un motif de refus.
   */
  minTrackRecordYears?: number | null;
  minAumEur?: number | null;
  /**
   * Perte maximale que le client déclare supporter, en POURCENTAGE positif
   * (10 = « pas plus de 10 % »). Confrontée à la perte réellement subie par
   * chaque support sur trois ans — le SRI, échelle de volatilité, ne répond pas
   * à cette question.
   */
  drawdownMax?: number | null;
  /** ISIN écartés à la main par le conseiller. */
  exclude?: string[];
  /** Exclusions éthiques du client (tabac, armes, fossiles, jeux, alcool) —
   *  contrainte de mandat : appliquée à TOUS les replis, jamais assouplie. */
  exclusions?: string[];
  /** Méthode de pondération : max-Sharpe (défaut) ou HRP. */
  method?: AllocationMethod;
  /** Départage rétrocession à adéquation client équivalente (choix conseiller). */
  retroTieBreak?: boolean;
  /**
   * Taux de rétrocession UC de la convention du cabinet pour ce contrat
   * (fraction des frais courants, ex 0.5). Quand il est fourni, il remplace
   * l'estimation de place pour les fonds à rétrocession (les fonds indiciels
   * restent à 0 — ils ne rétrocèdent pas). Les exceptions par fonds restent
   * résolues côté client (affichage).
   */
  ucRetroShare?: number | null;
}

/**
 * Applique le taux de convention UC du cabinet aux fonds de l'univers :
 * retro = taux × frais courants — sauf pour les fonds qui ne rétrocèdent pas
 * (estimation à 0 : indiciels/ETF), qui restent à 0. Sans taux, l'univers est
 * renvoyé tel quel (estimation de place). Fonction pure (testable).
 */
export function applyUcRetroShare(
  funds: FundInput[],
  ucRetroShare: number | null | undefined,
): FundInput[] {
  if (ucRetroShare == null) return funds;
  return funds.map((f) => {
    if (f.retrocession === 0) return f; // indiciel : pas de rétro, convention ou pas
    if (f.ter == null) return f; // frais inconnus : on garde l'estimation
    return { ...f, retrocession: ucRetroShare * f.ter };
  });
}

/**
 * Supports RÉELLEMENT DÉTENUS. L'optimiseur laisse des candidats à 0 % dans
 * `lines` — le reweight s'appuie dessus — mais ils ne font pas partie du
 * portefeuille : tout ce qui est MONTRÉ au client se lit sur ce tableau-ci,
 * jamais sur `lines` brut, sous peine d'annoncer « 6 supports » et d'en lister 7.
 */
export function heldOnly<T extends { weight: number }>(lines: T[]): T[] {
  return lines.filter((l) => l.weight > 0);
}

/**
 * Matrice de corrélation carrée des lignes fournies, dans leur ordre.
 *
 * Extraite et testée à part parce que c'est le point qui avait fait reculer
 * deux fois sur l'exclusion des poids nuls : trois choses devaient rester
 * alignées (les ISIN, les noms, la matrice). Elles le sont désormais par
 * construction — toutes dérivées du même tableau — mais l'invariant mérite
 * d'être tenu par un test plutôt que par la relecture.
 */
export function buildCorrelationMatrix(
  lines: { isin: string }[],
  corrOf: (a: string, b: string) => number | null,
): (number | null)[][] {
  const isins = lines.map((l) => l.isin);
  return isins.map((a) => isins.map((b) => corrOf(a, b)));
}

export interface OptimizeOutput {
  allocation: AllocationResult;
  presentation: AllocationPresentation;
  /**
   * Matrice de corrélation des supports RÉELLEMENT DÉTENUS (poids > 0), pas de
   * tous les candidats : un support laissé à 0 % ne fait pas partie du
   * portefeuille et n'a aucune corrélation à montrer au client. `names` et
   * `matrix` sont dérivés du même tableau filtré, donc alignés par construction.
   */
  correlations: {
    names: string[];
    matrix: (number | null)[][];
  };
  meta: {
    /** Périmètre retenu : contrats, à défaut assureurs, à défaut vide (libre). */
    contracts: string[];
    insurers: string[];
    universe: number;
    optimizable: number;
    shortlisted: number;
    correlationWindow: unknown;
    droppedFromUniverse: number;
    droppedByPreferences: number;
  };
}

export interface OptimizeError {
  error: string;
  detail?: string;
  status: number;
}

/**
 * true si l'univers `funds` peut servir CHAQUE classe cible demandée (au moins
 * un fonds par classe à poids > 0). Garde du mode strict des exclusions : sans
 * elle, un univers strict réduit à une seule classe (ex. immobilier, exempté de
 * déclaration) passerait le seuil minAssets et produirait un portefeuille
 * dégénéré à 100 % sur cette classe. Fonction pure (testable).
 */
export function coversClassTargets(
  funds: Pick<FundInput, "assetClass">[],
  targets: Partial<Record<AssetClass, number>> | undefined,
): boolean {
  if (!targets) return true;
  return Object.entries(targets).every(
    ([cls, w]) => (w ?? 0) <= 0 || funds.some((f) => f.assetClass === cls),
  );
}

/**
 * Pré-sélection : borne le nombre de candidats envoyés au calcul de corrélation
 * (coût O(n²)). Garde les meilleurs par score, en représentant chaque classe
 * cible (quota), puis complète jusqu'à `cap`.
 */
export function shortlist(
  funds: FundInput[],
  targets: Partial<Record<AssetClass, number>> | undefined,
  riskFree: number,
  cap = 40,
  /**
   * Supports IMPOSÉS par le conseiller. Ils entrent dans la présélection quoi
   * qu'il arrive, avant tout classement.
   *
   * Sans eux, la coupe à 40 candidats les écartait AVANT que l'optimiseur ne
   * les voie : le conseiller cochait trois fonds au screener, les retrouvait
   * dans « Supports imposés », lançait la construction — et ils n'étaient pas
   * dans le portefeuille. Aucun message ne le disait. L'optimiseur connaissait
   * pourtant `mustInclude` ; il ne recevait simplement plus les fonds.
   */
  mustInclude: string[] = [],
  /**
   * Zones géographiques que la sélection devra REPRÉSENTER (coverRegions de
   * l'optimiseur). Leurs meilleurs fonds actions entrent dans la présélection
   * avant la coupe au score, comme les imposés : sans cette réserve, une zone
   * demandée (émergents…) arrivait à l'optimiseur sans AUCUN candidat — 15
   * fonds passaient tous les filtres et la coupe à 40 les éliminait tous, la
   * couverture géographique était structurellement impossible.
   */
  coverRegions: { zone: string; regions: string[] }[] = [],
): FundInput[] {
  const ranked = [...funds].sort(
    (a, b) => selectionScore(b, riskFree) - selectionScore(a, riskFree) || a.isin.localeCompare(b.isin),
  );
  if (ranked.length <= cap) return ranked;

  const picked = new Map<string, FundInput>();
  // Les imposés d'abord : ils occupent leur place avant tout arbitrage de score.
  const must = new Set(mustInclude.map((i) => i.toUpperCase()));
  for (const f of ranked) {
    if (must.has(f.isin.toUpperCase())) picked.set(f.isin, f);
  }
  // Puis les zones demandées : leurs candidats sont plus rares que ceux des
  // classes, ils se réservent avant le quota par classe.
  for (const z of coverRegions) {
    const set = new Set(z.regions);
    let n = 0;
    for (const f of ranked) {
      if (n >= 3) break;
      if (f.assetClass === "actions" && f.region != null && set.has(f.region) && !picked.has(f.isin)) {
        picked.set(f.isin, f);
        n += 1;
      }
    }
  }
  // Quotas de classe PROPORTIONNELS aux cibles, même logique que le quota
  // d'univers (universeQuotas) : à 60 % actions / 20 % obligations / 20 %
  // immobilier, la présélection reflète la demande (≈ 24/8/8 sur 40). Le
  // forfait de 8 par classe qui précédait sur-représentait les petites poches
  // et laissait le reliquat au score global — c'est-à-dire au défensif, qui
  // gagne toujours l'arbitrage de score.
  const entries = (Object.entries(targets ?? {}) as [AssetClass, number][]).filter(
    ([, w]) => (w ?? 0) > 0,
  );
  if (entries.length > 0) {
    const wSum = entries.reduce((s, [, w]) => s + w, 0) || 1;
    const budget = Math.max(0, cap - picked.size);
    const minQ = Math.min(4, Math.floor(budget / entries.length));
    const prop = budget - minQ * entries.length;
    for (const [cls, w] of entries) {
      const slots = minQ + Math.floor((prop * w) / wSum);
      let n = 0;
      for (const f of ranked) {
        if (n >= slots) break;
        if (f.assetClass === cls && !picked.has(f.isin)) {
          picked.set(f.isin, f);
          n += 1;
        }
      }
    }
  }
  for (const f of ranked) {
    if (picked.size >= cap) break;
    if (!picked.has(f.isin)) picked.set(f.isin, f);
  }
  return [...picked.values()];
}

/**
 * Seuil de points hebdomadaires en dessous duquel une corrélation par paire est
 * jugée non fiable (le moteur retombe alors sur son prior de classe). Abaissé de
 * 26 (≈6 mois, défaut historique du RPC) à 13 (≈3 mois) : un ETF lancé il y a
 * 4–5 mois a une corrélation OBSERVÉE utile — plus fidèle que le prior de classe
 * — que l'ancien seuil écrasait. Passé explicitement à la RPC (elle l'échoe dans
 * `window.min_points`, réutilisé pour signaler les historiques courts au CGP).
 */
export const CORRELATION_MIN_POINTS = 13;

interface CorrPair {
  a: string;
  b: string;
  /** Nombre de rendements hebdo communs ayant servi au calcul. */
  n?: number;
  /** Coefficient, ou null si la paire est sous le seuil de points du RPC. */
  c: number | null;
}

/**
 * ISIN dont l'historique de VL est trop court pour des corrélations fiables
 * (moins de `minPoints` rendements hebdo sur la fenêtre). Leurs paires seront
 * `null` côté RPC et remplacées par les priors de classe côté optimiseur — on
 * le signale au conseiller plutôt que de le masquer.
 */
export function lowCoverageIsins(
  coverage: { isin: string; n_points: number }[] | null | undefined,
  minPoints: number,
): Set<string> {
  const out = new Set<string>();
  for (const c of coverage ?? []) {
    if ((c.n_points ?? 0) < minPoints) out.add(c.isin);
  }
  return out;
}

/** Quotas du pool de candidats. Le moteur short-liste ensuite à ~40 : un pool
 *  trié par complétude suffit largement, il sert à ne pas rater un bon fonds. */
/** Quota d'un périmètre SEUL : le chemin le plus fréquent, inchangé depuis
 *  toujours. (PostgREST tronque de toute façon à 1000 lignes par requête.) */
const PER_CONTRACT_MAX = 600;
const PER_INSURER_MAX = 1000;
/**
 * Budget TOTAL de lignes quand plusieurs périmètres sont interrogés en
 * parallèle. Mesuré, pas estimé : les requêtes se partagent le
 * `statement_timeout` de 8 s du rôle authenticator, et deux requêtes de 1 000
 * lignes sur cette vue (25 colonnes, CASE et `inv_annualize_pt` évalués par
 * ligne de sortie) rendent un 500 « canceling statement due to statement
 * timeout ». 2 × 600 passe en ~2 s. C'est donc le budget qui borne, pas la
 * requête prise isolément.
 */
const PARALLEL_ROW_BUDGET = 1200;
/** Plancher : en dessous, un périmètre n'apporte plus assez de candidats pour
 *  peser dans la short-list. Il l'emporte sur le budget au-delà de ~8 périmètres. */
const PER_SCOPE_MIN_CONTRACT = 150;
const PER_SCOPE_MIN_INSURER = 250;
const FREE_UNIVERSE_LIMIT = 800;

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

// ─── Répartition du quota d'univers selon la demande ──────────────────────────
// Le quota d'un périmètre était servi par UNE requête triée par complétude.
// Mesuré sur Cardif Elite (4 333 fonds, quota 600) : le tri par complétude
// relègue les ETF (~42 de complétude) et les classes peu renseignées hors du
// pool — zéro fonds immobilier et zéro ETF émergent n'atteignaient le moteur,
// alors que le contrat en référence des dizaines. Le moteur annonçait ensuite
// « aucun fonds disponible pour la classe immobilier » sur un contrat qui en a.
//
// Le quota se répartit donc comme la DEMANDE : une tranche par classe cible
// (proportionnelle à son poids, avec un plancher), une tranche par zone
// géographique demandée (fonds actions de la zone), et le reliquat en
// complétude pure. Le TOTAL par périmètre ne bouge pas : mêmes lignes, mieux
// choisies — le budget de temps DB (statement_timeout partagé) est inchangé.

/** Tranche maximale réservée à UNE zone géographique demandée (fonds actions). */
export const GEO_SLICE_MAX = 40;
/** Plancher de la tranche d'une classe cible (en dessous, elle ne pèse plus). */
const CLASS_QUOTA_MIN = 40;

/** Prédicats DB d'une classe canonique du moteur (cf. BROAD_MAP/PRODUCT_MAP de
 *  allocationInput) : asset_class_broad, complété par product_type pour les
 *  classes que la base range parfois par produit (SCPI, FCPR…). */
const CLASS_DB_MATCH: Record<AssetClass, { broad: string[]; product: string[] }> = {
  actions: { broad: ["action", "actions"], product: [] },
  obligations: { broad: ["obligation", "obligations"], product: [] },
  monetaire: { broad: ["monetaire", "monétaire"], product: [] },
  diversifie: { broad: ["diversifie", "diversifié"], product: [] },
  immobilier: { broad: ["immobilier"], product: ["scpi", "opci"] },
  alternatif: { broad: ["alternatif"], product: ["private_equity", "fcpr"] },
  crypto: { broad: ["crypto"], product: ["crypto"] },
  fonds_euros: { broad: ["fonds_euros"], product: ["livret", "fonds_euros"] },
};

export interface UniverseQuotas {
  /** Tranche par classe cible (Σ ≤ perScope − tranches géo). */
  classQuotas: Partial<Record<AssetClass, number>>;
  /** Zones demandées reconnues (vocabulaire GEO_TO_REGIONS). */
  geoZones: string[];
  /** Tranche par zone (fonds actions de la zone). */
  geoSlice: number;
  /** Reliquat servi en complétude pure, sans filtre de classe. */
  topUp: number;
}

/**
 * Découpe le quota d'un périmètre selon les classes cibles et les zones
 * demandées. Sans cible de classe, tout part en complétude pure (comportement
 * historique), hormis les tranches géo. Fonction pure (testable) ; garantit
 * geoSlice × zones + Σ classQuotas + topUp ≤ perScope.
 */
export function universeQuotas(
  perScope: number,
  classTargets?: Partial<Record<AssetClass, number>>,
  geographies: string[] = [],
): UniverseQuotas {
  const zones = geographies.filter((g) => g in GEO_TO_REGIONS);
  // Les tranches géo, ensemble, ne mangent jamais plus du quart du quota.
  const geoBudget =
    zones.length > 0 ? Math.min(Math.floor(perScope / 4), zones.length * GEO_SLICE_MAX) : 0;
  const geoSlice = zones.length > 0 ? Math.max(1, Math.floor(geoBudget / zones.length)) : 0;
  const rest = perScope - geoSlice * zones.length;

  const entries = (Object.entries(classTargets ?? {}) as [AssetClass, number][]).filter(
    ([, w]) => (w ?? 0) > 0,
  );
  if (entries.length === 0) {
    return { classQuotas: {}, geoZones: zones, geoSlice, topUp: rest };
  }
  // Plancher pour chaque classe cible, puis le reste au prorata des poids : une
  // classe à 10 % garde une vraie tranche, une classe à 60 % domine le pool.
  const minQ = Math.min(CLASS_QUOTA_MIN, Math.floor(rest / entries.length));
  const wSum = entries.reduce((s, [, w]) => s + w, 0) || 1;
  const proportional = rest - minQ * entries.length;
  const classQuotas: Partial<Record<AssetClass, number>> = {};
  let used = 0;
  for (const [cls, w] of entries) {
    const q = minQ + Math.floor((proportional * w) / wSum);
    classQuotas[cls] = q;
    used += q;
  }
  return { classQuotas, geoZones: zones, geoSlice, topUp: rest - used };
}

/**
 * Univers d'investissement : les share-classes primaires du périmètre retenu,
 * triées par complétude PUIS par encours (le plafond garde ainsi les plus gros
 * parmi les fonds les mieux renseignés — sans le tiebreak encours, les égalités
 * de complétude à 100 laissaient l'ordre physique de la table décider).
 *
 * UNE REQUÊTE PAR PÉRIMÈTRE, lancées ensemble. Un seul `overlaps` sur toute la
 * liste ne marche qu'en apparence : le tri par complétude s'applique à l'UNION
 * et PostgREST coupe à 1000 lignes quoi qu'on demande (db-max-rows — mesuré,
 * `limit(1200)` rend 1000 lignes). Sur deux contrats réels, 2 083 fonds sont
 * référencés et 1 000 seulement remontaient, sans aucune garantie que les 1 083
 * écartés se répartissent équitablement : un contrat dont les fonds sont
 * globalement moins renseignés pouvait n'être représenté par AUCUN candidat,
 * alors que le conseiller l'a explicitement retenu.
 *
 * Le fan-out donne à chaque périmètre son quota. Il ne coûte pas N fois plus
 * cher : les requêtes partent en parallèle (un aller-retour, pas N) et la
 * requête tient en ~36 ms à chaud.
 *
 * Sans périmètre : univers LIBRE, calé sur l'index partiel
 * i_funds_screener_primary (complétude ≥ 50, hors action/crypto/fps en direct)
 * → index scan au lieu d'un seq scan des ~47k fonds (3,9s → ~0,4s). Ce prédicat
 * EST déjà l'univers investissable du CGP, donc aucune perte utile. Son quota
 * se découpe comme celui d'un contrat (cf. universeQuotas) : le budget de
 * lignes ne bouge pas, mais chaque classe demandée est servie.
 */
export async function fetchUniverse(
  contracts: string[],
  insurers: string[],
  /**
   * Supports IMPOSÉS par le conseiller. Récupérés EN PLUS du périmètre, par une
   * requête dédiée sur leurs ISIN.
   *
   * Sans eux, le plafond les écartait avant tout : l'univers libre rend les 800
   * fonds les mieux RENSEIGNÉS sur ~47 000, et un périmètre contractuel ses
   * quelques centaines. Un support choisi à la main n'y est presque jamais.
   * La réinjection en aval cherchait alors un fonds absent de la liste et ne
   * trouvait rien — le conseiller le voyait dans « Supports imposés », et il
   * n'arrivait jamais dans le portefeuille.
   *
   * Une requête de plus, sur au plus dix ISIN, en parallèle du reste.
   */
  mustInclude: string[] = [],
  /**
   * Demande du client (cibles de classes, zones) : pilote la RÉPARTITION du
   * quota par périmètre (cf. universeQuotas). Absente, le quota est servi en
   * complétude pure — comportement historique, biaisé contre les classes peu
   * renseignées et les ETF.
   */
  prefs?: {
    classTargets?: Partial<Record<AssetClass, number>>;
    geographies?: string[];
  },
): Promise<{ rows: unknown[] } | OptimizeError> {
  const baseQuery = () =>
    db
      .from(VIEW)
      .select(COLS)
      .eq("is_primary_share_class", true)
      .order("data_completeness", { ascending: false, nullsFirst: false })
      // Second critère : l'ENCOURS. La complétude plafonne à 100 → les égalités
      // sont massives, et sans tiebreak c'est l'ordre physique de la table qui
      // déciderait qui franchit le plafond (600/contrat…) — un flagship pouvait
      // sortir de la coupe au profit d'un fonds confidentiel. Le plafond garde
      // les plus GROS parmi les mieux renseignés (règle produit).
      .order("aum_eur", { ascending: false, nullsFirst: false });

  const unavailable = (detail: string): OptimizeError => ({
    error: "Univers d'investissement indisponible",
    detail,
    status: 500,
  });

  /**
   * Les supports imposés, quoi qu'il arrive. Aucun filtre de complétude ni de
   * type : le conseiller les a choisis, ce n'est pas au moteur de les juger.
   * Une erreur ici ne fait pas échouer la construction — on perd l'imposition,
   * pas le portefeuille.
   */
  const imposes = async (): Promise<unknown[]> => {
    const isins = [...new Set(mustInclude.map((i) => i.trim().toUpperCase()).filter(Boolean))];
    if (isins.length === 0) return [];
    const { data } = await db
      .from(VIEW)
      .select(COLS)
      .in("isin", isins)
      .eq("is_primary_share_class", true);
    return data ?? [];
  };

  /** Fusionne sans doublon : le périmètre d'abord, les imposés ensuite. */
  const avecImposes = (base: unknown[], sup: unknown[]): unknown[] => {
    const vus = new Set(base.map((r) => String((r as { isin?: string }).isin ?? "")));
    return [...base, ...sup.filter((r) => !vus.has(String((r as { isin?: string }).isin ?? "")))];
  };

  const useContract = contracts.length > 0;
  const useFree = !useContract && insurers.length === 0;

  const scopes = useContract ? contracts : insurers;
  const column = useContract ? "contracts" : "insurers";
  // Un périmètre seul garde son quota historique. Plusieurs se partagent le
  // budget parallèle, chacun avec un plancher pour rester représenté.
  //
  // Conséquence assumée : sur deux contrats, le pool passe de 1 000 fonds
  // distincts à 962. On échange 4 % de largeur contre la garantie que CHAQUE
  // contrat retenu apporte ses 600 mieux renseignés, ce que la requête unique
  // ne garantissait pas du tout.
  const perScopeMax = useContract ? PER_CONTRACT_MAX : PER_INSURER_MAX;
  const perScope = useFree
    ? FREE_UNIVERSE_LIMIT
    : scopes.length === 1
      ? perScopeMax
      : clamp(
          Math.floor(PARALLEL_ROW_BUDGET / scopes.length),
          useContract ? PER_SCOPE_MIN_CONTRACT : PER_SCOPE_MIN_INSURER,
          perScopeMax,
        );

  /**
   * Prédicat de périmètre. `null` = univers LIBRE : l'index partiel
   * i_funds_screener_primary (complétude ≥ 50, hors action/crypto/fps en
   * direct), qui EST l'univers investissable du CGP.
   */
  const scoped = (scope: string | null) =>
    scope === null
      ? baseQuery().gte("data_completeness", 50).not("product_type", "in", "(action,crypto,fps)")
      : baseQuery().overlaps(column, [scope]);

  // Le quota du périmètre se découpe selon la demande (classes cibles, zones) :
  // même nombre total de lignes, réparties là où le portefeuille en a besoin.
  // Plus de requêtes, mais chacune plus petite — le budget de lignes, qui borne
  // le temps DB, ne bouge pas.
  //
  // L'univers LIBRE se découpe pareil, et pour la même raison mesurée : ses 800
  // lignes sont TOUTES à 100 de complétude, si bien que la coupe se fait en
  // réalité à l'ENCOURS. Sans quota, sur 1 281 fonds immobiliers référencés,
  // 9 seulement entraient dans le pool — les plus grosses SCPI, dont les frais
  // courants (4 à 13 %, prélevés sur les loyers) sortent de tout plafond de
  // frais raisonnable. Les fonds immobiliers cotés à 0,14–0,59 % de frais, eux,
  // perdaient l'arbitrage d'encours face à 800 fonds plus gros et n'atteignaient
  // jamais le moteur, qui annonçait « aucun fonds disponible pour la classe
  // immobilier » sur une base qui en compte des centaines d'éligibles.
  const quotas = universeQuotas(perScope, prefs?.classTargets, prefs?.geographies ?? []);
  const scopeQueries = (scope: string | null) => {
    const qs = [];
    for (const [cls, n] of Object.entries(quotas.classQuotas) as [AssetClass, number][]) {
      if (n <= 0) continue;
      const m = CLASS_DB_MATCH[cls];
      const q = scoped(scope);
      qs.push(
        (m.product.length > 0
          ? q.or(
              `asset_class_broad.in.(${m.broad.join(",")}),product_type.in.(${m.product.join(",")})`,
            )
          : q.in("asset_class_broad", m.broad)
        ).limit(n),
      );
    }
    for (const zone of quotas.geoZones) {
      qs.push(
        scoped(scope)
          .in("asset_class_broad", CLASS_DB_MATCH.actions.broad)
          .in("region_normalized", GEO_TO_REGIONS[zone] ?? [])
          .limit(quotas.geoSlice),
      );
    }
    if (quotas.topUp > 0) qs.push(scoped(scope).limit(quotas.topUp));
    return qs;
  };

  const scopeList: (string | null)[] = useFree ? [null] : scopes;
  const [results, sup] = await Promise.all([
    Promise.all(scopeList.flatMap((scope) => scopeQueries(scope))),
    imposes(),
  ]);
  const failed = results.find((r) => r.error);
  // Le message PostgREST nomme les tables et les colonnes : il reste dans les journaux,
  // jamais dans la réponse publique (cf. lib/apiError).
  if (failed?.error) {
    console.error("[db] univers d'allocation a échoué:", failed.error.message);
    return unavailable("La base de fonds ne répond pas pour l'instant. Réessayez dans un instant.");
  }

  // Fusion : un fonds référencé dans plusieurs périmètres retenus ne compte
  // qu'une fois. On retrie par complétude pour que la suite du moteur voie le
  // même ordre qu'avec une requête unique — sans quoi il dépendrait de la
  // position du contrat dans la liste.
  const seen = new Set<string>();
  const rows: unknown[] = [];
  for (const r of results) {
    for (const row of r.data ?? []) {
      const isin = (row as { isin?: string }).isin;
      if (!isin || seen.has(isin)) continue;
      seen.add(isin);
      rows.push(row);
    }
  }
  rows.sort(
    (a, b) =>
      ((b as { data_completeness: number | null }).data_completeness ?? -1) -
      ((a as { data_completeness: number | null }).data_completeness ?? -1),
  );
  // Fonds euros du contrat : les données déposées ne le rattachent pas aux contrats
  // (code interne, pas d'ISIN). Sans lui, la part de fonds euros du profil serait
  // redistribuée. On l'ajoute d'après les conditions du contrat (nom, taux servi).
  if (useContract && !rows.some((r) => (r as { product_type?: string | null }).product_type === "fonds_euros")) {
    rows.push(...(await fondsEurosDuPerimetre(contracts)));
  }
  return { rows: avecImposes(rows, sup) };
}

/** Fonds euros des contrats retenus, d'après leurs conditions. Une erreur ne bloque rien. */
async function fondsEurosDuPerimetre(contracts: string[]): Promise<unknown[]> {
  try {
    const { data } = await db
      .from("investissement_av_contract_terms")
      .select("key, fonds_euros_nom, fonds_euros_taux_pct, fonds_euros_annee, confidence, as_of")
      .in("key", contracts);
    return fondsEurosDesContrats((data ?? []) as TermesEuro[], contracts);
  } catch {
    return [];
  }
}

/**
 * Marque les lignes DÉTENUES dont les exclusions demandées par le client ne
 * sont PROUVÉES par aucune source (donnée EET, politique déclarée en annexe
 * SFDR, label garant — cf. satisfiesDeclaredExclusions). Le fonds n'est pas
 * prouvé incompatible (il serait écarté), mais l'outil n'a pas pu vérifier :
 * le conseiller contrôle le DIC, et le document remis au client le dit.
 * Mutation en place : les mêmes objets alimentent la présentation et le deck.
 * Fonction pure hors mutation (testable).
 */
export function markUnverifiedExclusions(
  lines: AllocationResult["lines"],
  funds: FundInput[],
  exclusions: string[],
): void {
  if (exclusions.length === 0) return;
  const byIsin = new Map(funds.map((f) => [f.isin, f]));
  for (const l of lines) {
    if (l.weight <= 0) continue;
    const f = byIsin.get(l.isin);
    if (f && !satisfiesDeclaredExclusions(f, exclusions)) l.exclusionsUnverified = true;
  }
}

/**
 * Seuils de qualité du véhicule effectivement appliqués : ceux du cabinet quand
 * il en a posé, sinon les planchers de place. Passe par une fonction plutôt que
 * par deux `??` recopiés à quatre endroits — le filtre, ses deux diagnostics de
 * zone et la note de restitution doivent lire les MÊMES seuils, sans quoi le
 * document annonce une raison que le filtre n'a pas appliquée.
 */
function seuilsQualite(p: {
  minTrackRecordYears?: number | null;
  minAumEur?: number | null;
}): { minTrackRecordYears: number | null; minAumEur: number | null } {
  return { minTrackRecordYears: p.minTrackRecordYears ?? null, minAumEur: p.minAumEur ?? null };
}

/** Paramètres nécessaires au diagnostic d'une zone non représentée. */
export interface ZoneGapParams {
  terMax?: number | null;
  esg?: string | null;
  sriMax?: number | null;
  managementStyles?: string[] | null;
  geographies?: string[] | null;
  exclude?: string[] | null;
  exclusions?: string[] | null;
  drawdownMax?: number | null;
  /** Seuils de qualité du véhicule posés par le cabinet (cf. vehicleWeakness). */
  minTrackRecordYears?: number | null;
  minAumEur?: number | null;
}

/** Un nombre tel qu'il s'écrit en français dans un message au conseiller. */
const fr = (n: number | null | undefined): string => String(n ?? "").replace(".", ",");

const ESG_GAP_LABEL: Record<string, string> = {
  art8: "la préférence de durabilité (Art. 8 minimum)",
  art9: "la préférence de durabilité (Art. 9)",
  labelise: "la préférence de durabilité (label officiel exigé)",
};

/**
 * POURQUOI une zone demandée n'est pas représentée. Le moteur constatait
 * l'absence (« aucun fonds actions disponible ») sans dire la cause : le
 * conseiller voyait la zone manquer sans savoir quel curseur la débloquerait.
 * On rejoue ici le tunnel de filtrage sur les SEULS fonds actions de la zone,
 * étape par étape, puis on relâche chaque contrainte une à une pour mesurer
 * combien de fonds elle retient à elle seule. Fonction pure (testable).
 */
/** Libellé affichable d'une zone (« amerique_nord » → « Amérique du Nord »). */
export function zoneLabel(zone: string): string {
  return SPEC_GEO_ZONES.find((z) => z.key === zone)?.label ?? zone;
}

/**
 * Le moteur écrit les zones par leur clé technique ; le conseiller lit le
 * libellé qu'il a coché.
 */
export function zonesEnClair(warning: string): string {
  return warning.replace(/^Zone « ([a-z_]+) »/, (_, k: string) => `Zone « ${zoneLabel(k)} »`);
}

export function explainZoneGap(zone: string, rows: FundRow[], params: ZoneGapParams): string {
  const regions = new Set(GEO_TO_REGIONS[zone] ?? []);
  const zoneRows = rows.filter(
    (r) => canonicalAssetClass(r) === "actions" && r.region_normalized != null && regions.has(r.region_normalized),
  );
  const entete = `Zone « ${zoneLabel(zone)} » demandée : `;
  if (zoneRows.length === 0) {
    return entete + "aucun fonds actions de cette zone n'est référencé dans cet univers.";
  }

  const { inputs } = toFundInputs(zoneRows);
  const sansDonnees = zoneRows.length - inputs.length;
  const eligibles = filterAllocatable(inputs).funds;
  const ddAllowed = maxDrawdownAllowed(params.drawdownMax ?? null);
  let horsQualite = 0;
  let horsPerte = 0;
  const etablis = eligibles.filter((f) => {
    if (vehicleWeakness(f, seuilsQualite(params))) {
      horsQualite += 1;
      return false;
    }
    if (!withinDrawdownTolerance(f, ddAllowed)) {
      horsPerte += 1;
      return false;
    }
    return true;
  });

  const filterOpts = {
    maxTer: params.terMax ?? null,
    esg: params.esg ?? null,
    managementStyles: params.managementStyles ?? [],
    geographies: params.geographies ?? [],
    sriMax: params.sriMax ?? null,
    exclude: params.exclude ?? [],
    exclusions: params.exclusions ?? [],
  };
  const restants = filterUniverse(etablis, filterOpts).funds.length;

  // Chaque contrainte relâchée SEULE : combien de fonds de la zone reviendraient.
  const causes: string[] = [];
  const essais: [string, Partial<typeof filterOpts>][] = [
    [ESG_GAP_LABEL[params.esg ?? ""] ?? "la préférence de durabilité", { esg: null }],
    [`le plafond de frais (${fr(params.terMax)} %)`, { maxTer: null }],
    [`le plafond de risque (SRI ${params.sriMax})`, { sriMax: null }],
    ["le style de gestion demandé", { managementStyles: [] }],
    ["les exclusions sectorielles", { exclusions: [] }],
  ];
  for (const [label, relaxed] of essais) {
    const n = filterUniverse(etablis, { ...filterOpts, ...relaxed }).funds.length - restants;
    if (n > 0) causes.push(`${label} en écarte ${n}`);
  }
  if (horsPerte > 0) causes.push(`la perte supportable déclarée en écarte ${horsPerte}`);
  if (horsQualite > 0) causes.push(`${horsQualite} sous les critères de qualité du véhicule (ancienneté, encours)`);
  if (sansDonnees > 0) causes.push(`${sansDonnees} sans données de performance ou de volatilité exploitables`);

  if (restants > 0) {
    // Des candidats existaient mais la sélection n'a pas pu les loger.
    return (
      entete +
      `${restants} fonds actions de la zone restaient candidats, mais aucun n'a trouvé sa place sans casser une autre contrainte (nombre de lignes, poids par classe).`
    );
  }
  if (causes.length === 0) {
    return (
      entete +
      `${zoneRows.length} fonds actions de la zone dans cet univers, aucun ne passe les critères : chacun en cumule plusieurs.`
    );
  }
  return (
    entete +
    `${zoneRows.length} fonds actions de la zone dans cet univers, aucun ne passe les critères. En cause : ${causes.join(", ")}.`
  );
}

/**
 * POURQUOI une classe demandée n'est représentée par aucun support. Même dette
 * que pour les zones : le moteur constatait « aucun fonds disponible pour la
 * classe immobilier, poids redistribué » sans dire lequel des curseurs du
 * conseiller la débloquerait — un plafond de frais à 2 % écarte par exemple
 * TOUTES les SCPI, dont les frais courants se prélèvent sur les loyers (4 à
 * 13 %). On rejoue donc le tunnel de filtrage sur les seuls supports de la
 * classe, puis on relâche chaque contrainte une à une pour mesurer ce qu'elle
 * retient à elle seule. Fonction pure (testable).
 *
 * `cible` est le poids cible en %, tel que le moteur l'a annoncé.
 */
export function explainClassGap(
  cls: AssetClass,
  cible: number,
  rows: FundRow[],
  params: ZoneGapParams,
): string {
  const classRows = rows.filter((r) => canonicalAssetClass(r) === cls);
  const label = CLASS_LABEL[cls] ?? cls;
  const cibleFr = fr(Math.round(cible * 10) / 10);
  const entete = `Classe « ${label} » demandée (${cibleFr} % cible), poids redistribué : `;
  if (classRows.length === 0) {
    return entete + "aucun support de cette classe n'est référencé dans cet univers.";
  }

  const { inputs } = toFundInputs(classRows);
  const sansDonnees = classRows.length - inputs.length;
  // La classe est demandée par construction : les FCPR/SCPI bénéficient donc de
  // l'exception d'éligibilité, comme dans la chaîne réelle.
  const eligibles = filterAllocatable(inputs, [], new Set([cls])).funds;
  const ddAllowed = maxDrawdownAllowed(params.drawdownMax ?? null);
  let horsQualite = 0;
  let horsPerte = 0;
  const etablis = eligibles.filter((f) => {
    if (vehicleWeakness(f, seuilsQualite(params))) {
      horsQualite += 1;
      return false;
    }
    if (!withinDrawdownTolerance(f, ddAllowed)) {
      horsPerte += 1;
      return false;
    }
    return true;
  });

  const filterOpts = {
    maxTer: params.terMax ?? null,
    esg: params.esg ?? null,
    managementStyles: params.managementStyles ?? [],
    geographies: params.geographies ?? [],
    sriMax: params.sriMax ?? null,
    exclude: params.exclude ?? [],
    exclusions: params.exclusions ?? [],
  };
  const restants = filterUniverse(etablis, filterOpts).funds.length;

  const causes: string[] = [];
  const essais: [string, Partial<typeof filterOpts>][] = [
    [ESG_GAP_LABEL[params.esg ?? ""] ?? "la préférence de durabilité", { esg: null }],
    [`le plafond de frais (${fr(params.terMax)} %)`, { maxTer: null }],
    [`le plafond de risque (SRI ${params.sriMax})`, { sriMax: null }],
    ["le style de gestion demandé", { managementStyles: [] }],
    ["les exclusions sectorielles", { exclusions: [] }],
    // Propre aux classes : une zone demandée peut écarter toute une classe
    // (l'immobilier coté est très européen, le monétaire très domestique).
    ["les zones géographiques demandées", { geographies: [] }],
  ];
  for (const [label, relaxed] of essais) {
    const n = filterUniverse(etablis, { ...filterOpts, ...relaxed }).funds.length - restants;
    if (n > 0) causes.push(`${label} en écarte ${n}`);
  }
  if (horsPerte > 0) causes.push(`la perte supportable déclarée en écarte ${horsPerte}`);
  if (horsQualite > 0) causes.push(`${horsQualite} sous les critères de qualité du véhicule (ancienneté, encours)`);
  if (sansDonnees > 0) causes.push(`${sansDonnees} sans données de performance ou de volatilité exploitables`);

  if (restants > 0) {
    // Des candidats passaient tout : c'est la présélection qui ne les a pas logés.
    return (
      entete +
      `${restants} supports de la classe restaient candidats, mais aucun n'a été retenu dans la présélection sans casser une autre contrainte (nombre de lignes, poids par classe).`
    );
  }
  if (causes.length === 0) {
    return (
      entete +
      `${classRows.length} supports de cette classe dans cet univers, aucun ne passe les critères : chacun en cumule plusieurs.`
    );
  }
  return (
    entete +
    `${classRows.length} supports de cette classe dans cet univers, aucun ne passe les critères. En cause : ${causes.join(", ")}.`
  );
}

/**
 * Contrepartie de l'exemption de plafond des SCPI (cf. isTerExempt) : un support
 * retenu au-dessus du plafond que le conseiller a posé ne peut pas passer en
 * silence. Il lit donc lesquels, à quels frais, et pourquoi ce plafond ne leur
 * était pas opposé. Sans plafond posé, ou sans SCPI au-delà, rien à dire.
 *
 * Fonction pure (testable). `terMax` en POURCENTAGE, `ter` des lignes en
 * fraction, comme partout dans la chaîne.
 */
export function noteScpiHorsPlafond(
  lines: AllocationResult["lines"],
  funds: FundInput[],
  terMax: number | null | undefined,
): string | null {
  if (terMax == null) return null;
  const byIsin = new Map(funds.map((f) => [f.isin, f]));
  const cites = lines
    .filter((l) => l.weight > 0 && l.ter != null && l.ter * 100 > terMax + 1e-9)
    .filter((l) => {
      const f = byIsin.get(l.isin);
      return f != null && isTerExempt(f);
    })
    .map((l) => `${l.name} (${fr(Math.round((l.ter as number) * 1000) / 10)} %)`);
  if (cites.length === 0) return null;
  const sujet =
    cites.length === 1
      ? `${cites[0]} a été retenue au-delà`
      : `${cites.join(", ")} ont été retenues au-delà`;
  return (
    `Plafond de frais de ${fr(terMax)} % : ${sujet}. ` +
    "Les frais d'une SCPI se prélèvent sur les loyers encaissés et son rendement publié en est déjà net, " +
    "ils ne se comparent pas aux frais courants d'un fonds."
  );
}

/** Exécute la chaîne complète d'optimisation d'un contrat. */
export async function optimizeContract(
  params: OptimizeParams,
): Promise<OptimizeOutput | OptimizeError> {
  const {
    classTargets,
    minAssets,
    maxAssets,
    maxWeightedSri,
    riskFree,
    years,
    mustInclude,
  } = params;

  // 1) Univers d'investissement — cf. fetchUniverse.
  const contracts = (params.contracts ?? []).map((c) => c.trim()).filter((c) => c.includes("::"));
  const insurers = (params.insurers ?? []).map((s) => s.trim()).filter(Boolean);
  const useContract = contracts.length > 0;
  const useInsurer = !useContract && insurers.length > 0;

  const fetched = await fetchUniverse(contracts, insurers, params.mustInclude ?? [], {
    classTargets,
    geographies: params.geographies ?? [],
  });
  if ("error" in fetched) return fetched;
  const rows = fetched.rows;

  // 2) Conversion + filtrage des non-optimisables. Le taux de convention UC du
  // cabinet, s'il est fourni, remplace l'estimation de place des rétrocessions.
  const converted = toFundInputs((rows ?? []) as unknown as FundRow[]);
  const withRetro = applyUcRetroShare(converted.inputs, params.ucRetroShare);

  // 2 bis) Éligibilité du SUPPORT, avant toute préférence : on n'introduit pas de
  // sa propre initiative un ETF short, un autocall à échéance ou un FCPI bloqué
  // huit ans dans un portefeuille client. Les supports imposés par le conseiller
  // traversent ce filtre — on ne lui interdit pas de les loger, on refuse
  // seulement de les CHOISIR à sa place. Exception : les FCPR/FPCI redeviennent
  // éligibles quand le client demande explicitement leur classe — l'illiquidité
  // est alors la prime recherchée, pas un piège (cf. ineligibilityReason).
  const targetedClasses = new Set(
    Object.entries(classTargets ?? {})
      .filter(([, w]) => (w ?? 0) > 0)
      .map(([cls]) => cls as AssetClass),
  );
  const eligible = filterAllocatable(withRetro, params.mustInclude ?? [], targetedClasses, {
    maxWeightedSri: maxWeightedSri ?? null,
  });
  const inputs = eligible.funds;
  const dropped = converted.dropped;
  const eligibilityNotes = Object.entries(eligible.dropped)
    .filter(([, n]) => (n ?? 0) > 0)
    .map(
      ([reason, n]) =>
        `${n} support(s) ${INELIGIBILITY_LABEL[reason as IneligibilityReason]} écarté(s) de la sélection automatique.`,
    );

  if (inputs.length < minAssets) {
    return {
      error: "Univers insuffisant",
      detail: `${inputs.length} fonds optimisables dans cet univers (< ${minAssets} requis).`,
      status: 422,
    };
  }

  // 2 ter) QUALITÉ DU VÉHICULE et perte supportable. Deux questions qu'un comité
  // de sélection pose avant même de regarder la performance : le fonds a-t-il
  // assez d'histoire et assez d'encours pour être logé chez un client, et sa
  // pire baisse tient-elle dans ce que ce client a déclaré supporter ?
  //
  // Ce sont des critères de PRÉFÉRENCE forte, pas de mandat : si le contrat n'a
  // pas de quoi diversifier une fois appliqués, on les lève en le disant plutôt
  // que de refuser de construire. Les supports imposés y échappent, comme
  // ailleurs.
  const mustSet = new Set((params.mustInclude ?? []).map((s) => s.toUpperCase()));
  const ddAllowed = maxDrawdownAllowed(params.drawdownMax ?? null);
  const qualityWeak: Partial<Record<"jeune" | "trop_petit", number>> = {};
  let droppedByDrawdown = 0;
  const quality = inputs.filter((f) => {
    if (mustSet.has(f.isin.toUpperCase())) return true;
    const weak = vehicleWeakness(f, seuilsQualite(params));
    if (weak) {
      qualityWeak[weak] = (qualityWeak[weak] ?? 0) + 1;
      return false;
    }
    if (!withinDrawdownTolerance(f, ddAllowed)) {
      droppedByDrawdown += 1;
      return false;
    }
    return true;
  });
  const qualityUsable =
    quality.length >= minAssets && coversClassTargets(quality, classTargets);
  const selectionPool = qualityUsable ? quality : inputs;
  const qualityNotes: string[] = [];
  if (qualityUsable) {
    const bits = Object.entries(qualityWeak)
      .filter(([, n]) => (n ?? 0) > 0)
      .map(([k, n]) => `${n} à ${vehicleWeaknessLabel(k as "jeune" | "trop_petit", seuilsQualite(params))}`);
    if (bits.length > 0) {
      qualityNotes.push(
        `Supports écartés pour la qualité du véhicule : ${bits.join(", ")}. Un fonds de moins de ${fr(params.minTrackRecordYears ?? MIN_TRACK_RECORD_YEARS)} ans n'a traversé aucun régime de marché.`,
      );
    }
    if (droppedByDrawdown > 0) {
      qualityNotes.push(
        `${droppedByDrawdown} support(s) écarté(s) : leur pire baisse sur trois ans dépasse la perte que le client déclare supporter (${params.drawdownMax} %).`,
      );
    }
  } else if (Object.keys(qualityWeak).length > 0 || droppedByDrawdown > 0) {
    qualityNotes.push(
      "Ce contrat n'offre pas assez de supports établis (ancienneté, encours) pour diversifier : le portefeuille est construit sur tous les supports du contrat.",
    );
  }

  // 2 bis) Filtres de préférence (profil client + réglages conseiller), avec
  // assouplissement progressif si l'univers restant ne permet plus de diversifier :
  // d'abord la contrainte géographique, puis les préférences — mais JAMAIS les
  // exclusions manuelles du conseiller NI les exclusions sectorielles ESG du
  // client (contrainte d'adéquation, pas une préférence molle).
  const filterOpts = {
    maxTer: params.terMax ?? null,
    esg: params.esg ?? null,
    managementStyles: params.managementStyles ?? [],
    geographies: params.geographies ?? [],
    sriMax: params.sriMax ?? null,
    exclude: params.exclude ?? [],
    exclusions: params.exclusions ?? [],
  };
  const filterNotes: string[] = [...eligibilityNotes, ...qualityNotes];
  // Demandes du client que le service n'a pas pu honorer telles quelles :
  // affichées en tête des résultats (cf. AllocationResult.warnings).
  const filterWarnings: string[] = [];
  // Tant que la contrainte géographique est active, chaque zone demandée devra
  // aussi être REPRÉSENTÉE dans la sélection (cf. coverRegions). Si elle est
  // levée pour préserver la diversification, la couverture l'est aussi.
  let geoActive = (params.geographies?.length ?? 0) > 0;
  // Exclusions éthiques : d'abord en mode STRICT (les fonds exposés doivent
  // DÉCLARER l'exclusion dans leur politique — annexe SFDR), qui garantit la
  // conformité ligne à ligne. Si la couverture de données ne laisse pas assez
  // de fonds, repli sur le filtre de mandat seul (toujours actif, lui).
  let filtered = filterUniverse(selectionPool, filterOpts);
  if ((params.exclusions?.length ?? 0) > 0) {
    const strict = filterUniverse(selectionPool, { ...filterOpts, declaredPolicyStrict: true });
    if (strict.funds.length >= minAssets && coversClassTargets(strict.funds, classTargets)) {
      filtered = strict;
      filterNotes.push(
        "Exclusions du client appliquées en mode strict : fonds prouvant chaque exclusion (donnée EET, politique déclarée en annexe SFDR ou label garant) ou structurellement non exposés.",
      );
    } else {
      filterWarnings.push(
        "Couverture de preuve insuffisante dans ce contrat : exclusions appliquées sur le mandat des fonds (secteur/nom) et les incompatibilités documentées (EET). Les supports non vérifiables sont signalés dans le détail.",
      );
    }
  }
  if (filtered.funds.length < minAssets && geoActive) {
    const retry = filterUniverse(selectionPool, { ...filterOpts, geographies: [] });
    if (retry.funds.length >= minAssets) {
      filtered = retry;
      geoActive = false;
      filterWarnings.push(
        "Zones géographiques trop restrictives sur ce contrat : contrainte levée pour préserver la diversification.",
      );
    }
  }
  if (filtered.funds.length < minAssets) {
    // Repli « univers complet » : on lève les PRÉFÉRENCES, jamais les exclusions
    // manuelles ni les exclusions ÉTHIQUES (mandat du client).
    const bare = filterUniverse(selectionPool, {
      exclude: params.exclude ?? [],
      exclusions: params.exclusions ?? [],
    });
    if (bare.funds.length >= minAssets) {
      filtered = bare;
      geoActive = false;
      filterWarnings.push(
        "Préférences du profil trop restrictives sur ce contrat : portefeuille calculé sur tous les supports du contrat (exclusions maintenues).",
      );
    } else {
      return {
        error: "Univers insuffisant",
        detail: `${bare.funds.length} fonds restants après exclusions (< ${minAssets} requis).`,
        status: 422,
      };
    }
  }
  // Ré-injecte les supports imposés écartés par les préférences (pas les exclus).
  const excludedSet = new Set((params.exclude ?? []).map((s) => s.toUpperCase()));
  const universe = [...filtered.funds];
  for (const isin of mustInclude) {
    if (excludedSet.has(isin.toUpperCase())) continue;
    if (universe.some((f) => f.isin === isin)) continue;
    const f = inputs.find((x) => x.isin === isin);
    if (f) universe.push(f);
  }

  // 3) Pré-sélection puis corrélation dédiée sur le shortlist. Les zones
  // demandées y réservent leurs représentants (cf. shortlist).
  const coverRegions = geoActive
    ? (params.geographies ?? [])
        .map((g) => ({ zone: g, regions: GEO_TO_REGIONS[g] ?? [] }))
        .filter((z) => z.regions.length > 0)
    : undefined;
  const candidates = shortlist(universe, classTargets, riskFree, 40, mustInclude, coverRegions ?? []);
  const isins = candidates.map((f) => f.isin);

  const { data: corrData, error: corrErr } = await db.rpc("inv_fund_correlation", {
    p_isins: isins,
    p_years: years,
    p_min_points: CORRELATION_MIN_POINTS,
  });
  // RPC absent (migration non appliquée) ou en erreur : on N'ÉCHOUE PAS —
  // toutes les paires restent inconnues et le moteur applique ses priors par
  // classe d'actifs. Dégradé honnête (signalé en note) plutôt que panne.
  const corrUnavailable = corrErr != null;

  const corrMap = new Map<string, number | null>();
  const pairs: CorrPair[] = (corrData?.pairs ?? []) as CorrPair[];
  for (const pr of pairs) {
    corrMap.set(`${pr.a}|${pr.b}`, pr.c);
    corrMap.set(`${pr.b}|${pr.a}`, pr.c);
  }
  const corrOf = (a: string, b: string): number | null =>
    a === b ? 1 : corrMap.has(`${a}|${b}`) ? corrMap.get(`${a}|${b}`)! : null;

  // 4) Optimisation + restitution.
  const constraints: Partial<OptimizerConstraints> = {
    minAssets,
    maxAssets,
    // Plafond par support : réglé par le conseiller, il ne descendait jusqu'ici
    // que dans le repli hors-ligne. Sur la voie réelle (la seule utilisée en
    // production) le champ n'avait aucun effet : le moteur gardait son défaut.
    ...(params.maxWeightPerFund != null ? { maxWeightPerFund: params.maxWeightPerFund } : {}),
    classTargets,
    classBands: params.classBands,
    preferHedged: params.preferHedged,
    maxWeightedSri,
    minWeightedSri: params.minWeightedSri ?? null,
    riskFree,
    mustInclude,
    method: params.method ?? "sharpe",
    commissionTieBreak: params.retroTieBreak ? COMMISSION_TIE_BREAK_TOL : 0,
    coverRegions,
  };
  const allocation = optimizeAllocation(candidates, corrOf, constraints);
  allocation.notes.unshift(...filterNotes);
  allocation.warnings = [...filterWarnings, ...(allocation.warnings ?? [])].map((w) => {
    // Le moteur constate qu'une zone n'est pas représentable ; le service, qui
    // voit tout le tunnel de filtrage, remplace le constat par le POURQUOI.
    const m = w.match(/^Zone « (.+) » demandée : aucun fonds actions disponible pour la représenter dans cet univers\.$/);
    if (m) return explainZoneGap(m[1], (rows ?? []) as FundRow[], params);
    // Même dette pour une CLASSE demandée que rien ne représente.
    const c = w.match(
      /^Aucun fonds disponible pour la classe « (.+) » \(([\d.]+)% cible\), poids redistribué\.$/,
    );
    return c
      ? explainClassGap(c[1] as AssetClass, Number(c[2]), (rows ?? []) as FundRow[], params)
      : zonesEnClair(w);
  });
  // Exclusions demandées : marque les supports retenus qu'aucune source ne
  // prouve conformes — le tableau de l'app et le document client le disent.
  markUnverifiedExclusions(allocation.lines, inputs, params.exclusions ?? []);
  const scpiNote = noteScpiHorsPlafond(allocation.lines, inputs, params.terMax);
  if (scpiNote) allocation.notes.push(scpiNote);
  if (corrUnavailable) {
    allocation.notes.push(
      "Corrélations historiques indisponibles sur la base (fonction de calcul absente ou en erreur) : corrélations prudentes par classe d'actifs utilisées pour tout le portefeuille.",
    );
  }

  // Fonds retenus dont l'historique de VL est trop court pour des corrélations
  // observées : le conseiller doit savoir que leurs corrélations sont des priors.
  const minPoints = Number(
    (corrData?.window as { min_points?: number } | null)?.min_points ?? CORRELATION_MIN_POINTS,
  );
  const weakIsins = lowCoverageIsins(
    (corrData?.coverage ?? null) as { isin: string; n_points: number }[] | null,
    minPoints,
  );
  const heldLines = heldOnly(allocation.lines);

  const weakLines = heldLines.filter((l) => weakIsins.has(l.isin));
  if (weakLines.length > 0) {
    allocation.notes.push(
      `Historique de VL limité pour ${weakLines.map((l) => l.name).join(", ")} ` +
        `(moins de ${minPoints} points hebdomadaires) : corrélations estimées par classe d'actifs.`,
    );
  }

  // Matrice de corrélation des supports détenus (pour l'affichage studio).
  const corrMatrix = buildCorrelationMatrix(heldLines, corrOf);

  // Libellé de l'univers, tel qu'il figurera sur le document remis au client :
  // le contrat quand il n'y en a qu'un, sinon ce qui décrit honnêtement le
  // périmètre. Annoncer un seul contrat pour une allocation puisée dans trois
  // serait faux.
  const contractName = libelleUnivers(useContract ? contracts : [], useInsurer ? insurers : []);
  const presentation = buildPresentation(allocation, {
    contractName,
    universeSize: inputs.length + dropped,
    asOfLabel: params.asOfLabel,
    advisorName: params.advisorName ?? null,
    profileLabel: params.profileLabel ?? undefined,
  });

  return {
    allocation,
    presentation,
    correlations: {
      names: heldLines.map((l) => l.name),
      matrix: corrMatrix,
    },
    meta: {
      contracts,
      insurers: useContract ? [] : insurers,
      universe: inputs.length + dropped,
      optimizable: inputs.length,
      shortlisted: candidates.length,
      correlationWindow: corrData?.window ?? null,
      droppedFromUniverse: dropped,
      droppedByPreferences: filtered.dropped,
    },
  };
}

const VALID_CLASSES: AssetClass[] = [
  "actions",
  "obligations",
  "monetaire",
  "diversifie",
  "immobilier",
  "alternatif",
  "crypto",
  "fonds_euros",
];

/** Parse « actions:60,obligations:30,crypto:10 » → { actions:60, ... }. */
export function parseTargets(
  raw: string | null,
): Partial<Record<AssetClass, number>> | undefined {
  if (!raw) return undefined;
  const out: Partial<Record<AssetClass, number>> = {};
  for (const part of raw.split(",")) {
    const [k, v] = part.split(":").map((x) => x.trim());
    const cls = k as AssetClass;
    const num = Number(v);
    if (VALID_CLASSES.includes(cls) && Number.isFinite(num) && num > 0) {
      out[cls] = (out[cls] ?? 0) + num;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Parse les bandes conseiller depuis un JSON compact
 * (`{"actions":{"min":30,"max":60},"obligations":{"max":40}}`). Ne retient que
 * les classes connues et les bornes numériques valides (0–100, min ≤ max). Les
 * valeurs invalides sont ignorées silencieusement (jamais d'erreur 400 : une
 * bande mal formée ne doit pas bloquer une génération). Renvoie undefined si
 * rien d'exploitable.
 */
export function parseBands(
  raw: string | null,
): Partial<Record<AssetClass, { min?: number; max?: number }>> | undefined {
  if (!raw) return undefined;
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return undefined;
  const clampPct = (v: unknown): number | undefined => {
    const n = Number(v);
    if (!Number.isFinite(n)) return undefined;
    return Math.min(Math.max(n, 0), 100);
  };
  const out: Partial<Record<AssetClass, { min?: number; max?: number }>> = {};
  for (const [k, val] of Object.entries(obj as Record<string, unknown>)) {
    const cls = k as AssetClass;
    if (!VALID_CLASSES.includes(cls)) continue;
    if (!val || typeof val !== "object") continue;
    const rec = val as { min?: unknown; max?: unknown };
    let min = clampPct(rec.min);
    let max = clampPct(rec.max);
    // Bornes incohérentes (min > max) : on les ignore plutôt que d'inventer.
    if (min != null && max != null && min > max) {
      min = undefined;
      max = undefined;
    }
    const band: { min?: number; max?: number } = {};
    if (min != null) band.min = min;
    if (max != null) band.max = max;
    if (band.min != null || band.max != null) out[cls] = band;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

const ISIN_RE = /^[A-Z0-9][A-Z0-9_]{1,29}$/;

/** Construit les paramètres d'optimisation depuis les query params d'une requête. */
/** Liste séparée par « ; » (les clés de contrat contiennent des virgules). */
function semiList(raw: string | null): string[] {
  return (raw ?? "")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Nombre d'un paramètre d'URL, borné ; null si absent, illisible ou hors bornes. */
function borneNum(raw: string | null, lo: number, hi: number): number | null {
  if (raw === null || raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
}

export function paramsFromQuery(p: URLSearchParams): OptimizeParams | { error: string } {
  // `contract`/`insurer` (singulier) restent acceptés : ce sont les paramètres
  // des liens déjà en circulation. `contracts`/`insurers` portent le périmètre
  // multiple, séparé par « ; » — la virgule sert déjà DANS les noms de contrats.
  const contracts = [
    ...semiList(p.get("contracts")),
    ...((p.get("contract") ?? "").trim() ? [(p.get("contract") ?? "").trim()] : []),
  ];
  const insurers = [
    ...semiList(p.get("insurers")),
    ...((p.get("insurer") ?? "").trim() ? [(p.get("insurer") ?? "").trim()] : []),
  ];
  // Un contrat fourni doit être bien formé (« Assureur::Contrat »). Aucun contrat
  // est autorisé : assureurs seuls, ou univers libre (ni l'un ni l'autre).
  const malformed = contracts.find((c) => !c.includes("::"));
  if (malformed) {
    return { error: "Paramètre 'contract' mal formé (attendu « Assureur::Contrat »)." };
  }
  const minAssets = Math.min(Math.max(Number(p.get("min")) || 4, 2), 10);
  const maxAssets = Math.min(Math.max(Number(p.get("max")) || 7, minAssets), 12);
  const rfRaw = p.get("rf");
  const riskFree = rfRaw !== null && Number.isFinite(Number(rfRaw)) ? Number(rfRaw) / 100 : 0.02;
  const isinList = (raw: string | null): string[] =>
    (raw ?? "")
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter((s) => ISIN_RE.test(s));
  const esgRaw = p.get("esg")?.trim().toLowerCase() || null;
  const terMaxRaw = p.get("terMax");
  const sriMaxRaw = p.get("sriMax");
  const ddMaxRaw = p.get("ddMax");
  const perFundRaw = p.get("perFund");
  return {
    contracts,
    insurers,
    classTargets: parseTargets(p.get("targets")),
    classBands: parseBands(p.get("bands")),
    preferHedged: p.get("hedged") === "1",
    minAssets,
    maxAssets,
    // perFund : poids maximum d'un support, en POURCENTAGE (25 = 25 %). Hors
    // bornes ou illisible → null, le moteur garde son défaut.
    maxWeightPerFund:
      perFundRaw !== null && Number.isFinite(Number(perFundRaw))
        ? Math.min(Math.max(Number(perFundRaw), 10), 100) / 100
        : null,
    maxWeightedSri: p.get("maxSri") ? Number(p.get("maxSri")) : null,
    drawdownMax:
      ddMaxRaw !== null && Number.isFinite(Number(ddMaxRaw)) && Number(ddMaxRaw) > 0
        ? Math.min(Number(ddMaxRaw), 100)
        : null,
    minWeightedSri:
      p.get("minSri") && Number.isFinite(Number(p.get("minSri")))
        ? Math.min(Math.max(Number(p.get("minSri")), 1), 7)
        : null,
    riskFree,
    years: Math.min(Math.max(Number(p.get("years")) || 3, 1), 10),
    mustInclude: isinList(p.get("must")),
    advisorName: p.get("advisor")?.trim() || null,
    asOfLabel: p.get("asOf")?.trim() || undefined,
    // Validé contre les cinq profils du formulaire : une valeur libre venue de
    // l'URL ne doit pas s'imprimer telle quelle en tête du rapport client.
    profileLabel: PROFILS_MIF.has(p.get("profile")?.trim() ?? "")
      ? p.get("profile")!.trim()
      : null,
    geographies: (p.get("geo") ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s in GEO_TO_REGIONS),
    esg: esgRaw === "art8" || esgRaw === "art9" || esgRaw === "labelise" ? esgRaw : null,
    managementStyles: (p.get("styles") ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s === "actif" || s === "passif"),
    terMax:
      terMaxRaw !== null && Number.isFinite(Number(terMaxRaw)) && Number(terMaxRaw) > 0
        ? Number(terMaxRaw)
        : null,
    sriMax:
      sriMaxRaw !== null && Number.isFinite(Number(sriMaxRaw))
        ? Math.min(Math.max(Math.round(Number(sriMaxRaw)), 1), 7)
        : null,
    minTrackRecordYears: borneNum(p.get("minTrack"), 0, 30),
    // Reçu en MILLIONS d'euros (l'unité de l'écran), stocké en euros (celle de
    // la base) : la conversion se fait ICI, une fois, à la frontière.
    minAumEur: (() => {
      const m = borneNum(p.get("minAum"), 0, 100_000);
      return m == null ? null : m * 1_000_000;
    })(),
    exclude: isinList(p.get("exclude")),
    // Exclusions éthiques : seules les valeurs du vocabulaire du profil passent.
    exclusions: toSectorExclusions(
      (p.get("exclusions") ?? "").split(",").map((s) => s.trim().toLowerCase()),
    ),
    method: p.get("method")?.trim().toLowerCase() === "hrp" ? "hrp" : "sharpe",
    retroTieBreak: p.get("retro") === "1",
    // ucShare : taux de convention UC en POURCENTAGE (50 = 50 % des frais).
    ucRetroShare: (() => {
      const raw = p.get("ucShare");
      if (raw === null) return null;
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) return null;
      return Math.min(n, 100) / 100;
    })(),
  };
}
