// ─── Validation / nettoyage de la sortie LLM (profil client) ─────────────────
// Pendant du sanitizeParsedFilters de claude.ts, appliqué au profil client
// enrichi (RichClientProfile). Le modèle renvoie du JSON libre : sans garde-fou,
// une clé hallucinée ou une valeur d'enum invalide (« risk_profile:"turbo" »,
// « age:900 ») arriverait telle quelle dans le formulaire du CGP. On ne garde
// donc QUE les champs connus, les valeurs d'enum autorisées, et les nombres dans
// des bornes plausibles. Tout le reste est écarté (jamais clampé — une valeur
// aberrante trahit une mauvaise interprétation). Fonction PURE : testable sans
// appeler le modèle.

import {
  type RichClientProfile,
  type ClientGoal,
  type GoalPriority,
  emptyGoal,
  PROFILE_NUM_BOUNDS,
  GOAL_NUM_BOUNDS,
} from "./clientProfile";

// ─── Schéma partagé du prompt ────────────────────────────────────────────────
// Le JSON attendu et les règles de mapping vivent ICI, à côté de la validation
// qui les fait respecter : deux routes extraient un profil client (dépôt de
// documents, demande en langage naturel de l'atelier Portefeuille), et deux
// copies du même schéma auraient dérivé dès le premier champ ajouté.

/** Objet JSON attendu du modèle pour un profil client. */
export const PROFILE_JSON_SCHEMA = `{
  "age": number,
  "amount_eur": number,
  "monthly_eur": number,
  "spread_months": number,
  "versements": "non" | "mensuel" | "trimestriel" | "annuel",
  "horizon_years": number,
  "objectif": "capitalisation" | "revenus" | "retraite" | "transmission" | "defiscalisation",
  "income_need": "non" | "ponctuel" | "regulier",
  "experience": "novice" | "informe" | "experimente",
  "risk_profile": "prudent" | "modere" | "equilibre" | "dynamique" | "offensif",
  "perte_max": "5" | "10" | "20" | "30" | "illimitee",
  "reaction_baisse": "vendre" | "conserver" | "renforcer",
  "envelopes": ["PEA","PEA-PME","PER","AV-FR","AV-LUX","CTO"],
  "esg": "indifferent" | "art8" | "art9" | "labelise",
  "exclusions": ["tabac","armes","fossiles","jeux","alcool"],
  "geographies": ["monde","europe","zone_euro","amerique_nord","emergents","asie","france"],
  "tmi": "0" | "11" | "30" | "41" | "45",
  "asset_classes": ["actions","obligations","scpi","private_equity","monetaire","multi_actifs"],
  "management": "actif" | "passif",
  "max_ter": number,
  "no_entry_fee": boolean,
  "goals": [{ "label": string, "target_eur": number, "horizon_years": number, "initial_eur": number, "monthly_eur": number, "priority": "vital" | "important" | "souhaitable" }]
}`;

/** Règles de mapping (vocabulaire métier → valeurs du schéma). */
export const PROFILE_MAPPING_RULES = `- SRRI/SRI 1-2 → prudent, 3 → modéré, 3-4 → équilibré, 4-5 → dynamique, 6-7 → offensif
- "prudent", "défensif", "sécurisé", "sans risque", "averse au risque", "aversion au risque", "ne veut pas prendre de risque", "veut de la sécurité", "préserver le capital" → prudent
- "modéré", "modéré-prudent" → modere
- "équilibré", "balanced" → equilibre
- "dynamique", "croissance" → dynamique
- "offensif", "agressif", "performance" → offensif
- "retraite", "PER", "préparation retraite" → objectif retraite + enveloppe PER
- "revenus", "rente", "dividendes", "distribution" → objectif revenus
- "transmission", "succession", "donation" → objectif transmission
- "défiscalisation", "IR", "réduction impôts" → objectif defiscalisation
- "capitalisation", "croissance", "valorisation" → objectif capitalisation
- "assurance-vie", "AV", "contrat" → enveloppe AV-FR (si mention France/française) ou AV-LUX (si Luxembourg)
- "PEA" → enveloppe PEA ; "CTO", "compte-titres" → enveloppe CTO
- esg : UNIQUEMENT sur demande explicite d'investissement responsable — "ESG", "ISR", "SFDR", "article 8" → esg art8 ; "article 9", "fonds à impact" → esg art9 ; "labellisé", "label ISR/Greenfin/Finansol", "fonds solidaire" → esg labelise. Les mots "durable", "responsable", "vert" employés seuls (patrimoine durable, investisseur responsable…) ne suffisent PAS : esg indifferent
- "fossiles", "charbon", "pétrole", "hydrocarbures" → exclusions fossiles ; "armes", "défense", "armement" → exclusions armes ; "tabac", "cigarettes" → exclusions tabac ; "jeux", "casino", "paris" → exclusions jeux ; "alcool", "spiritueux" → exclusions alcool
- TMI 30% → tmi "30", 41% → "41", 45% → "45", 11% → "11", non imposable → "0"
- Horizon 1-3 ans → 2, 3-7 → 5, 8-12 → 10, 13-18 → 15, >18 → 20 ; "court terme" → 2, "moyen terme" → 7, "long terme" → 15
- "SCPI" → asset_classes "scpi" ; "private equity", "non coté", "PE", "capital investissement" → "private_equity" ; "obligations", "obligataire", "taux" → "obligations" ; "actions", "equity", "boursier" → "actions" ; "monétaire", "liquidités", "cash" → "monetaire" ; "multi-actifs", "diversifié", "flexible" → "multi_actifs"
- Zones géographiques (geographies) : "monde"/"international"/"MSCI World"/"ACWI" → "monde" ; "Europe"/"STOXX" → "europe" ; "zone euro"/"Euro Stoxx" → "zone_euro" ; "USA"/"États-Unis"/"Amérique du Nord"/"S&P 500"/"Nasdaq" → "amerique_nord" ; "émergents"/"emerging"/"MSCI EM" → "emergents" ; "Asie"/"Japon"/"Chine"/"Pacifique" → "asie" ; "France"/"CAC 40" → "france"
- Style de gestion (management) : "gestion active"/"stock-picking"/"conviction" → "actif" ; "gestion passive"/"indicielle"/"ETF"/"réplication"/"low cost" → "passif"
- Frais courants max (max_ter) : "frais courants max X%"/"TER < X%"/"pas plus de X% de frais" → max_ter X ; "sans frais d'entrée"/"no load"/"zéro droit d'entrée" → no_entry_fee true
- Besoin de revenus (income_need) : "pas besoin de revenus"/"capitalisation" → "non" ; "revenus ponctuels"/"retraits occasionnels" → "ponctuel" ; "revenus réguliers"/"complément de revenu"/"rente" → "regulier"
- Expérience (experience) : "débutant"/"première fois"/"peu d'expérience" → "novice" ; "connaît les marchés"/"quelques placements" → "informe" ; "investisseur averti"/"expérimenté"/"trader" → "experimente"
- Réaction à une baisse (reaction_baisse) : "vend"/"panique"/"sort du marché" → "vendre" ; "attend"/"conserve"/"ne bouge pas" → "conserver" ; "rachète"/"renforce"/"achète la baisse" → "renforcer"
- Versements programmés (versements) : "versement unique"/"apport initial seul" → "non" ; "mensuels"/"tous les mois" → "mensuel" ; "trimestriels" → "trimestriel" ; "annuels" → "annuel"
- Âge (age) et montant à investir (amount_eur) : extraire les valeurs chiffrées explicites du client
- Versement mensuel prévu (monthly_eur) : « 500 € par mois », « épargne 300 €/mois » → le montant seul, en euros
- Étalement du versement initial (spread_months) : « étalé sur 10 mois », « investissement progressif sur 6 mois », « lissé sur un an » → la durée en mois
- Projets chiffrés (goals) : chaque PROJET du client avec un montant cible et/ou un horizon (« apport immobilier de 80 000 € dans 5 ans », « études des enfants », « préparer sa retraite avec 500 €/mois ») → un objet dans goals avec label, target_eur, horizon_years, et si connus initial_eur (capital déjà affecté) et monthly_eur (épargne mensuelle). priority "vital" si l'échec n'est pas acceptable, "important" par défaut, "souhaitable" si secondaire.`;

// Vocabulaires EXACTS de RichClientProfile (cf. clientProfile.ts). Toute valeur
// hors de ces ensembles est écartée.
const SCALAR_ENUMS = {
  risk_profile: ["prudent", "modere", "equilibre", "dynamique", "offensif"],
  esg: ["indifferent", "art8", "art9", "labelise"],
  objectif: ["capitalisation", "revenus", "retraite", "transmission", "defiscalisation"],
  tmi: ["0", "11", "30", "41", "45"],
  perte_max: ["5", "10", "20", "30", "illimitee"],
  experience: ["novice", "informe", "experimente"],
  management: ["actif", "passif"],
  income_need: ["non", "ponctuel", "regulier"],
  reaction_baisse: ["vendre", "conserver", "renforcer"],
  versements: ["non", "mensuel", "trimestriel", "annuel"],
} as const;

// Tableaux : sous-ensembles d'ensembles autorisés.
const ARRAY_ENUMS = {
  envelopes: ["PEA", "PEA-PME", "PER", "AV-FR", "AV-LUX", "CTO"],
  exclusions: ["tabac", "armes", "fossiles", "jeux", "alcool"],
  geographies: ["monde", "europe", "zone_euro", "amerique_nord", "emergents", "asie", "france"],
  asset_classes: ["actions", "obligations", "scpi", "private_equity", "monetaire", "multi_actifs"],
} as const;

// Les bornes de plausibilité vivent dans `clientProfile` : le formulaire du CGP
// et l'extraction IA doivent écarter les mêmes valeurs, sinon le même champ a
// deux standards selon la main qui l'a rempli.
const NUM_BOUNDS = PROFILE_NUM_BOUNDS;

const GOAL_PRIORITIES = ["vital", "important", "souhaitable"] as const;
const GOAL_TARGET_BOUNDS = GOAL_NUM_BOUNDS.target_eur;
const GOAL_HORIZON_BOUNDS = GOAL_NUM_BOUNDS.horizon_years;

function cleanNum(v: unknown, [lo, hi]: [number, number]): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) : NaN;
  return Number.isFinite(n) && n >= lo && n <= hi ? n : undefined;
}

function cleanScalarEnum(v: unknown, allowed: readonly string[]): string | undefined {
  return typeof v === "string" && allowed.includes(v) ? v : undefined;
}

function cleanEnumArray(v: unknown, allowed: readonly string[]): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const set = new Set(allowed);
  // Dédoublonné (agrégation multi-docs) tout en gardant l'ordre d'apparition.
  const kept = [...new Set(v.filter((x): x is string => typeof x === "string" && set.has(x)))];
  return kept.length ? kept : undefined;
}

// Valide un projet (goal) brut. `i` sert à générer un id DÉTERMINISTE (pas de
// Date.now()/Math.random() : la sortie doit être stable et testable). On ne garde
// un projet que s'il porte au moins un champ signifiant (label non vide OU montant
// cible) — sinon c'est du bruit du modèle.
function cleanGoal(v: unknown, i: number): ClientGoal | undefined {
  if (!v || typeof v !== "object") return undefined;
  const r = v as Record<string, unknown>;
  const g = emptyGoal(`imported-g${i}`);

  if (typeof r.label === "string" && r.label.trim()) g.label = r.label.trim().slice(0, 120);
  const target = cleanNum(r.target_eur, GOAL_TARGET_BOUNDS);
  if (target !== undefined) g.target_eur = target;
  const horizon = cleanNum(r.horizon_years, GOAL_HORIZON_BOUNDS);
  if (horizon !== undefined) g.horizon_years = horizon;
  const initial = cleanNum(r.initial_eur, GOAL_TARGET_BOUNDS);
  if (initial !== undefined) g.initial_eur = initial;
  const monthly = cleanNum(r.monthly_eur, GOAL_TARGET_BOUNDS);
  if (monthly !== undefined) g.monthly_eur = monthly;
  const priority = cleanScalarEnum(r.priority, GOAL_PRIORITIES);
  if (priority) g.priority = priority as GoalPriority;

  // Champ signifiant requis : un label vide ET aucun montant cible = à jeter.
  if (!g.label && g.target_eur === null) return undefined;
  return g;
}

/**
 * Filtre la sortie brute du LLM : ne conserve que les champs RichClientProfile
 * connus, avec des valeurs valides. Retourne un objet PARTIEL (uniquement les
 * champs détectés valides) — l'appelant le fusionne dans le profil existant.
 * Fonction pure (testable sans appeler le modèle).
 */
export function sanitizeClientProfile(raw: unknown): Partial<RichClientProfile> {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  const out: Partial<RichClientProfile> = {};

  // Enums scalaires
  for (const [key, allowed] of Object.entries(SCALAR_ENUMS)) {
    const v = cleanScalarEnum(r[key], allowed);
    if (v !== undefined) (out as Record<string, unknown>)[key] = v;
  }

  // Enums tableaux (sous-ensembles autorisés, dédoublonnés)
  for (const [key, allowed] of Object.entries(ARRAY_ENUMS)) {
    const v = cleanEnumArray(r[key], allowed);
    if (v) (out as Record<string, unknown>)[key] = v;
  }

  // Nombres bornés
  for (const key of Object.keys(NUM_BOUNDS)) {
    const v = cleanNum(r[key], NUM_BOUNDS[key]);
    if (v !== undefined) (out as Record<string, unknown>)[key] = v;
  }

  // Booléen
  if (r.no_entry_fee === true) out.no_entry_fee = true;

  // Projets chiffrés (goals) : ids déterministes par index, projets vides ignorés.
  if (Array.isArray(r.goals)) {
    const goals: ClientGoal[] = [];
    r.goals.forEach((raw, i) => {
      const g = cleanGoal(raw, i);
      if (g) goals.push(g);
    });
    if (goals.length) out.goals = goals;
  }

  return out;
}
