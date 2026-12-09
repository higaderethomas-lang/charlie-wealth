// ─── Sérialisation des filtres screener ⇄ URL ────────────────────────────────
// `buildParams` : ParsedFilters → URLSearchParams (requête /api/funds + URL
// partageable). `filtersFromParams` : l'inverse, pour hydrater le screener à
// l'arrivée (page Profil client, lien partagé, enveloppe/assureur depuis
// l'accueil). Les deux partagent les MÊMES noms de clés → round-trip garanti.

import type { ParsedFilters } from "./types";
import { asExactIsin } from "./search";
import { colonneCanonique } from "./fundCriteria";

// Colonnes triables exposées par /api/funds (la route lit cette liste).
// Source unique partagée : le parsing NLP (sort_intent) ne peut viser qu'une de ces
// colonnes, et la route retombe sur "data_completeness" pour toute valeur hors liste.
export const SORTABLE_COLUMNS = [
  "performance_3y", "performance_1y", "performance_5y", "ter", "ongoing_charges",
  "aum_eur", "sharpe_1y", "sharpe_3y", "volatility_1y", "volatility_3y", "max_drawdown_3y",
  "morningstar_rating", "track_record_years", "data_completeness",
  "retrocession_cgp", "entry_fee_max", "alpha_3y",
] as const;

// Tri par défaut du screener (qualité/complétude des données décroissante).
export const DEFAULT_SORT = { sort_by: "data_completeness", sort_dir: "desc" } as const;

// ─── Vocabulaire fermé des filtres ──────────────────────────────────────────
// SOURCE UNIQUE des valeurs d'énumération acceptées. Deux chemins écrivent dans
// les mêmes filtres et doivent donc lire la même liste :
//   • le chemin LLM (lib/claude.ts → sanitizeParsedFilters), qui a toujours
//     filtré contre ces listes ;
//   • le chemin HTTP direct (/api/funds?exclude_sector=…&labels=…).
//
// L'enjeu n'est pas cosmétique : trois de ces valeurs sont interpolées TELLES
// QUELLES dans une expression PostgREST `or=` (sector.not.in.(…),
// region_normalized.not.in.(…), labels.cs.["…"]). Une valeur arbitraire y
// injecterait ses propres conditions — de quoi neutraliser un filtre ou se servir
// du nombre de résultats comme oracle sur des colonnes non exposées. Ce n'est pas
// une injection SQL (PostgREST paramètre les valeurs), mais la grammaire `or=`
// suffisait à fausser la requête. Filtrer À LA SOURCE ferme la classe entière.
export const ENUMS = {
  envelopes: ["PEA", "PEA-PME", "PER", "AV-FR", "AV-LUX", "CTO"],
  universe: ["opcvm", "etf", "scpi", "fonds_euros", "fps", "action", "crypto", "structuré", "fcpr", "fcpi", "fip", "fpci"],
  asset_class: ["action", "obligation", "diversifie", "monetaire", "immobilier", "matieres_premieres", "alternatif", "fonds_euros"],
  allocation_profile: ["prudent", "equilibre", "dynamique", "flexible"],
  region: ["world", "europe", "eurozone", "usa", "france", "emerging", "japan", "asia", "china", "uk", "germany", "switzerland", "india", "brazil"],
  sector: ["Technologie", "Santé", "Finance", "Consommation", "Industrie", "Énergie", "Immobilier", "Environnement", "Communication", "Matériaux", "Infrastructure", "Services publics"],
  management_style: ["passif", "actif", "smart_beta", "alternatif"],
} as const;

// Labels officiels de durabilité (DDA). Distincts de SFDR (auto-déclaratif) :
// « labellisé ISR/Greenfin/Finansol » → labels ; « ESG / durable » → sfdr.
export const LABELS = ["isr", "greenfin", "finansol"] as const;

/**
 * Ne garde que les valeurs présentes dans `allowed`. À appeler sur TOUTE valeur
 * qui finira dans une expression de requête, avant interpolation.
 */
export function keepAllowed(values: string[], allowed: readonly string[]): string[] {
  const set = new Set<string>(allowed);
  return values.filter((v) => set.has(v));
}

// ─── Relâchement gracieux (0 résultat) ──────────────────────────────────────
// Ordre de DROP des filtres NON structurants (le moins structurant d'abord). Les
// filtres absents de cette liste ne sont JAMAIS relâchés : univers, classe d'actif,
// enveloppes, zone, exclusions, assureur/contrat, sfdr, sri_max (adéquation),
// recherche texte — ils définissent l'intention de fond, pas un confort.
// EXCEPTION `sector`, placé en TOUT DERNIER : structurant en principe, mais le NLP
// l'hallucine parfois depuis un terme de style/crédit (« value » → Consommation/
// Finance/…, « high yield » → Finance) ; plutôt qu'un écran vide, on le lâche en
// dernier recours (après tous les filtres de confort) avec bandeau « Secteur ».
export const RELAXABLE_ORDER = [
  // Le premier lâché, et le seul qui ne vienne pas du client : quand la phrase
  // demande un CLASSEMENT, on écarte les fonds dont la valeur du critère manque
  // ou vaut zéro là où zéro veut dire « non renseigné » (cf. `zeroEstUnTrou`).
  // Sans lui, « le fonds le moins cher » ouvrait sur cinquante cryptomonnaies,
  // livrets et OAT à « TER 0,0 % ». Relâchable en tout premier : si l'ensemble
  // demandé n'a aucune valeur sur ce critère, mieux vaut la liste non classée
  // avec le bandeau qui le dit qu'un écran vide.
  "sort_defined",
  "retrocession_min", "morningstar_min", "track_record_min", "aum_min",
  "labels", "allocation_profile", "beats_benchmark",
  "sharpe_3y_min", "sharpe_min", "vol_3y_max", "vol_max",
  "perf_5y_min", "perf_3y_min", "perf_1y_min", "drawdown_max", "ter_max",
  // « Marché large » se lâche juste avant `sector`, et pour la même raison : il
  // EST une contrainte sur le secteur (écarter les fonds thématiques). Plutôt
  // qu'un écran vide sur « ETF monde article 9 », on rend la liste thématique
  // comprise avec le bandeau qui le dit.
  "broad_market",
  "sector",
] as const;

// Nom lisible de CHAQUE critère du screener. Source unique : le bandeau de
// relâchement s'en sert pour dire ce qu'il a lâché, la console admin pour dire
// quels filtres les CGP activent. Une clé absente d'ici retombe sur son nom
// technique — c'est ainsi que la console affichait « sri_max » et
// « allocation_profile » à des humains.
const FILTER_LABELS: Record<string, string> = {
  // Critères relâchables (libellés du bandeau, inchangés).
  retrocession_min: "Rétrocession min", morningstar_min: "Note Morningstar",
  track_record_min: "Ancienneté min", aum_min: "Encours min",
  labels: "Labels durabilité", allocation_profile: "Profil d'allocation",
  beats_benchmark: "Bat son indice", sharpe_3y_min: "Sharpe 3 ans",
  sharpe_min: "Sharpe", vol_3y_max: "Volatilité 3 ans", vol_max: "Volatilité",
  perf_5y_min: "Perf 5 ans", perf_3y_min: "Perf 3 ans", perf_1y_min: "Perf 1 an",
  drawdown_max: "Perte max", ter_max: "Frais", sector: "Secteur",
  broad_market: "Marché large",
  sort_defined: "Critère de classement renseigné",
  // Critères structurants, jamais relâchés.
  search: "Recherche texte", isin: "ISIN",
  asset_class: "Classe d'actifs", universe: "Univers", region: "Zone",
  envelopes: "Enveloppe", insurer: "Assureur", contracts: "Contrat",
  management_style: "Style de gestion", gestionnaire_in: "Société de gestion",
  manager_search: "Recherche société de gestion",
  currency: "Devise", sfdr: "SFDR", sri_min: "SRI min", sri_max: "SRI max",
  no_entry_fee: "Sans frais d'entrée", has_kid: "Avec DICI",
  tax_scheme: "Dispositif fiscal", target_maturity: "Fonds à échéance",
  maturity_year_min: "Échéance à partir de", maturity_year_max: "Échéance jusqu'à",
  exclude_sector: "Secteurs exclus", exclude_region: "Zones exclues",
  sort_by: "Tri",
};

/** Nom lisible d'un critère. Retombe sur la clé technique si elle est inconnue. */
export function filterLabel(key: string): string {
  return FILTER_LABELS[key] ?? key;
}

export function relaxLabel(key: string): string {
  return filterLabel(key);
}

// Filtres relâchables PRÉSENTS dans la requête, dans l'ordre de drop. `active` mappe
// chaque clé relâchable à sa présence (true = filtre posé). Fonction pure (testable).
export function relaxationOrder(active: Record<string, boolean>): string[] {
  return (RELAXABLE_ORDER as readonly string[]).filter((k) => active[k]);
}

// Intention de tri (NLP) → couple (sort_by, sort_dir). null si aucune intention
// valide. Le tri explicite par colonne (clic UI) reste prioritaire en amont.
export function sortFromIntent(
  f: ParsedFilters,
): { sort_by: string; sort_dir: "asc" | "desc" } | null {
  const si = f.sort_intent;
  if (!si || typeof si.field !== "string") return null;
  if (!(SORTABLE_COLUMNS as readonly string[]).includes(si.field)) return null;
  const dir = si.dir === "asc" ? "asc" : "desc";
  // Ramenée à la colonne que le registre propose : deux colonnes disent les
  // frais, une seule est celle que l'écran affiche et sait cocher (cf.
  // `colonneCanonique`).
  return { sort_by: colonneCanonique(si.field), sort_dir: dir };
}

export function buildParams(
  f: ParsedFilters,
  page: number,
  sortBy: string,
  sortDir: string,
): URLSearchParams {
  const sp = new URLSearchParams();
  if (f.sfdr?.length)               sp.set("sfdr",              f.sfdr.join(","));
  if (f.sri_min        != null)      sp.set("sri_min",           String(f.sri_min));
  if (f.sri_max        != null)      sp.set("sri_max",           String(f.sri_max));
  if (f.ter_max        != null)      sp.set("ter_max",           String(f.ter_max));
  if (f.perf_1y_min    != null)      sp.set("perf_1y_min",       String(f.perf_1y_min));
  if (f.perf_3y_min    != null)      sp.set("perf_3y_min",       String(f.perf_3y_min));
  if (f.perf_5y_min    != null)      sp.set("perf_5y_min",       String(f.perf_5y_min));
  if (f.vol_max        != null)      sp.set("vol_max",           String(f.vol_max));
  if (f.vol_3y_max     != null)      sp.set("vol_3y_max",        String(f.vol_3y_max));
  if (f.sharpe_min     != null)      sp.set("sharpe_min",        String(f.sharpe_min));
  if (f.sharpe_3y_min  != null)      sp.set("sharpe_3y_min",     String(f.sharpe_3y_min));
  if (f.drawdown_max   != null)      sp.set("drawdown_max",      String(f.drawdown_max));
  if (f.no_entry_fee)                sp.set("no_entry_fee",      "true");
  if (f.aum_min        != null)      sp.set("aum_min",           String(f.aum_min));
  if (f.track_record_min != null)    sp.set("track_record_min",  String(f.track_record_min));
  if (f.morningstar_min  != null)    sp.set("morningstar_min",   String(f.morningstar_min));
  if (f.retrocession_min != null)    sp.set("retrocession_min",  String(f.retrocession_min));
  if (f.envelopes?.length)           sp.set("envelopes",         f.envelopes.join(","));
  if (f.universe?.length)            sp.set("universe",          f.universe.join(","));
  if (f.tax_schemes?.length)         sp.set("tax_scheme",        f.tax_schemes.join(","));
  if (f.asset_class?.length)         sp.set("asset_class",       f.asset_class.join(","));
  if (f.allocation_profile?.length)  sp.set("allocation_profile",f.allocation_profile.join(","));
  if (f.insurers?.length)            sp.set("insurer",           f.insurers.join(","));
  if (f.contracts?.length)           sp.set("contracts",         f.contracts.join(","));
  if (f.gestionnaires?.length)       sp.set("gestionnaire_in",   f.gestionnaires.join(","));
  if (f.region?.length)              sp.set("region",            f.region.join(","));
  if (f.sector?.length)              sp.set("sector",            f.sector.join(","));
  if (f.exclude_sectors?.length)     sp.set("exclude_sector",    f.exclude_sectors.join(","));
  if (f.exclude_regions?.length)     sp.set("exclude_region",    f.exclude_regions.join(","));
  if (f.management_style?.length)    sp.set("management_style",  f.management_style.join(","));
  if (f.currency?.length)            sp.set("currency",          f.currency.join(","));
  if (f.manager_search)              sp.set("manager_search",    f.manager_search);
  if (f.free_text)                   sp.set("search",            f.free_text);
  if (f.has_kid)                     sp.set("has_kid",           "true");
  if (f.beats_benchmark)             sp.set("beats_benchmark",   "true");
  if (f.labels?.length)              sp.set("labels",            f.labels.join(","));
  if (f.broad_market)                sp.set("broad_market",      "true");
  if (f.target_maturity)             sp.set("target_maturity",   "true");
  if (f.maturity_year_min != null)   sp.set("maturity_year_min", String(f.maturity_year_min));
  if (f.maturity_year_max != null)   sp.set("maturity_year_max", String(f.maturity_year_max));
  // Préférences DOUCES (couloir fit, pas des filtres durs) → pref_*.
  if (f.prefs?.income)               sp.set("pref_income",       "true");
  if (f.prefs?.envelopes?.length)    sp.set("pref_envelopes",    f.prefs.envelopes.join(","));
  if (f.prefs?.novice)               sp.set("pref_novice",       "true");
  if (f.prefs?.small_ticket)         sp.set("pref_small_ticket", "true");
  sp.set("sort_by",  sortBy);
  sp.set("sort_dir", sortDir);
  sp.set("page",     String(page));
  // 20 par page : ce qui s'affiche d'un coup est ce qui
  // s'aspire d'un coup. La route plafonne de toute façon à PER_PAGE_MAX — cette
  // valeur ne fait que refléter le contrat côté client.
  sp.set("per_page", "20");
  return sp;
}

// Inverse de buildParams. Ne lit QUE les clés de filtre (ignore sort_by/page/
// per_page) → l'objet retourné est vide quand l'URL ne porte aucun filtre.
export function filtersFromParams(sp: URLSearchParams): ParsedFilters {
  const f: ParsedFilters = {};
  const list = (k: string) => { const v = sp.get(k); return v ? v.split(",").filter(Boolean) : undefined; };
  const num  = (k: string) => { const v = sp.get(k); return v != null && v !== "" ? Number(v) : undefined; };

  if (sp.has("sfdr")) f.sfdr = (list("sfdr") ?? []).map(Number).filter((n) => !Number.isNaN(n));
  const numKeys: [string, keyof ParsedFilters][] = [
    ["sri_min", "sri_min"], ["sri_max", "sri_max"], ["ter_max", "ter_max"],
    ["perf_1y_min", "perf_1y_min"], ["perf_3y_min", "perf_3y_min"], ["perf_5y_min", "perf_5y_min"],
    ["vol_max", "vol_max"], ["vol_3y_max", "vol_3y_max"], ["sharpe_min", "sharpe_min"],
    ["sharpe_3y_min", "sharpe_3y_min"], ["drawdown_max", "drawdown_max"], ["aum_min", "aum_min"],
    ["track_record_min", "track_record_min"], ["morningstar_min", "morningstar_min"],
    ["retrocession_min", "retrocession_min"],
    ["maturity_year_min", "maturity_year_min"], ["maturity_year_max", "maturity_year_max"],
  ];
  for (const [param, key] of numKeys) {
    const v = num(param);
    if (v != null && !Number.isNaN(v)) (f[key] as number) = v;
  }
  if (sp.get("no_entry_fee")    === "true") f.no_entry_fee    = true;
  if (sp.get("has_kid")         === "true") f.has_kid         = true;
  if (sp.get("beats_benchmark") === "true") f.beats_benchmark = true;
  if (sp.get("target_maturity") === "true") f.target_maturity = true;
  if (sp.get("broad_market")    === "true") f.broad_market    = true;

  const arrKeys: [string, keyof ParsedFilters][] = [
    ["envelopes", "envelopes"], ["universe", "universe"], ["tax_scheme", "tax_schemes"],
    ["asset_class", "asset_class"],
    ["allocation_profile", "allocation_profile"], ["insurer", "insurers"], ["contracts", "contracts"],
    ["gestionnaire_in", "gestionnaires"], ["region", "region"], ["sector", "sector"],
    ["exclude_sector", "exclude_sectors"], ["exclude_region", "exclude_regions"],
    ["management_style", "management_style"], ["currency", "currency"],
    ["labels", "labels"],
  ];
  for (const [param, key] of arrKeys) {
    const v = list(param);
    if (v?.length) (f[key] as string[]) = v;
  }
  if (sp.get("manager_search")) f.manager_search = sp.get("manager_search")!;
  if (sp.get("search"))         f.free_text      = sp.get("search")!;

  // Préférences douces (round-trip URL → UI). Vide si l'URL n'en porte aucune.
  const prefs: NonNullable<ParsedFilters["prefs"]> = {};
  if (sp.get("pref_income")       === "true") prefs.income = true;
  if (sp.get("pref_novice")       === "true") prefs.novice = true;
  if (sp.get("pref_small_ticket") === "true") prefs.small_ticket = true;
  const prefEnv = list("pref_envelopes");
  if (prefEnv?.length) prefs.envelopes = prefEnv;
  if (Object.keys(prefs).length) f.prefs = prefs;

  return f;
}

// ─── Filtre de référencement (assureur / contrat) ────────────────────────────
// Hérité de l'onglet Assurances vie : il borne l'univers à un assureur/contrat et
// doit SURVIVRE à chaque nouvelle recherche texte (sinon la requête repart sur tout
// le catalogue et le badge « Supports référencés chez… » disparaît). Ces deux
// helpers isolent la logique, réutilisée au montage et dans le handler de recherche.

// Nombre de filtres « durs » actifs (catégories contraintes) dans un ParsedFilters.
// Alimente le badge « Gérer mes filtres » de l'accueil, où l'on peut raisonner par
// filtres avant même d'écrire une requête.
//
// 🛑 LISTE BLANCHE, ET C'EST TOUT LE SUJET. Sur liste NOIRE (tout ce qui n'est pas
// `free_text`, `sort_intent` ou `prefs` compte pour un filtre), une clé inconnue compterait
// en silence : une clé obsolète restée dans un instantané de session ferait annoncer trois
// filtres au panneau en n'en montrant que deux, avec un « Effacer » sur des réglages qu'il
// n'affiche pas.
//
// Une clé nouvelle ne compte plus par défaut : elle compte quand on l'a rangée ici. Et
// `screenerParams.test.ts` garde l'invariant — aucune clé de `ParsedFilters` ne peut rester
// hors des deux listes, de sorte qu'on ne peut pas non plus oublier d'y ranger un vrai
// filtre (ce qui, à l'inverse, le rendrait invisible au badge).
export const FILTER_KEYS = [
  "sfdr", "sri_min", "sri_max", "ter_max",
  "perf_1y_min", "perf_3y_min", "perf_5y_min",
  "vol_max", "vol_3y_max", "sharpe_min", "sharpe_3y_min", "drawdown_max",
  "no_entry_fee", "aum_min", "track_record_min", "retrocession_min",
  "envelopes", "universe", "tax_schemes", "asset_class", "allocation_profile",
  "insurers", "contracts", "gestionnaires",
  "region", "sector", "exclude_sectors", "exclude_regions",
  "management_style", "currency", "morningstar_min", "manager_search",
  "has_kid", "beats_benchmark", "labels", "broad_market",
  "target_maturity", "maturity_year_min", "maturity_year_max",
] as const satisfies readonly (keyof ParsedFilters)[];

/** Ce qui vit dans `ParsedFilters` sans être un filtre : texte, tri, préférences douces. */
export const NON_FILTER_KEYS = [
  "free_text", "sort_intent", "prefs",
] as const satisfies readonly (keyof ParsedFilters)[];

/**
 * Les filtres que le panneau des six familles (`FilterFamilies`) ne sait PAS régler.
 *
 * 🛑 ILS SONT COMPTÉS PAR LE BADGE, ILS DOIVENT DONC ÊTRE MONTRÉS. Ce sont des
 * contraintes que seule la phrase produit : « peu exposé tech » → `exclude_sectors`,
 * « hors US » → `exclude_regions`, « fonds monétaire euro » → `currency`. Aucune case du
 * panneau ne les porte.
 *
 * L'écran de résultat reverse ce qu'il a compris au panneau de réglages : ces trois-là y
 * arrivent comme les autres, et sans traitement le panneau annoncerait « 4 filtres » en
 * n'en montrant que deux, avec un « Effacer » qui promettrait d'ôter des réglages
 * invisibles. L'écran de réglages les rend donc en puces effaçables,
 * au-dessus des familles — la règle de la charte : ce que la phrase a compris s'affiche
 * en Tag effaçables, jamais en filtre invisible.
 *
 * En puces et pas en familles : une famille de plus dirait deux fois la même chose pour
 * les filtres que le panneau porte déjà (principe 4). Ne sont montrés en puces que ceux
 * qu'aucune case ne peut dire.
 *
 * `screenerParams.test.ts` garde l'invariant en relisant `FilterFamilies` : un filtre
 * n'est jamais ni réglable au panneau, ni listé ici.
 */
export const CLES_HORS_PANNEAU = [
  "exclude_sectors", "exclude_regions", "currency",
] as const satisfies readonly (keyof ParsedFilters)[];

const FILTER_KEY_SET: ReadonlySet<string> = new Set(FILTER_KEYS);
const HORS_PANNEAU_SET: ReadonlySet<string> = new Set(CLES_HORS_PANNEAU);

/** Ce filtre n'est portable par aucune case du panneau : il doit se dire autrement. */
export function estHorsPanneau(key: string): boolean {
  return HORS_PANNEAU_SET.has(key);
}

export function countActiveFilters(f: ParsedFilters): number {
  let n = 0;
  for (const [k, v] of Object.entries(f)) {
    if (!FILTER_KEY_SET.has(k)) continue;
    if (Array.isArray(v)) { if (v.length > 0) n++; }
    else if (v != null && v !== "" && v !== false) n++;
  }
  return n;
}

// ─── Distribution du cabinet (filtre de référencement par défaut) ────────────
// La distribution du cabinet (assureurs partenaires) borne la recherche PAR
// DÉFAUT. Ces deux helpers PURS isolent les décisions, réutilisées par l'écran
// de recherche et testées isolément.

// Assureurs à superposer par défaut à la recherche, ou null si la distribution
// ne doit pas s'appliquer : cabinet non configuré, filtre de référencement déjà
// transmis par l'URL (onglet AV / lien partagé), recherche d'ISIN exact (on veut
// ce fonds précis, distribué ou non), ou opt-out « voir tout l'univers ».
export function defaultDistributionInsurers(opts: {
  partnerInsurers: string[];
  hasUrlReferencing: boolean;
  isIsinSearch: boolean;
  optedOut: boolean;
}): string[] | null {
  const { partnerInsurers, hasUrlReferencing, isIsinSearch, optedOut } = opts;
  if (partnerInsurers.length === 0) return null;
  if (hasUrlReferencing || isIsinSearch || optedOut) return null;
  return partnerInsurers;
}

// Le filtre de référencement actif correspond-il EXACTEMENT à la distribution du
// cabinet ? (aucun contrat ciblé, mêmes assureurs) → étiquetage « Distribution du
// cabinet » plutôt que « référencement » ponctuel.
export function matchesCabinetDistribution(
  refInsurers: string[],
  refContracts: string[],
  cabinetInsurers: string[],
): boolean {
  if (refContracts.length > 0) return false;
  if (refInsurers.length === 0 || cabinetInsurers.length === 0) return false;
  if (refInsurers.length !== cabinetInsurers.length) return false;
  return refInsurers.every((i) => cabinetInsurers.includes(i));
}

// URL de recherche texte préservant le filtre de référencement (assureur/contrat),
// pour que le périmètre et le badge survivent au rechargement et au partage.
export function searchUrlWithReferencing(rawQuery: string, ref: ParsedFilters): string {
  const sp = new URLSearchParams();
  sp.set("q", rawQuery);
  if (ref.insurers?.length)  sp.set("insurer",   ref.insurers.join(","));
  if (ref.contracts?.length) sp.set("contracts", ref.contracts.join(","));
  return `/recherche/resultat?${sp.toString()}`;
}

// Amorçage synchrone de l'écran de recherche au montage : décide les `filters` et
// l'état `parsing` initiaux à partir de la seule URL (jamais du cache de session,
// restauré côté client pour ne pas casser l'hydratation). Objectif : que le tout
// premier fetch parte déjà avec la bonne portée. Sans cet amorçage, le premier
// rendu partait avec des filtres vides → une requête screener par défaut (univers
// complet, tri complétude) redondante, la plus lourde et celle qui peut
// échouer de façon transitoire (500), aussitôt supplantée par la requête
// filtrée. `parsing: true` gèle le fetch le temps que l'analyse NLP livre les
// filtres compris (cas d'une requête texte non-ISIN).
export function computeInitialSearchState(
  initialQ: string,
  initialUrlFilters: ParsedFilters,
  hasUrlFilters: boolean,
): { filters: ParsedFilters; parsing: boolean } {
  // Filtres décidés en amont (enveloppe/assureur, lien partagé), avec ou sans texte.
  if (hasUrlFilters) {
    if (initialQ && !asExactIsin(initialQ)) return { filters: initialUrlFilters, parsing: true };
    if (initialQ) return { filters: { free_text: initialQ, ...initialUrlFilters }, parsing: false };
    return { filters: initialUrlFilters, parsing: false };
  }
  if (initialQ) {
    // ISIN exact : recherche ciblée sans NLP. Sinon : parse NLP en cours.
    if (asExactIsin(initialQ)) return { filters: { free_text: initialQ }, parsing: false };
    return { filters: {}, parsing: true };
  }
  return { filters: {}, parsing: false };
}
