// ─── Client profile — shared types, serialisation, localStorage ──────────────

export type RiskProfile = "prudent" | "modere" | "equilibre" | "dynamique" | "offensif";

/**
 * Libellés affichables des cinq profils MIF. Définis ici, et non dans
 * `PortfolioStudioContext` (parcours « construire »), pour que le parcours
 * « analyser » les utilise sans importer tout le contexte de l'autre parcours —
 * et surtout pour qu'il n'en existe pas une seconde copie.
 */
export const RISK_LABEL: Record<RiskProfile, string> = {
  prudent: "Prudent", modere: "Modéré", equilibre: "Équilibré",
  dynamique: "Dynamique", offensif: "Offensif",
};
export type EsgPref = "indifferent" | "art8" | "art9" | "labelise";
export type Objectif = "capitalisation" | "revenus" | "retraite" | "transmission" | "defiscalisation";
export type Tmi = "0" | "11" | "30" | "41" | "45";
export type PerteMax = "5" | "10" | "20" | "30" | "illimitee";
export type Experience = "novice" | "informe" | "experimente";
export type ManagementPref = "actif" | "passif";
export type IncomeNeed = "non" | "ponctuel" | "regulier";
export type ReactionBaisse = "vendre" | "conserver" | "renforcer";
type Versements = "non" | "mensuel" | "trimestriel" | "annuel";

// ─── Projets du client (goal-based) ──────────────────────────────────────────
// Un projet = un objectif chiffré à horizon donné. Vient EN PLUS du profil de
// risque global (on n'en remplace rien) : il affine le conseil — chaque projet
// a son montant cible, son horizon, sa priorité et les moyens qui lui sont
// affectés (capital de départ, épargne mensuelle).

export type GoalPriority = "vital" | "important" | "souhaitable";

export type ClientGoal = {
  id: string;
  /** Intitulé libre (« Apport immobilier », « Études des enfants »…). */
  label: string;
  /** Montant à atteindre, en euros. */
  target_eur: number | null;
  /** Horizon du projet, en années. */
  horizon_years: number | null;
  /** Capital de départ affecté à ce projet, en euros. */
  initial_eur: number | null;
  /** Épargne mensuelle affectée à ce projet, en euros. */
  monthly_eur: number | null;
  priority: GoalPriority;
};

export const GOAL_PRIORITY_LABELS: Record<GoalPriority, string> = {
  vital: "Vital",
  important: "Important",
  souhaitable: "Souhaitable",
};

export function emptyGoal(id: string): ClientGoal {
  return {
    id,
    label: "",
    target_eur: null,
    horizon_years: null,
    initial_eur: null,
    monthly_eur: null,
    priority: "important",
  };
}

/**
 * Niveau de risque appliqué tant que personne n'en a choisi un.
 *
 * `risk_profile` reste `null` dans l'état — c'est la vérité : le recueil
 * d'adéquation n'a pas été rempli. Mais l'atelier n'a plus à refuser de
 * construire pour autant : le moteur applique ce niveau médian, et le
 * formulaire le montre SÉLECTIONNÉ, pour que ce qui est calculé soit exactement
 * ce qui est affiché. Une source unique des deux côtés, sinon l'écran finit par
 * annoncer un profil pendant que le moteur en applique un autre.
 */
export const RISK_PROFILE_DEFAUT: RiskProfile = "equilibre";

export type RichClientProfile = {
  age: number | null;
  amount_eur: number | null;
  /** Versement mensuel prévu, en euros : alimente la projection (capital +
      annuités) à l'écran comme dans les documents. Complète `versements`, qui
      ne porte que la FRÉQUENCE déclarée au recueil. */
  monthly_eur: number | null;
  /** Étalement du versement initial, en mois (investissement progressif) :
      le capital entre en tranches égales sur cette durée au lieu de t0.
      Null ou 0 = versé en une fois. */
  spread_months: number | null;
  versements: Versements | null;
  horizon_years: number | null;
  objectif: Objectif | null;
  income_need: IncomeNeed | null;
  experience: Experience | null;
  risk_profile: RiskProfile | null;
  perte_max: PerteMax | null;
  reaction_baisse: ReactionBaisse | null;
  envelopes: string[];
  esg: EsgPref;
  exclusions: string[];
  geographies: string[];
  tmi: Tmi | null;
  asset_classes: string[];
  management: ManagementPref | null;
  max_ter: number | null;
  no_entry_fee: boolean;
  // Assureurs dont le CGP dispose : un fonds n'est recommandable au client que s'il
  // est référencé chez l'un d'eux. Vide = pas de contrainte (tout l'univers).
  insurers: string[];
  // Projets chiffrés du client (goal-based) — s'ajoutent au profil, ne
  // remplacent rien.
  goals: ClientGoal[];
};

// ─── Bornes de plausibilité ───────────────────────────────────────────────────
// Source UNIQUE des bornes numériques d'un profil, quelle que soit l'origine de
// la valeur. Une valeur hors bornes est ÉCARTÉE, jamais ramenée dans
// l'intervalle : une aberration trahit une mauvaise lecture ou une faute de
// frappe, et un champ vide vaut mieux qu'un champ faux (même règle que
// `coerceValues` pour les simulateurs).
//
// Ces bornes n'étaient appliquées qu'aux valeurs extraites par l'IA
// (`profileParse`). Le formulaire, lui, ne portait que des `min`/`max` HTML, qui
// n'empêchent pas de taper autre chose : un âge de 100 000 ans partait en base
// locale et dans le prompt de recherche (« client de 100000 ans »). Même champ,
// deux standards. Les deux chemins passent maintenant par ici.

/** [min, max] par champ numérique du profil. */
export const PROFILE_NUM_BOUNDS: Record<string, [number, number]> = {
  age: [0, 120],
  amount_eur: [0, 1e9],
  monthly_eur: [0, 1e7],
  spread_months: [0, 120],
  horizon_years: [0, 60],
  max_ter: [0, 100],
};

/** [min, max] par champ numérique d'un projet chiffré (goal). */
export const GOAL_NUM_BOUNDS: Record<string, [number, number]> = {
  target_eur: [0, 1e9],
  horizon_years: [0, 60],
  initial_eur: [0, 1e9],
  monthly_eur: [0, 1e9],
};

/**
 * Valeur numérique retenue pour un champ, ou `undefined` si elle est hors
 * bornes. Un champ inconnu de la table passe tel quel : la table décrit ce qu'on
 * sait borner, elle n'est pas une liste blanche.
 */
export function boundedNum(
  bounds: Record<string, [number, number]>,
  field: string,
  v: unknown,
): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) : NaN;
  if (!Number.isFinite(n)) return undefined;
  const b = bounds[field];
  if (!b) return n;
  return n >= b[0] && n <= b[1] ? n : undefined;
}

export const EMPTY_PROFILE: RichClientProfile = {
  age: null,
  amount_eur: null,
  monthly_eur: null,
  spread_months: null,
  versements: null,
  horizon_years: null,
  objectif: null,
  income_need: null,
  experience: null,
  risk_profile: null,
  perte_max: null,
  reaction_baisse: null,
  envelopes: [],
  esg: "indifferent",
  exclusions: [],
  geographies: [],
  tmi: null,
  asset_classes: [],
  management: null,
  max_ter: null,
  no_entry_fee: false,
  insurers: [],
  goals: [],
};

// ─── localStorage ─────────────────────────────────────────────────────────────

const STORAGE_KEY = "charlie_client_profile";

export function loadStoredProfile(): RichClientProfile {
  if (typeof window === "undefined") return EMPTY_PROFILE;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_PROFILE;
    return { ...EMPTY_PROFILE, ...(JSON.parse(raw) as Partial<RichClientProfile>) };
  } catch {
    return EMPTY_PROFILE;
  }
}

export function saveStoredProfile(p: RichClientProfile): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
}

// ─── Active check ─────────────────────────────────────────────────────────────

export function isProfileActive(p: RichClientProfile): boolean {
  return (
    p.risk_profile !== null ||
    p.envelopes.length > 0 ||
    p.esg !== "indifferent" ||
    p.objectif !== null ||
    p.income_need !== null ||
    p.versements !== null ||
    p.age !== null ||
    p.horizon_years !== null ||
    p.tmi !== null ||
    p.exclusions.length > 0 ||
    p.geographies.length > 0 ||
    p.asset_classes.length > 0 ||
    p.experience !== null ||
    p.reaction_baisse !== null ||
    p.management !== null ||
    p.max_ter !== null ||
    p.no_entry_fee ||
    p.insurers.length > 0 ||
    p.goals.length > 0
  );
}

// ─── Capacité à supporter le risque ──────────────────────────────────────────

// Horizon de placement → PLAFOND SRI de CAPACITÉ. Distinct de la tolérance (risk_profile) :
// un horizon court limite la capacité à supporter le risque quelle que soit l'appétence.
// On combine ensuite les deux plafonds par min() (le plus contraignant gagne). Reste
// « SRI seul » : aucune borne de volatilité/drawdown ajoutée. null = pas de plafond.
export function horizonSriCap(h: number): number | null {
  if (h <= 3) return 2;
  if (h <= 5) return 4;
  if (h <= 10) return 6;
  return null;
}

