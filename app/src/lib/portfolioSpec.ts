// Cahier des charges d'un PORTEFEUILLE, indépendant du client.
//
// L'atelier partait du principe qu'on construit toujours POUR quelqu'un : le
// profil client portait l'univers, le risque, les frais, la durabilité, et les
// réglages du conseiller se résumaient à quatre champs. Or beaucoup de CGP
// construisent d'abord un portefeuille MODÈLE (une gamme, une allocation type
// qu'ils logeront ensuite chez plusieurs clients), sans dossier client en face.
// D'où cet objet : tout ce qui décrit le portefeuille lui-même, à parité avec le
// profil client, utilisable seul.
//
// Règle de préséance, valable partout : un réglage RENSEIGNÉ ici prime sur le
// profil client ; laissé vide, il hérite du profil. Jamais l'inverse — le
// conseiller a le dernier mot sur ce qu'il construit.
//
// Module PUR (types, bornes, validation, résumé) : aucun accès réseau ni
// stockage, testable sans monter l'atelier.

import type { AllocationMethod, AssetClass } from "./optimizer";

export type SpecEsg = "indifferent" | "art8" | "art9" | "labelise";
export type ManagementStyle = "actif" | "passif";

/** Classes d'actifs pilotables par le conseiller, dans l'ordre d'affichage. */
export const SPEC_CLASSES: { key: AssetClass; label: string }[] = [
  { key: "actions", label: "Actions" },
  { key: "obligations", label: "Obligations" },
  { key: "monetaire", label: "Monétaire" },
  { key: "diversifie", label: "Diversifié" },
  { key: "immobilier", label: "Immobilier" },
  { key: "alternatif", label: "Alternatif" },
  { key: "fonds_euros", label: "Fonds euros" },
];

/** Zones géographiques à couvrir (vocabulaire GEO_TO_REGIONS). */
export const SPEC_GEO_ZONES: { key: string; label: string }[] = [
  { key: "monde", label: "Monde" },
  { key: "europe", label: "Europe" },
  { key: "zone_euro", label: "Zone euro" },
  { key: "amerique_nord", label: "Amérique du Nord" },
  { key: "emergents", label: "Émergents" },
  { key: "asie", label: "Asie" },
  { key: "france", label: "France" },
];

export const SPEC_EXCLUSIONS: { key: string; label: string }[] = [
  { key: "tabac", label: "Tabac" },
  { key: "armes", label: "Armes" },
  { key: "fossiles", label: "Fossiles" },
  { key: "jeux", label: "Jeux" },
  { key: "alcool", label: "Alcool" },
];

export interface PortfolioSpec {
  // ── Univers : où le portefeuille peut être logé ────────────────────────────
  /** Assureurs retenus. Vide = tout l'investissable (univers libre). */
  insurers: string[];
  /** Contrats retenus, clés « Assureur::Contrat ». Vide = tous ceux des assureurs. */
  contracts: string[];

  // ── Structure ──────────────────────────────────────────────────────────────
  // `null` = RIEN N'A ÉTÉ DIT : le moteur décide (cf. DEFAULT_CONSTRAINTS).
  // Ces trois champs portaient 4, 7 et 25 dès l'écran vierge — trois réponses
  // que personne n'avait données, affichées comme si le conseiller les avait
  // saisies. Un champ vide dit la vérité : on ne sait pas, et le moteur fera au
  // mieux.
  /** Nombre minimum de supports (2 à 10). null = au moteur d'en décider. */
  minAssets: number | null;
  /** Nombre maximum de supports (minAssets à 12). null = au moteur d'en décider. */
  maxAssets: number | null;
  /** Poids maximum d'un support, en % (10 à 100). null = au moteur d'en décider. */
  maxPerFund: number | null;

  // ── Répartition ────────────────────────────────────────────────────────────
  /** Répartition cible par classe, en %. Vide = déduite du profil client. */
  classTargets: Partial<Record<AssetClass, number>>;
  /** Bandes dures min/max par classe, en %. */
  classBands: Partial<Record<AssetClass, { min?: number; max?: number }>>;
  /** Zones que la sélection doit représenter. */
  geoTargets: string[];

  // ── Risque et horizon ──────────────────────────────────────────────────────
  /** Plafond de SRI. null = déduit du profil client. */
  sriMax: number | null;
  /** Horizon du portefeuille, en années. null = celui du profil client. */
  horizonYears: number | null;

  // ── Filtres de sélection ───────────────────────────────────────────────────
  /** Frais courants maximum, en %. null = celui du profil client. */
  terMax: number | null;
  /** Exigence de durabilité. null = celle du profil client. */
  esg: SpecEsg | null;
  /** Exclusions sectorielles. Vide = celles du profil client. */
  exclusions: string[];
  /** Styles de gestion admis. Vide = pas de contrainte. */
  managementStyles: ManagementStyle[];
  /** Privilégier les parts couvertes en euro (tilt doux). */
  preferHedged: boolean;

  // ── Moteur ─────────────────────────────────────────────────────────────────
  method: AllocationMethod;
  /** À adéquation égale, préférer le fonds le mieux rémunéré pour le cabinet. */
  retroTilt: boolean;
}

export const EMPTY_SPEC: PortfolioSpec = {
  insurers: [],
  contracts: [],
  minAssets: null,
  maxAssets: null,
  maxPerFund: null,
  classTargets: {},
  classBands: {},
  geoTargets: [],
  sriMax: null,
  horizonYears: null,
  terMax: null,
  esg: null,
  exclusions: [],
  managementStyles: [],
  preferHedged: false,
  method: "sharpe",
  retroTilt: false,
};

/**
 * Horizon retenu par défaut quand ni le portefeuille ni le profil ne le disent.
 * Huit ans : au-delà du plancher de capacité (3 ans) et sous le seuil où
 * l'inclinaison vers la croissance se déclenche (12 ans), donc neutre.
 */
export const HORIZON_PAR_DEFAUT = 8;

/**
 * Horizon effectif d'une construction. Source unique : la projection affichée et
 * l'inclinaison de la répartition doivent lire la MÊME valeur, sinon le CGP voit
 * une courbe à N ans construite pour un autre horizon.
 *
 * Ordre : ce qui est posé sur le PORTEFEUILLE prime, le vide hérite du profil
 * client — c'est la règle générale de l'atelier. Une phrase
 * du type « 200 k€ sur 12 ans » ne renseigne que le profil : elle pilote donc
 * bien la projection tant que le conseiller n'a pas réglé l'horizon à la main.
 *
 * Pure → testable hors React, contrairement à l'expression qu'elle remplace.
 */
export function horizonEffectif(
  specHorizon: number | null | undefined,
  profilHorizon: number | null | undefined,
): number {
  return specHorizon ?? profilHorizon ?? HORIZON_PAR_DEFAUT;
}

// ─── Bornes ───────────────────────────────────────────────────────────────────
// Mêmes règles que le profil client : une valeur hors bornes est ÉCARTÉE, jamais
// ramenée dans l'intervalle. Un champ vide vaut mieux qu'un champ faux.

const SPEC_NUM_BOUNDS: Record<string, [number, number]> = {
  minAssets: [2, 10],
  maxAssets: [2, 12],
  maxPerFund: [10, 100],
  sriMax: [1, 7],
  horizonYears: [1, 40],
  terMax: [0, 10],
};

const VALID_CLASSES = new Set<string>(SPEC_CLASSES.map((c) => c.key));
const VALID_ZONES = new Set<string>(SPEC_GEO_ZONES.map((z) => z.key));
const VALID_EXCLUSIONS = new Set<string>(SPEC_EXCLUSIONS.map((e) => e.key));
const VALID_ESG = new Set<string>(["indifferent", "art8", "art9", "labelise"]);
const VALID_STYLES = new Set<string>(["actif", "passif"]);

function num(v: unknown, field: string): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) : NaN;
  if (!Number.isFinite(n)) return undefined;
  const [lo, hi] = SPEC_NUM_BOUNDS[field];
  return n >= lo && n <= hi ? n : undefined;
}

function strList(v: unknown, allowed: Set<string>): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const kept = [...new Set(v.filter((x): x is string => typeof x === "string" && allowed.has(x)))];
  return kept.length ? kept : undefined;
}

/** Noms libres (assureurs, contrats) : bornés en longueur et en nombre, jamais
 *  interprétés ici — la résolution vers le référentiel se fait à l'affichage. */
function nameList(v: unknown, max = 6): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const kept = [
    ...new Set(
      v
        .filter((x): x is string => typeof x === "string")
        .map((s) => s.trim())
        .filter((s) => s.length >= 2 && s.length <= 120),
    ),
  ].slice(0, max);
  return kept.length ? kept : undefined;
}

function pctMap(v: unknown): Partial<Record<AssetClass, number>> | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: Partial<Record<AssetClass, number>> = {};
  for (const [k, raw] of Object.entries(v as Record<string, unknown>)) {
    if (!VALID_CLASSES.has(k)) continue;
    const n = typeof raw === "number" ? raw : parseFloat(String(raw));
    if (Number.isFinite(n) && n > 0 && n <= 100) out[k as AssetClass] = n;
  }
  return Object.keys(out).length ? out : undefined;
}

function bandMap(
  v: unknown,
): Partial<Record<AssetClass, { min?: number; max?: number }>> | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: Partial<Record<AssetClass, { min?: number; max?: number }>> = {};
  for (const [k, raw] of Object.entries(v as Record<string, unknown>)) {
    if (!VALID_CLASSES.has(k) || !raw || typeof raw !== "object") continue;
    const r = raw as { min?: unknown; max?: unknown };
    const pick = (x: unknown): number | undefined => {
      const n = typeof x === "number" ? x : parseFloat(String(x));
      return Number.isFinite(n) && n >= 0 && n <= 100 ? n : undefined;
    };
    let min = pick(r.min);
    let max = pick(r.max);
    // Bornes incohérentes : on les écarte plutôt que d'en inventer une lecture.
    if (min != null && max != null && min > max) {
      min = undefined;
      max = undefined;
    }
    const band: { min?: number; max?: number } = {};
    if (min != null) band.min = min;
    if (max != null) band.max = max;
    if (band.min != null || band.max != null) out[k as AssetClass] = band;
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * Filtre la sortie brute du modèle pour la moitié « portefeuille » d'une
 * demande. Ne garde que des champs connus et des valeurs valides ; renvoie un
 * objet PARTIEL que l'appelant fusionne dans les réglages courants.
 *
 * Cohérence min/max : `maxAssets` est remonté au moins au niveau de `minAssets`
 * quand les deux sont fournis à l'envers (« entre 8 et 5 lignes »), sinon la
 * demande produirait un intervalle vide et le moteur refuserait de construire.
 */
export function sanitizePortfolioSpec(raw: unknown): Partial<PortfolioSpec> {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  const out: Partial<PortfolioSpec> = {};

  const insurers = nameList(r.insurers);
  if (insurers) out.insurers = insurers;
  const contracts = nameList(r.contracts);
  if (contracts) out.contracts = contracts;

  const minA = num(r.minAssets, "minAssets");
  const maxA = num(r.maxAssets, "maxAssets");
  if (minA !== undefined) out.minAssets = Math.round(minA);
  if (maxA !== undefined) out.maxAssets = Math.round(maxA);
  if (out.minAssets != null && out.maxAssets != null && out.maxAssets < out.minAssets) {
    out.maxAssets = out.minAssets;
  }
  const perFund = num(r.maxPerFund, "maxPerFund");
  if (perFund !== undefined) out.maxPerFund = Math.round(perFund);

  const targets = pctMap(r.classTargets);
  if (targets) out.classTargets = targets;
  const bands = bandMap(r.classBands);
  if (bands) out.classBands = bands;
  const zones = strList(r.geoTargets, VALID_ZONES);
  if (zones) out.geoTargets = zones;

  const sri = num(r.sriMax, "sriMax");
  if (sri !== undefined) out.sriMax = Math.round(sri);
  const horizon = num(r.horizonYears, "horizonYears");
  if (horizon !== undefined) out.horizonYears = Math.round(horizon);
  const ter = num(r.terMax, "terMax");
  if (ter !== undefined) out.terMax = ter;

  if (typeof r.esg === "string" && VALID_ESG.has(r.esg)) out.esg = r.esg as SpecEsg;
  const excl = strList(r.exclusions, VALID_EXCLUSIONS);
  if (excl) out.exclusions = excl;
  const styles = strList(r.managementStyles, VALID_STYLES);
  if (styles) out.managementStyles = styles as ManagementStyle[];

  if (r.preferHedged === true) out.preferHedged = true;
  if (r.method === "hrp" || r.method === "sharpe") out.method = r.method;
  if (r.retroTilt === true) out.retroTilt = true;

  return out;
}

// ─── État et résumé ───────────────────────────────────────────────────────────

/** true dès qu'un réglage s'écarte des valeurs par défaut. */
export function isSpecActive(s: PortfolioSpec): boolean {
  return (
    s.insurers.length > 0 ||
    s.contracts.length > 0 ||
    s.minAssets !== null ||
    s.maxAssets !== null ||
    s.maxPerFund !== null ||
    Object.keys(s.classTargets).length > 0 ||
    Object.keys(s.classBands).length > 0 ||
    s.geoTargets.length > 0 ||
    s.sriMax !== null ||
    s.horizonYears !== null ||
    s.terMax !== null ||
    s.esg !== null ||
    s.exclusions.length > 0 ||
    s.managementStyles.length > 0 ||
    s.preferHedged ||
    s.method !== EMPTY_SPEC.method ||
    s.retroTilt
  );
}

/** « Assureur::Contrat » → « Contrat ». */
export function contractShortLabel(key: string): string {
  return key.includes("::") ? (key.split("::")[1] ?? key) : key;
}

// ─── Résolution des noms libres vers le référentiel ──────────────────────────
// Une demande en langage naturel cite « chez Generali » ou « sur Himalia » : le
// modèle renvoie ces noms tels quels, il ne connaît pas les clés de la base. On
// les rattache ici au référentiel chargé par l'écran. Un nom qui ne correspond à
// rien est ABANDONNÉ : mieux vaut un univers libre qu'un contrat inventé.

const norm = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Noms d'assureurs → libellés exacts du référentiel (exact d'abord, puis inclusion). */
export function resolveInsurerNames(
  names: string[],
  options: { company: string }[],
): string[] {
  const out: string[] = [];
  for (const raw of names) {
    const q = norm(raw);
    if (!q) continue;
    const exact = options.find((o) => norm(o.company) === q);
    const hit = exact ?? options.find((o) => norm(o.company).includes(q) || q.includes(norm(o.company)));
    if (hit && !out.includes(hit.company)) out.push(hit.company);
  }
  return out;
}

/**
 * Noms de contrats → clés « Assureur::Contrat ». Bornés aux assureurs retenus
 * quand il y en a (un « Himalia » cité chez Generali ne doit pas ramener le
 * contrat homonyme d'un autre assureur).
 */
export function resolveContractNames(
  names: string[],
  options: { key: string; company: string; contract?: string }[],
  insurers: string[] = [],
): string[] {
  const scope = new Set(insurers.map(norm));
  const pool = scope.size ? options.filter((o) => scope.has(norm(o.company))) : options;
  const out: string[] = [];
  for (const raw of names) {
    const q = norm(raw);
    if (!q) continue;
    const label = (o: (typeof options)[number]) => norm(o.contract ?? contractShortLabel(o.key));
    const exact = pool.find((o) => label(o) === q || norm(o.key) === q);
    const hit = exact ?? pool.find((o) => label(o).includes(q));
    if (hit && !out.includes(hit.key)) out.push(hit.key);
  }
  return out;
}

// ─── Lien entrant : construire dans un contrat ───────────────────────────────
// La fiche d'un contrat ouvre l'atelier avec ce contrat déjà retenu dans
// l'univers. Même paramètre et même séparateur que le lien « Voir les supports »
// de la même fiche (`/recherche/resultat?contracts=`) : une clé « Assureur::Contrat »,
// plusieurs séparées par « ; ».

/**
 * Libellé du périmètre, tel qu'il figure sur le document remis au client : le contrat
 * et son assureur quand il n'y en a qu'un, sinon ce qui décrit honnêtement le
 * périmètre (annoncer un seul contrat pour une allocation puisée dans trois serait faux).
 */
export function libelleUnivers(contracts: string[], insurers: string[]): string {
  if (contracts.length === 1) {
    const [assureur, contrat] = contracts[0].split("::");
    return contrat ? `${contrat} (${assureur})` : contracts[0];
  }
  if (contracts.length > 1) return `${contracts.length} contrats`;
  if (insurers.length === 1) return insurers[0];
  if (insurers.length > 1) return `${insurers.length} assureurs`;
  return "Univers libre";
}

/** Adresse de l'atelier Portefeuille, univers restreint à ce contrat. */
export function construireDansContratHref(key: string): string {
  return `/portefeuille?${new URLSearchParams({ contracts: key })}`;
}

/** Clés de contrat portées par l'adresse (`?contracts=`), dédoublonnées. */
export function contractsFromQuery(search: string): string[] {
  const raw = new URLSearchParams(search).get("contracts") ?? "";
  const keys = raw.split(";").map((s) => s.trim()).filter((k) => k.includes("::"));
  return [...new Set(keys)];
}
