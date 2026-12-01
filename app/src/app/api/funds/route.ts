import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { feeFracToPct, capitalize } from "@/lib/format";
import { asExactIsin, expandSearchAliases } from "@/lib/search";
import { relaxationOrder, relaxLabel, keepAllowed, ENUMS, LABELS } from "@/lib/screenerParams";
import { critereFondsParColonne } from "@/lib/fundCriteria";
import { rankByFit, SOFT_TOLERANCE, type FitContext } from "@/lib/fitScore";
import { dbFailure } from "@/lib/apiError";
import { baseSansFonds } from "@/lib/db/baseVide";
import type { Fund, ScreenerResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

// Plafond de pagination PROFONDE (anti-scraping). Le screener est en next/prev
// only : aucun parcours humain n'atteint des offsets profonds — un offset au-delà
// de ce plafond trahit une énumération automatisée de l'univers.
// Au-delà : page vide cohérente, sans interroger la base. Réglable par env.
//
// ⚠️ NE PAS descendre sous ~2 100 : le plus gros référencement (AXA France, 2 044
// supports) doit rester parcourable jusqu'au bout par un conseiller. Ce plafond
// compte en LIGNES, il est donc insensible à la taille de page.
const MAX_OFFSET = Number(process.env.DATA_MAX_OFFSET ?? 5000);

// Taille de page du screener (règle produit, contre l'extraction scriptée) : 20,
// car ce qui est visible d'un coup est ce qui part d'un coup. Le plafond compte
// autant que le défaut — un plafond à 100 rendrait la mesure cosmétique, il
// suffirait de passer `per_page=100`.
// Les appels internes légitimes (per_page=1 pour résoudre un ISIN, 6 pour
// l'autocomplétion) sont sous le plafond et ne bougent pas.
const PER_PAGE_DEFAULT = 20;
const PER_PAGE_MAX = 20;

// Set vide partagé : jeu de filtres relâchés par défaut (cas nominal, aucun relâchement).
const EMPTY_DISABLED: Set<string> = new Set();

// Taille du vivier re-classé par adéquation (couloir intention/profil). On récupère
// les CANDIDATE_CAP fonds les plus COMPLETS qualifiant les filtres, puis on les
// re-classe en TS par fit. Au-delà (rare sur une recherche ciblée), la pagination
// profonde retombe sur le tri completeness côté DB (cf. loadPage).
const CANDIDATE_CAP = 300;

// Planchers de complétude (data_completeness, 0-100). Base = garde-fou minimal de l'univers
// curé ; intent = relevé pour les tris par intention (ne pas mettre en avant un fonds vide
// qui ne « gagne » que sur le critère trié).
const BASE_MIN_COMPLETENESS = 50;
const INTENT_MIN_COMPLETENESS = 70;

// Vue enrichie : cgp + colonne `insurers` (tableau d'assureurs référençant le fonds).
const VIEW = "investissement_funds_cgp_ref";

const COLS = [
  "isin","name","product_type","asset_class_broad","asset_class","allocation_profile",
  "category_normalized","region_normalized","sector","management_style",
  "gestionnaire","ter","ongoing_charges","performance_1y","performance_3y",
  "performance_5y","volatility_1y","volatility_3y",
  "sharpe_1y","sharpe_3y","max_drawdown_1y","max_drawdown_3y","risk_score",
  "sfdr_article","labels","pea_eligible","pea_pme_eligible","per_eligible",
  "av_fr_eligible","av_lux_eligible","cto_eligible",
  "entry_fee_max","exit_fee_max","performance_fee","retrocession_cgp",
  "ucits_compliant","is_institutional","accessible_retail","hedged",
  "aum_eur","morningstar_rating","currency","inception_date",
  // Pas de `updated_at` dans la projection : il ne sert à RIEN côté serveur
  // (aucun tri, aucun filtre) et sortirait tel quel dans la réponse — la date de
  // dernière écriture de chaque fonds serait lisible dans l'onglet réseau.
  // `data_completeness` reste lu (rankByFit en fait son terme dominant) mais est
  // retiré de la réponse par `stripInternal` ci-dessous.
  "track_record_years","kid_url","data_completeness",
  "share_class_group_id","insurers","contracts","tickers",
  "benchmark_index","benchmark_variant","benchmark_is_category",
  "alpha_1y","alpha_3y","alpha_5y","maturity_year",
  "tax_scheme","tax_reduction_rate"
].join(",");

function p(sp: URLSearchParams, key: string) { return sp.get(key); }
function arr(v: string | null) { return v ? v.split(",").filter(Boolean) : []; }
function num(v: string | null) { const n = parseFloat(v ?? ""); return isNaN(n) ? undefined : n; }
function int(v: string | null) { const n = parseInt(v ?? "", 10); return isNaN(n) ? undefined : n; }

// Produits NON COTÉS (private equity) : fcpr/fcpi/fip/fpci. Contrairement aux
// OPCVM/ETF (dont on ne montre qu'un représentant par groupe de share-classes),
// chaque part d'un fonds de PE est un PRODUIT DISTINCT — minimum de souscription,
// frais, enveloppe éligible et parfois brand (Idinvest/Eurazeo) diffèrent d'une
// part à l'autre. Le CGP doit pouvoir les trouver nommément → on ne les collapse
// pas et on ne les masque pas sous le plancher de complétude. (fps/structuré
// restent hors de ce périmètre : produits volontairement écartés du catalogue
// retail, cf. migration 20260619150000.)
const NON_LISTED_TYPES = new Set(["fcpr", "fcpi", "fip", "fpci"]);
const isNonListed = (pt: string | null | undefined): boolean => !!pt && NON_LISTED_TYPES.has(pt);
// Prédicat PostgREST réutilisable (baseFilters + filet fuzzy).
const NON_LISTED_IN = "product_type.in.(fcpr,fcpi,fip,fpci)";

/**
 * Retire les champs INTERNES juste avant la réponse. Rien de ce qui décrit
 * l'état de notre base ne sort du produit : ni la complétude d'une fiche, ni la
 * date à laquelle nous l'avons écrite. Ces deux-là disent à un tiers la qualité
 * réelle de la base et à quelle vitesse elle bouge — même règle que pour
 * `/api/health`, dont le détail est réservé à l'admin.
 *
 * À appliquer EN DERNIER, jamais dans `toApi` : `rankByFit` classe sur
 * `data_completeness` (terme dominant, poids 0,55) et tourne APRÈS le mapping.
 * Retirer le champ trop tôt mettrait ce terme à 0 pour tout le monde et
 * effondrerait le classement par adéquation sans que rien n'échoue. PURE.
 */
export function stripInternal(funds: Fund[]): Fund[] {
  return funds.map((f) => {
    const { data_completeness: _c, updated_at: _u, ...reste } = f;
    void _c; void _u;
    return reste as Fund;
  });
}

export function dedup(funds: Fund[]): Fund[] {
  const best = new Map<string, Fund>();
  for (const f of funds) {
    // Non coté : clé = ISIN (chaque part reste visible). Sinon : clé = groupe de
    // share-classes (on ne garde que le représentant au plus gros encours).
    const key = isNonListed(f.product_type) ? f.isin : (f.share_class_group_id ?? f.isin);
    const ex = best.get(key);
    if (!ex || (f.aum_eur ?? -1) > (ex.aum_eur ?? -1)) best.set(key, f);
  }
  return Array.from(best.values());
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const sp = req.nextUrl.searchParams;
  const page = Math.max(1, int(p(sp, "page")) ?? 1);
  const sfdr    = arr(p(sp, "sfdr")).map(Number).filter(n => !isNaN(n));
  const sriMin  = num(p(sp, "sri_min"));
  const sriMax  = num(p(sp, "sri_max"));
  const terMax  = num(p(sp, "ter_max"));
  const p1yMin  = num(p(sp, "perf_1y_min"));
  const p3yMin  = num(p(sp, "perf_3y_min"));
  const p5yMin  = num(p(sp, "perf_5y_min"));
  const volMax  = num(p(sp, "vol_max"));
  const vol3Max = num(p(sp, "vol_3y_max"));
  const shMin   = num(p(sp, "sharpe_min"));
  const sh3Min  = num(p(sp, "sharpe_3y_min"));
  const ddMax   = num(p(sp, "drawdown_max"));   // magnitude positive (%) → max_drawdown_3y >= -ddMax
  const noEntryFee = p(sp, "no_entry_fee") === "true";
  // « Marché large » : écarter les fonds THÉMATIQUES. Cf. ParsedFilters.broad_market.
  const broadMarket = p(sp, "broad_market") === "true";
  const aumMin  = num(p(sp, "aum_min"));  // in M€ from UI
  const trMin   = num(p(sp, "track_record_min"));
  const mstarMin= num(p(sp, "morningstar_min"));
  const retroMin= num(p(sp, "retrocession_min")); // en % → diviser par 100 pour fraction DB
  const envelopes = arr(p(sp, "envelopes"));
  const universe  = arr(p(sp, "universe"));
  const taxSchemes = arr(p(sp, "tax_scheme"));  // dispositifs défisc (fip/fcpi/fcpr…) → colonne tax_scheme
  const assetClasses = arr(p(sp, "asset_class"));
  const allocProfiles = arr(p(sp, "allocation_profile"));
  const insurers     = arr(p(sp, "insurer"));
  const contracts    = arr(p(sp, "contracts"));
  const regions      = arr(p(sp, "region"));
  const sectors      = arr(p(sp, "sector"));
  // ⚠ Ces trois-là finissent INTERPOLÉS dans une expression PostgREST `or=`
  // (l. ~363/365/379), pas passés comme valeur de `.in()`/`.eq()`. Une valeur
  // libre y injecte donc ses propres conditions. On les borne au vocabulaire
  // fermé du screener, la MÊME liste que celle qui filtre la sortie du LLM
  // (cf. lib/screenerParams, « Vocabulaire fermé des filtres »). Une valeur
  // inconnue est SILENCIEUSEMENT écartée : c'est déjà la sémantique du chemin
  // LLM, et un filtre inconnu ne peut de toute façon rien filtrer.
  const exclSectors  = keepAllowed(arr(p(sp, "exclude_sector")), ENUMS.sector);
  const exclRegions  = keepAllowed(arr(p(sp, "exclude_region")), ENUMS.region);
  const mgmtStyles   = arr(p(sp, "management_style"));
  const currency     = arr(p(sp, "currency"));
  const esgLabels    = keepAllowed(arr(p(sp, "labels")), LABELS);  // labels officiels durabilité (isr/greenfin/finansol)
  const mgr     = p(sp, "manager_search")?.trim() ?? "";
  const gestIn  = arr(p(sp, "gestionnaire_in"));
  // Alias d'indices « collés » (« sp500 » → « s&p 500 ») réécrits avant la RPC :
  // sinon 0 résultat (sous-chaîne cassée par le « & »/l'espace). Cf. expandSearchAliases.
  const search  = expandSearchAliases(p(sp, "search")?.trim() ?? "");
  const exactIsin = asExactIsin(search);
  // manager_search REDONDANT avec la recherche texte : le NLP émet parfois free_text
  // ET manager_search pour un même nom de fonds (« Carmignac Patrimoine » → free_text
  // + manager_search:"Carmignac"). Le `ilike gestionnaire %Carmignac%` est alors
  // sur-contraint — il exclut les parts dont la colonne gestionnaire est NULL ou
  // libellée autrement (la part principale de Carmignac Patrimoine à 6,8 Md€ a
  // gestionnaire NULL → évincée). Si le nom du gestionnaire est déjà contenu dans la
  // requête texte, on ignore ce filtre : le score de nom de la RPC porte la pertinence.
  const stripAccents = (s: string) => s.normalize("NFD").replace(new RegExp("[\\u0300-\\u036f]", "g"), "").toLowerCase();
  const mgrRedundant = !!mgr && search.length > 0 && stripAccents(search).includes(stripAccents(mgr));
  const hasKid  = p(sp, "has_kid") === "true";
  const beatsBenchmark = p(sp, "beats_benchmark") === "true"; // alpha 3 ans > 0
  // Fonds obligataires datés (à échéance). `target_maturity` isole le sous-univers ;
  // les bornes de millésime restreignent l'échéance (un range implique fonds daté :
  // maturity_year est NULL hors univers daté → écarté par gte/lte). Colonnes portées
  // par la vue _ref uniquement → on force needsRef (cf. plus bas).
  const targetMaturity = p(sp, "target_maturity") === "true";
  const matYearMin = int(p(sp, "maturity_year_min"));
  const matYearMax = int(p(sp, "maturity_year_max"));
  const sortBy  = p(sp, "sort_by") ?? "data_completeness";
  const sortDir = p(sp, "sort_dir") === "asc";
  const perPage = Math.min(PER_PAGE_MAX, Math.max(1, int(p(sp, "per_page")) ?? PER_PAGE_DEFAULT));
  // Plancher de complétude. Plancher de base : on n'expose que des fonds suffisamment
  // renseignés. Quand un tri par INTENTION est actif (« le moins cher »…), on relève le
  // plancher : trier sur un seul critère ne doit pas propulser en tête un fonds quasi vide
  // (frais bas mais aucune perf / aucun contrat / aucune info). Le relâchement gracieux
  // ramène au plancher de base AVANT de toucher aux critères du client (cf. plus bas).
  const prioritizeComplete = p(sp, "prioritize_complete") === "true";
  // Private equity (fcpr/fcpi/fip/fpci) explicitement demandé : on bypasse le plancher de
  // complétude. Le non coté a structurellement peu de données (pas de VL quotidienne, perf
  // en TRI/multiple) ; quand le CGP le demande nommément, on montre TOUT le catalogue plutôt
  // que de le réduire à la poignée « complète » — même esprit que la recherche par ISIN.
  const PE_PRODUCT_TYPES = ["fcpr", "fcpi", "fip", "fpci"];
  const peOnly = universe.length > 0 && universe.every(u => PE_PRODUCT_TYPES.includes(u));
  // Un dispositif de défiscalisation explicitement demandé (FIP/FCPI/FCPR) relève du même
  // registre : produits fiscaux non cotés, structurellement peu renseignés → on bypasse
  // aussi le plancher de complétude pour ne pas réduire l'offre à la poignée « complète ».
  const bypassCompleteness = peOnly || taxSchemes.length > 0;
  const minCompleteness = bypassCompleteness
    ? 0
    : prioritizeComplete ? INTENT_MIN_COMPLETENESS : BASE_MIN_COMPLETENESS;

  const VALID_SORT = new Set([
    "performance_3y","performance_1y","performance_5y","ter","ongoing_charges",
    "aum_eur","sharpe_1y","sharpe_3y","volatility_1y","max_drawdown_3y",
    "morningstar_rating","track_record_years","data_completeness",
    "retrocession_cgp","entry_fee_max","alpha_3y"
  ]);
  const safeSort = VALID_SORT.has(sortBy) ? sortBy : "data_completeness";

  // ── Classement demandé par une phrase : on ne classe que ce qu'on sait ──────
  // `prioritize_complete` marque un tri venu d'une QUESTION (« le fonds le moins
  // cher »), jamais d'un clic sur une colonne. Dans ce cas, un fonds dont la
  // valeur du critère manque n'a rien à faire dans le classement : il n'est pas
  // « le moins cher », il est non renseigné. Et sur certains critères, zéro dit
  // la même chose (cf. `zeroEstUnTrou` du registre) — « le fonds le moins cher »
  // ouvrait sur cinquante cryptomonnaies, livrets A et OAT à « TER 0,0 % ».
  //
  // Le filtre porte sur le COUNT comme sur la page (il vit dans `applyFilters`),
  // sinon le « 1er sur N » du bandeau compterait des fonds absents du classement.
  const critereTrie = prioritizeComplete && safeSort !== "data_completeness"
    ? critereFondsParColonne(safeSort)
    : null;
  const zeroEstUnTrou = critereTrie?.critere.zeroEstUnTrou === true;

  // ── Préférences DOUCES (couloir fit, jamais des filtres durs) ───────────────
  // Issues du profil client (objectif revenus, TMI, novice, petit montant). Elles
  // ne restreignent pas l'univers — elles nuancent le classement par adéquation.
  const prefIncome      = p(sp, "pref_income") === "true";
  const prefEnvelopes   = arr(p(sp, "pref_envelopes"));
  const prefNovice      = p(sp, "pref_novice") === "true";
  const prefSmallTicket = p(sp, "pref_small_ticket") === "true";

  // « Intention/profil actif » = la requête porte au moins un filtre dur OU une
  // préférence douce. À l'inverse, la NAVIGATION NEUTRE (aucun filtre, tri par
  // défaut) reste triée par data_completeness côté DB — inchangée, « strict ».
  const anyHardFilter =
    sfdr.length > 0 || sriMin != null || sriMax != null || terMax != null ||
    p1yMin != null || p3yMin != null || p5yMin != null || volMax != null ||
    vol3Max != null || shMin != null || sh3Min != null || ddMax != null ||
    noEntryFee || aumMin != null || trMin != null || mstarMin != null ||
    retroMin != null || envelopes.length > 0 || universe.length > 0 ||
    taxSchemes.length > 0 ||
    assetClasses.length > 0 || allocProfiles.length > 0 || insurers.length > 0 ||
    contracts.length > 0 || regions.length > 0 || sectors.length > 0 ||
    exclSectors.length > 0 || exclRegions.length > 0 || mgmtStyles.length > 0 ||
    currency.length > 0 || !!mgr || gestIn.length > 0 || hasKid ||
    beatsBenchmark || broadMarket || esgLabels.length > 0 ||
    targetMaturity || matYearMin != null || matYearMax != null;
  const anyPref = prefIncome || prefEnvelopes.length > 0 || prefNovice || prefSmallTicket;
  const hasIntent = anyHardFilter || anyPref;

  // Re-classement par adéquation : seulement hors recherche texte (qui a déjà son
  // score `relevance`), quand il y a une intention/profil, ET que le tri est le tri
  // PAR DÉFAUT (data_completeness desc). Un tri explicite (clic colonne, intention
  // « le moins cher ») reste prioritaire et n'est jamais écrasé par le fit.
  const reRank = search.length === 0 && hasIntent && safeSort === "data_completeness" && !sortDir;
  // La proximité douce (élargissement des seuils non structurants) n'est active que
  // dans ce couloir : ailleurs (texte, neutre, relâchement), les seuils restent durs.
  const softProximity = reRank;

  const fitCtx: FitContext = {
    terMax, drawdownMax: ddMax,
    perf1yMin: p1yMin, perf3yMin: p3yMin, perf5yMin: p5yMin,
    volMax, vol3yMax: vol3Max, sharpeMin: shMin, sharpe3yMin: sh3Min, sriMax,
    sfdr: sfdr.length ? sfdr : undefined,
    labels: esgLabels.length ? esgLabels : undefined,
    beatsBenchmark: beatsBenchmark || undefined,
    envelopes: envelopes.length ? envelopes : undefined,
    preferIncome: prefIncome || undefined,
    preferEnvelopes: prefEnvelopes.length ? prefEnvelopes : undefined,
    novice: prefNovice || undefined,
    smallTicket: prefSmallTicket || undefined,
  };

  // ── Raccourci recherche par ISIN exact ──────────────────────────────────────
  // Coller un ISIN = « trouve-moi CE fonds précisément ». On court-circuite donc
  // les autres filtres ET les garde-fous de l'univers curé (data_completeness,
  // is_primary_share_class, exclusion action/crypto/fps) : l'ISIN d'un DIC pointe
  // souvent une part secondaire ou peu renseignée, qui sinon serait masquée — d'où
  // le « la recherche par ISIN ne fonctionne jamais » remonté par les utilisateurs.
  // L'ISIN étant unique par part, on borne à 1 ligne.
  if (exactIsin) {
    const { data, error } = await db
      .from(VIEW).select(COLS).eq("isin", exactIsin).limit(1);
    if (error) return dbFailure("funds (isin exact)", error);
    const hit = (data as unknown as Fund[] | null)?.[0];
    const mapped = stripInternal(hit
      ? [{ ...hit, ter: feeFracToPct(hit.ter), ongoing_charges: feeFracToPct(hit.ongoing_charges) }]
      : []);
    const resp: ScreenerResponse = {
      data: mapped, total: mapped.length, page: 1, per_page: perPage,
      total_pages: mapped.length ? 1 : 0,
    };
    return NextResponse.json(resp);
  }

  // Applique tous les filtres de la requête à un builder donné. Factorisé pour pouvoir
  // le rejouer en requête count-only dans le chemin d'erreur 416 (cf. plus bas).
  // Applique les filtres STRUCTURÉS (hors texte). Le matching texte est géré en
  // amont par la source : la RPC classée inv_funds_search pour une recherche texte,
  // la vue brute sinon (cf. dataSource ci-dessous). applyFilters s'applique par-dessus
  // les deux — source unique de vérité pour les filtres.
  // `disabled` : ensemble de clés de filtres RELÂCHÉS (relâchement gracieux quand
  // 0 résultat). Seuls les filtres non structurants sont gardables (cf. RELAXABLE_ORDER) ;
  // les filtres structurants ignorent ce set. Vide par défaut (cas nominal).
  const applyFilters = (q: any, disabled: Set<string> = EMPTY_DISABLED) => {
  const on = (k: string) => !disabled.has(k);
  // PROXIMITÉ DOUCE (couloir fit uniquement) : on élargit les seuils de CONFORT non
  // structurants d'une marge de tolérance (SOFT_TOLERANCE) pour ne plus exclure un
  // quasi-match (frais 0,52 % vs seuil 0,50 %) ; le score de fit pénalise ensuite le
  // dépassement → le quasi-match passe juste DERRIÈRE le match exact. Hors couloir fit
  // (softProximity=false), les seuils restent stricts. SRI/SFDR restent toujours durs.
  if (sfdr.length && on("sfdr"))      q = q.in("sfdr_article", sfdr);
  if (sriMin != null && on("sri_min"))   q = q.gte("risk_score", sriMin);
  if (sriMax != null && on("sri_max"))   q = q.lte("risk_score", sriMax);
  // L'UI envoie ter_max en % ; la base stocke en fraction → diviser par 100.
  if (terMax != null && on("ter_max")) {
    const terCut = (softProximity ? terMax * (1 + SOFT_TOLERANCE.terRel) : terMax) / 100;
    q = (q as any).or(`ter.lte.${terCut},ongoing_charges.lte.${terCut}`);
  }
  const perfFloor = (m: number) => softProximity ? m - SOFT_TOLERANCE.perfAbs : m;
  if (p1yMin != null && on("perf_1y_min")) q = q.gte("performance_1y", perfFloor(p1yMin));
  if (p3yMin != null && on("perf_3y_min")) q = q.gte("performance_3y", perfFloor(p3yMin));
  if (p5yMin != null && on("perf_5y_min")) q = q.gte("performance_5y", perfFloor(p5yMin));
  if (volMax != null && on("vol_max"))     q = q.lte("volatility_1y", softProximity ? volMax + SOFT_TOLERANCE.volAbs : volMax);
  if (vol3Max != null && on("vol_3y_max")) q = q.lte("volatility_3y", softProximity ? vol3Max + SOFT_TOLERANCE.volAbs : vol3Max);
  if (shMin != null && on("sharpe_min"))   q = q.gte("sharpe_1y", softProximity ? shMin - SOFT_TOLERANCE.sharpeAbs : shMin);
  if (sh3Min != null && on("sharpe_3y_min")) q = q.gte("sharpe_3y", softProximity ? sh3Min - SOFT_TOLERANCE.sharpeAbs : sh3Min);
  // Perte max (drawdown) : la colonne est un % négatif (ex: -25). « limité à 20% »
  // → on garde les fonds dont le drawdown 3 ans est >= -20 (chute moins profonde).
  if (ddMax != null && on("drawdown_max")) q = q.gte("max_drawdown_3y", -(Math.abs(ddMax) + (softProximity ? SOFT_TOLERANCE.drawdownAbs : 0)));
  // « Sans frais d'entrée » : exclut les fonds à frais d'entrée connus (> 0). On
  // conserve null (inconnu) ET 0 — la plupart des fonds no-load ont entry_fee_max
  // non renseigné ; l'intention est d'écarter les fonds explicitement chargés.
  if (noEntryFee && on("no_entry_fee")) q = (q as any).or("entry_fee_max.is.null,entry_fee_max.lte.0");
  if (aumMin != null && on("aum_min"))   q = q.gte("aum_eur", aumMin * 1_000_000);
  if (trMin != null && on("track_record_min")) q = q.gte("track_record_years", trMin);
  if (mstarMin != null && on("morningstar_min")) q = q.gte("morningstar_rating", mstarMin);
  if (retroMin != null && on("retrocession_min")) q = q.gte("retrocession_cgp", retroMin / 100);

  // Valeur du critère classé (cf. `critereTrie`). Relâchable, et lâché en tout
  // premier : si l'ensemble demandé n'a aucune valeur sur ce critère, une liste
  // non classée sous le bandeau « critères assouplis » vaut mieux qu'un écran vide.
  if (critereTrie && on("sort_defined")) {
    q = q.not(safeSort, "is", null);
    if (zeroEstUnTrou) q = q.neq(safeSort, 0);
  }

  // Enveloppes
  if (on("envelopes")) {
    if (envelopes.includes("PEA"))     q = q.eq("pea_eligible",     true);
    if (envelopes.includes("PEA-PME")) q = q.eq("pea_pme_eligible", true);
    // PER : `per_eligible` est posé par heuristique de NOM, et le référencement
    // en réfute une part — 6 818 fonds référencés dans 5,1 contrats en moyenne
    // sans jamais figurer dans l'un des 89 PER connus.
    // On ne retire que ce qu'on PROUVE : un fonds sans référencement n'est
    // jamais réfuté, l'absence de preuve n'étant pas une preuve d'absence.
    //
    // 🛑 Cet écran ne lit pas `investissement_funds` mais les VUES `..._cgp` et
    // `..._cgp_ref` (migration `exposer_per_refute_dans_les_vues_du_screener`).
    // Une colonne posée sur la table seule fait répondre 500 à PostgREST et le
    // filtre rend **0 fonds en production** — tests verts, build vert,
    // déploiement vert, parcours mort. *Un test qui ne traverse pas la vue ne
    // teste pas le screener* : toute condition ajoutée ici se revérifie au navigateur.
    if (envelopes.includes("PER")) {
      q = q.eq("per_eligible", true).eq("per_refute_par_referencement", false);
    }
    if (envelopes.includes("AV-FR"))   q = q.eq("av_fr_eligible",   true);
    if (envelopes.includes("AV-LUX"))  q = q.eq("av_lux_eligible",  true);
    if (envelopes.includes("CTO"))     q = q.eq("cto_eligible",     true);
  }

  // Univers → product_type / asset_class
  const productTypes = universe.filter(u =>
    ["opcvm","etf","scpi","fps","fonds_euros","action","crypto","structuré",
     "fcpr","fcpi","fip","fpci"].includes(u)
  );
  if (productTypes.length && on("universe")) {
    q = q.in("product_type", productTypes);
  }
  // Sinon : navigation neutre = TOUT l'univers (opcvm, etf, scpi, fonds euros,
  // mais aussi actions, crypto, FPS, structurés et private equity). Règle
  // produit : les CGP doivent voir l'intégralité du catalogue ; le tri par
  // data_completeness et le plancher de complétude relèguent naturellement les
  // supports peu renseignés en fin de classement sans les cacher.

  // Défiscalisation : dispositif fiscal du fonds (FIP/FCPI/FCPR). Filtre STRUCTURANT
  // (jamais relâché) — le CGP demande explicitement du produit défisc. tax_scheme est
  // NULL hors univers fiscal → in.(...) écarte de facto tous les fonds non défisc.
  if (taxSchemes.length && on("tax_schemes")) q = q.in("tax_scheme", taxSchemes);

  // Classe d'actif (nature des sous-jacents) → colonne asset_class_broad.
  // Distinct de l'univers produit (product_type) : un OPCVM peut être actions ou obligataire.
  if (assetClasses.length && on("asset_class")) q = q.in("asset_class_broad", assetClasses);

  // Profil d'allocation (diversifiés uniquement) : prudent / équilibré / dynamique / flexible.
  // Heuristique partielle (colonne NULL pour la plupart) → filtre opt-in, jamais appliqué par défaut.
  if (allocProfiles.length && on("allocation_profile")) q = q.in("allocation_profile", allocProfiles);

  // Référencement assureur : fonds disponibles chez au moins un des assureurs choisis.
  if (insurers.length && on("insurers"))     q = (q as any).overlaps("insurers", insurers);
  // Référencement par contrat précis (clé composite "Assureur::Contrat").
  if (contracts.length && on("contracts"))    q = (q as any).overlaps("contracts", contracts);

  if (regions.length && on("region"))      q = q.in("region_normalized", regions);
  // Secteur : filtre STRUCTURANT, mais relâchable en TOUT DERNIER recours (0 résultat).
  // Le NLP hallucine parfois un terme de style/crédit en secteur (« value » →
  // Consommation/Finance/…, « high yield » → Finance) ; plutôt qu'un écran vide, le
  // relâchement gracieux le lâche en dernier (cf. RELAXABLE_ORDER) avec bandeau « Secteur ».
  if (sectors.length && on("sector")) q = q.in("sector", sectors);
  // « Marché large » : écarte les fonds POSITIVEMENT reconnus comme thématiques.
  //
  // Forme null-safe « IS NULL OR = Multisecteur », jamais « = Multisecteur »
  // seul : `sector` est NULL sur les fonds obligataires et monétaires, pour qui
  // la notion de secteur n'a pas de sens. Un `eq` les effacerait tous — « ETF
  // obligataire monde » rendrait zéro. On n'écarte donc QUE ce qu'on a su
  // nommer, la même discipline que « world est un constat, pas un repli ».
  //
  // Le champ lu est celui qui existe déjà. `sector` doit être juste dans les deux
  // sens : un thème que le lexique ne reconnaît pas (Automation & Robotics, Gold
  // Producers, Semiconductors) passerait pour du marché large ; à l'inverse, du
  // vocabulaire ESG/climat pris pour un secteur ferait sortir du marché large les
  // indices décarbonés (MSCI World Climate Paris Aligned, S&P 500 Climate PAB…).
  if (broadMarket && on("broad_market"))
    q = (q as any).or("sector.is.null,sector.eq.Multisecteur");
  // Exclusions (négation NL : « peu exposé tech / hors US »). On écarte les fonds
  // CLASSÉS sur ce secteur / cette zone — approximation honnête (l'exposition fine
  // sous-jacente n'est pas filtrable, donnée trop éparse). Un fonds Monde a
  // region_normalized='world' donc « not in (usa) » le conserve.
  // ⚠ Forme null-safe « IS NULL OR NOT IN » : en SQL `NULL NOT IN (...)` vaut NULL
  // (donc exclu) — sans ce garde-fou on écarterait tous les fonds diversifiés/monde
  // dont le secteur n'est pas renseigné, soit l'inverse de l'intention.
  if (exclSectors.length && on("exclude_sectors"))
    q = (q as any).or(`sector.is.null,sector.not.in.(${exclSectors.join(",")})`);
  if (exclRegions.length && on("exclude_regions"))
    q = (q as any).or(`region_normalized.is.null,region_normalized.not.in.(${exclRegions.join(",")})`);
  if (mgmtStyles.length && on("management_style"))   q = q.in("management_style", mgmtStyles);
  if (currency.length && on("currency"))     q = q.in("currency", currency);
  if (mgr && !mgrRedundant && on("manager_search")) q = q.ilike("gestionnaire", `%${mgr}%`);
  if (gestIn.length && on("gestionnaires"))    q = q.in("gestionnaire", gestIn);

  if (hasKid && on("has_kid"))   q = q.not("kid_url", "is", null);
  // « Bat son indice » : surperformance nette vs benchmark sur 3 ans (alpha > 0).
  // Implique alpha_3y non null (les fonds sans benchmark sont écartés).
  if (beatsBenchmark && on("beats_benchmark")) q = q.gt("alpha_3y", 0);
  // Labels officiels durabilité (DDA) : fonds portant AU MOINS UN des labels
  // demandés. labels est un jsonb array → contains (@>) ORé sur chaque label.
  // Élément simple ["isr"] sans virgule interne → sûr dans la syntaxe or().
  if (esgLabels.length && on("labels"))
    q = (q as any).or(esgLabels.map((l) => `labels.cs.["${l}"]`).join(","));

  // Fonds obligataires datés (à échéance). Filtre STRUCTURANT (jamais relâché) : c'est
  // l'intention de fond, pas un confort. Les colonnes is_target_maturity / maturity_year
  // ne vivent que sur la vue _ref → needsRef garantit que la source les expose.
  if (targetMaturity)     q = q.eq("is_target_maturity", true);
  if (matYearMin != null) q = q.gte("maturity_year", matYearMin);
  if (matYearMax != null) q = q.lte("maturity_year", matYearMax);

    return q;
  };

  // Filtres de base communs à la requête de données ET à la requête count-only (416) :
  //  - data_completeness >= 50 : on n'expose que des fonds suffisamment renseignés ;
  //  - is_primary_share_class : DÉDUP share-class côté DB. La colonne marque, dans chaque
  //    groupe de share-classes, un unique représentant (frère screener-éligible en priorité,
  //    puis plus gros encours), maintenu par inv_refresh_primary_share_class() en fin de
  //    pipeline. → OFFSET/LIMIT et count: "exact" portent directement sur les fonds uniques,
  //    donc pagination et total exacts, sans dédup applicative ni estimation par ratio.
  // RECALIBRAGE VISIBILITÉ RÉFÉRENCEMENT (chantier Partie 1, marketplace) : sous un
  // filtre assureur/contrat, CHAQUE ligne renvoyée est déjà référencée (overlaps le
  // garantit) → on relâche le SEUL plancher de complétude : un fonds référencé AYANT
  // une performance devient visible même sous le plancher. Débloque l'offre réelle d'un
  // assureur (ex. AXA 139→820, BNP Cardif 409→3 287 ; ~5 400 supports, tous avec nom +
  // perf — 0 coquille). La dédup share-class et l'univers curé restent intacts ; hors
  // filtre assureur/contrat, le plancher dur est INCHANGÉ (navigation neutre stricte).
  // Invariant carte==total : les matviews de comptage (get_insurers_list,
  // contract_groups_mv) portent EXACTEMENT ce prédicat (migration
  // 20260804083323) : la navigation neutre montre TOUT l'univers, action,
  // crypto, FPS, structuré et PE compris, et une matview qui les exclurait
  // annoncerait sur la carte un autre total que l'écran suivant.
  // Toute exclusion ajoutée d'un côté doit l'être de l'autre, sinon l'écart
  // revient en silence — il n'échoue nulle part, il se lit sur la carte.
  const relaxReferenced = insurers.length > 0 || contracts.length > 0;
  // `admitPE` : sur une RECHERCHE TEXTE, on admet aussi les share-classes de PE non
  // primaires ET sous le plancher de complétude (chaque part est un produit distinct
  // à trouver nommément — cf. NON_LISTED_TYPES). La RPC inv_funds_search relâche le
  // MÊME prédicat côté SQL. Le chemin navigation/référencement (admitPE=false) reste
  // strict → l'invariant carte==total sous filtre assureur est intact (il ne vaut de
  // toute façon pas sous une recherche texte, qui narrow déjà l'ensemble).
  const baseFilters = (
    q: any,
    disabled: Set<string> = EMPTY_DISABLED,
    floor: number = minCompleteness,
    admitPE = false,
  ) => {
    const scoped = admitPE
      ? q.or(`is_primary_share_class.eq.true,${NON_LISTED_IN}`)
      : q.eq("is_primary_share_class", true);
    const gated = relaxReferenced
      ? (scoped as any).or(
          `data_completeness.gte.${floor},performance_1y.not.is.null${admitPE ? `,${NON_LISTED_IN}` : ""}`,
        )
      : admitPE
        ? (scoped as any).or(`data_completeness.gte.${floor},${NON_LISTED_IN}`)
        : scoped.gte("data_completeness", floor);
    return applyFilters(gated, disabled);
  };

  // Source des données : pour une recherche TEXTE, on lit la RPC classée par
  // pertinence (inv_funds_search) — le tri par `relevance` agit alors sur TOUTES les
  // pages, plus seulement la 1re. Sinon (navigation/filtres sans texte), la vue brute.
  // Les filtres structurés (applyFilters) et les garde-fous d'univers s'appliquent
  // par-dessus dans les deux cas.
  const useRanked = search.length > 0; // exactIsin est déjà court-circuité plus haut
  // On sélectionne aussi `relevance` : PostgREST exige que la colonne de tri figure
  // dans la projection d'une fonction (sinon « column record.relevance does not exist »).
  // Elle est retirée de la réponse au mapping (cf. toApi).
  const rankedSource = (opts: Record<string, unknown>) =>
    (db as any).rpc("inv_funds_search", { q: search }, opts).select(`${COLS},relevance`);

  // ── Tri / pagination / count : phase 1 sur la vue LÉGÈRE ────────────────────
  // La vue _ref (VIEW) ajoute un LEFT JOIN vers la matview assureurs ; un tri par colonne
  // NON-défaut empêche le push-down du LIMIT → cette jointure se matérialise pour TOUT
  // l'univers curé (~13,8k lignes) → statement timeout. On trie/pagine/compte donc d'abord
  // sur la vue légère `investissement_funds_cgp` (projection `isin` + colonne de tri, aucune
  // jointure ; inv_annualize_pt est IMMUTABLE SQL = inlinée, donc trier la perf reste bon
  // marché), puis on n'enrichit (assureurs/contrats) que les ISIN de la page (phase 2).
  // Bascule sur la vue _ref en phase 1 seulement si un filtre assureur/contrat l'exige —
  // il réduit l'ensemble, donc pas de timeout. Le chemin texte (RPC) narrow déjà : inchangé.
  // Le filtre échéance lit is_target_maturity / maturity_year, portées par _ref seule.
  // Comme le filtre assureur, il RÉDUIT l'ensemble (≤ ~313 fonds datés) → pas de timeout
  // malgré la jointure matview de _ref.
  const needsRef = insurers.length > 0 || contracts.length > 0 ||
    targetMaturity || matYearMin != null || matYearMax != null;
  const sortSource = needsRef ? VIEW : "investissement_funds_cgp";

  // Pagination exacte : page P = fonds uniques [(P-1)·perPage, P·perPage). La dédup est
  // portée par is_primary_share_class (cf. baseFilters), donc 1 page = perPage lignes.
  const offset = (page - 1) * perPage;

  // Garde anti-scraping : pagination profonde (énumération de l'univers). Hors de
  // portée d'un parcours humain (next/prev) → page vide cohérente sans toucher la
  // base. Placé APRÈS le raccourci ISIN exact (toujours autorisé) et le relâchement/
  // fuzzy (page 1 uniquement) → aucun chemin légitime n'est affecté.
  if (offset >= MAX_OFFSET) {
    const resp: ScreenerResponse = { data: [], total: 0, page, per_page: perPage, total_pages: 0 };
    return NextResponse.json(resp);
  }

  // Frontière API : frais fraction (DB) → % (contrat Fund, cf. types.ts). `relevance`
  // (chemin RPC classé) est un score interne de tri : non exposé dans la réponse publique.
  const toApi = (f: Fund): Fund => {
    const { relevance: _drop, ...rest } = f as Fund & { relevance?: number };
    void _drop;
    return {
      ...rest,
      ter: feeFracToPct(rest.ter),
      ongoing_charges: feeFracToPct(rest.ongoing_charges),
    };
  };

  // Compte exact (count-only, HEAD) pour un jeu de filtres relâchés donné — sonde bon
  // marché du relâchement gracieux (ne récupère ni page ni enrichissement phase 2).
  const countWith = async (disabled: Set<string>, floor: number = minCompleteness): Promise<number> => {
    const { count: c } = await baseFilters(
      useRanked
        ? rankedSource({ count: "exact", head: true })
        : db.from(sortSource).select("isin", { count: "exact", head: true }),
      disabled,
      floor,
      useRanked,
    );
    return c ?? 0;
  };

  // Charge une page complète (tri + count + enrichissement phase 2) pour un jeu de filtres
  // relâchés donné. Retourne {data,total}, ou une réponse d'erreur à propager telle quelle
  // (500 ; page vide cohérente sur 416). Factorisé pour pouvoir être rejoué après relâchement.
  type PageOk = { data: Fund[]; total: number };
  type PageErr = { errorResp: NextResponse };
  const loadPage = async (disabled: Set<string>, floor: number = minCompleteness): Promise<PageOk | PageErr> => {
    // ── Couloir ADÉQUATION (intention/profil, tri par défaut) ──────────────────
    // On récupère le vivier des CANDIDATE_CAP fonds les plus COMPLETS qualifiant les
    // filtres (tri/cut côté DB sur la vue légère, bon marché), on l'enrichit (COLS),
    // puis on le RE-CLASSE en TS par score de fit (complétude dominante + adéquation
    // − dépassement doux + préférences profil). La pagination profonde au-delà du
    // vivier retombe sur le chemin DB classique (tri completeness).
    if (reRank && offset < CANDIDATE_CAP) {
      // Sélection du vivier phase-1 : on prend les CANDIDATE_CAP fonds les plus complets,
      // DÉPARTAGÉS par l'encours (aum_eur desc) — sans ce tiebreak, à complétude égale (la
      // plupart des fonds curés sont à 100) l'ordre retombe sur l'ordre physique ISIN
      // (alphabétique → biais géographique : les ISIN AT… de tête monopolisaient le vivier
      // et les flagships FR/LU n'étaient jamais scorés). Le re-score fit TS reste l'autorité
      // finale ; ce tri ne fait que garantir un vivier représentatif et déterministe.
      const { data: poolRows, error: poolErr, count: poolCount, status: poolStatus } =
        await baseFilters(
          db.from(sortSource).select("isin", { count: "exact" }), disabled, floor, useRanked,
        )
          .order("data_completeness", { ascending: false, nullsFirst: false })
          .order("aum_eur", { ascending: false, nullsFirst: false })
          // Départage FINAL par la clé unique : sans lui, les ex æquo (complétude ET
          // encours égaux, ou aum_eur NULL des deux côtés) tombent dans un ordre
          // arbitraire — donc l'appartenance au vivier VARIE d'une page à l'autre,
          // le vivier étant relu à chaque page.
          .order("isin", { ascending: true })
          .range(0, CANDIDATE_CAP - 1);
      if (poolErr) {
        if (poolStatus === 416 || poolErr.code === "PGRST103")
          return { data: [], total: await countWith(disabled, floor) };
        return { errorResp: dbFailure("funds (pool de pertinence)", poolErr) };
      }
      const poolIsins = ((poolRows as { isin: string }[] | null) ?? []).map((r) => r.isin);
      if (!poolIsins.length) return { data: [], total: poolCount ?? 0 };
      const { data: enriched, error: enrichErr } = await db
        .from(VIEW).select(COLS).in("isin", poolIsins);
      if (enrichErr) return { errorResp: dbFailure("funds (enrichissement du pool)", enrichErr) };
      const ranked = rankByFit(dedup((enriched as unknown as Fund[]) ?? []).map(toApi), fitCtx);
      return { data: ranked.slice(offset, offset + perPage), total: poolCount ?? 0 };
    }

    let pageQuery = useRanked
      ? baseFilters(rankedSource({ count: "exact" }), disabled, floor, true)
      : baseFilters(db.from(sortSource).select(`isin,${safeSort}`, { count: "exact" }), disabled, floor, false);
    // Recherche texte : la PERTINENCE prime toujours, le tri choisi/intention n'est que
    // tie-break secondaire. Sinon, choisir un tri non-défaut (ex. TER) ferait remonter un
    // match faible (relevance=1) devant le nom exact (relevance=3) — perte de pertinence.
    // À pertinence ÉGALE, on départage par l'ENCOURS (aum_eur desc) AVANT le tri par
    // défaut/intention : entre plusieurs « MSCI World »
    // également pertinents, le flagship (gros encours) prime sur une coquille / une variante
    // de niche. Quand un tri explicite non-défaut est choisi (clic colonne), il reste
    // prioritaire sur l'AUM (cf. tri appliqué juste après).
    if (useRanked) {
      pageQuery = pageQuery.order("relevance", { ascending: false, nullsFirst: false });
      if (safeSort === "data_completeness") {
        pageQuery = pageQuery.order("aum_eur", { ascending: false, nullsFirst: false });
      }
    }
    // 🛑 Départage FINAL par `isin` (clé unique, NON NULL) — obligatoire, pas cosmétique.
    // Le tri par défaut est `data_completeness`, un entier 0-100 : des milliers d'ex æquo
    // que Postgres découpe dans un ordre ARBITRAIRE, différent d'un OFFSET à l'autre. Sans
    // ce tie-break, la pagination ressert les mêmes fonds et en saute autant, sans
    // aucune erreur (sur la vue par défaut : 10 pages de 20 → 200 lignes servies pour
    // 110 ISIN distincts, 45 % de doublons, et autant de fonds jamais montrés).
    // Toute pagination `.range()` d'ici doit porter ce tri final.
    const { data: pageData, error, count, status } = await pageQuery
      .order(safeSort, { ascending: sortDir, nullsFirst: false })
      .order("isin", { ascending: true })
      .range(offset, offset + perPage - 1);

    if (error) {
      // 416 « Requested range not satisfiable » (PGRST103) : offset au-delà des lignes
      // (crawler ?page=500…). Page vide cohérente + total via count-only. ⚠ détecter par
      // le STATUS 416 (body 416 parfois tronqué sur Vercel → error.code perdu dans postgrest-js).
      if (status === 416 || error.code === "PGRST103") {
        return { data: [], total: await countWith(disabled, floor) };
      }
      return { errorResp: dbFailure("funds (page)", error) };
    }

    // ── Phase 2 : enrichissement de la page ───────────────────────────────────
    // Chemin texte : la RPC renvoie déjà COLS, classé par `relevance` → rien à réordonner.
    // Chemin non-texte : on n'a que les ISIN triés → on enrichit (assureurs/contrats) ces
    // seuls ISIN sur la vue _ref, en préservant l'ordre du tri de la phase 1.
    let raw: Fund[];
    if (useRanked) {
      raw = (pageData as unknown as Fund[]) ?? [];
    } else {
      const pageIsins = ((pageData as { isin: string }[] | null) ?? []).map((r) => r.isin);
      if (!pageIsins.length) {
        raw = [];
      } else {
        const { data: enriched, error: enrichErr } = await db
          .from(VIEW).select(COLS).in("isin", pageIsins);
        if (enrichErr) {
          return { errorResp: dbFailure("funds (enrichissement de page)", enrichErr) };
        }
        const ord = new Map(pageIsins.map((isin, i) => [isin, i] as const));
        raw = ((enriched as unknown as Fund[]) ?? [])
          .sort((a, b) => (ord.get(a.isin) ?? 1e9) - (ord.get(b.isin) ?? 1e9));
      }
    }
    // dedup() = filet (double-primary transitoire entre refreshs, doublons prio↔page).
    return { data: dedup(raw).map(toApi).slice(0, perPage), total: count ?? 0 };
  };

  // ── Chargement nominal, puis relâchement gracieux si 0 résultat ──────────────
  const first = await loadPage(EMPTY_DISABLED);
  if ("errorResp" in first) return first.errorResp;
  let deduped = first.data;
  let total = first.total;
  let relaxed: string[] = [];

  // 0 résultat (1re page) → relâchement gracieux progressif. Étapes, du moins coûteux au
  // plus coûteux :
  //  1) RETOUR au plancher de complétude de base (si on était au plancher « intent » relevé) :
  //     c'est NOTRE préférence de qualité, pas un critère du client → on la cède en premier,
  //     silencieusement (mieux vaut des fonds peu renseignés que zéro résultat).
  //  2) RETRAIT des filtres NON structurants un à un (RELAXABLE_ORDER), signalés à l'UI.
  //  Les filtres structurants (univers, zone, sri_max…) ne sont jamais touchés.
  if (total === 0 && page === 1) {
    const order = relaxationOrder({
      sort_defined: critereTrie != null,
      retrocession_min: retroMin != null,
      morningstar_min: mstarMin != null,
      track_record_min: trMin != null,
      aum_min: aumMin != null,
      labels: esgLabels.length > 0,
      allocation_profile: allocProfiles.length > 0,
      beats_benchmark: beatsBenchmark,
      sharpe_3y_min: sh3Min != null,
      sharpe_min: shMin != null,
      vol_3y_max: vol3Max != null,
      vol_max: volMax != null,
      perf_5y_min: p5yMin != null,
      perf_3y_min: p3yMin != null,
      perf_1y_min: p1yMin != null,
      drawdown_max: ddMax != null,
      ter_max: terMax != null,
      // « Marché large » puis « Secteur » en TOUT DERNIER (filet mis-parse NLP) :
      // lâchés seulement si tous les filtres de confort ont déjà été relâchés et
      // qu'on est toujours à 0 résultat. Le premier écarte les thématiques, le
      // second en impose une : les lâcher dans cet ordre rend d'abord l'univers
      // complet de la zone, avant de toucher au secteur demandé.
      broad_market: broadMarket,
      sector: sectors.length > 0,
    });
    // Étape 1 d'abord (label null = silencieux), puis chaque filtre relâchable.
    const steps: Array<{ key: string | null; label: string | null }> = [];
    if (minCompleteness > BASE_MIN_COMPLETENESS) steps.push({ key: null, label: null });
    for (const k of order) {
      // Le critère de classement se nomme : « Ratio de Sharpe renseigné » dit ce
      // qui a été lâché, « Critère de classement renseigné » laisse deviner.
      const label = k === "sort_defined" && critereTrie
        ? `${capitalize(critereTrie.critere.libelle)} renseigné`
        : relaxLabel(k);
      steps.push({ key: k, label });
    }

    // Les étapes sont CUMULATIVES et le count est MONOTONE (relâcher davantage ne peut
    // qu'augmenter le nombre de résultats) : on cherche la PREMIÈRE étape à count > 0.
    // Plutôt que de sonder séquentiellement (jusqu'à ~17 allers-retours en série, sur le
    // SEUL cas « 0 résultat »), on matérialise l'état cumulé de chaque étape puis on lance
    // toutes les sondes count EN PARALLÈLE (elles tapent la vue légère, pas le join matview
    // → bon marché), et on ne charge la page que pour la première étape gagnante. Résultat
    // strictement identique (mêmes étapes, même premier hit), latence ~divisée par le nombre
    // d'étapes.
    const snapshots: Array<{ disabled: Set<string>; floor: number; applied: string[] }> = [];
    {
      const disabled = new Set<string>();
      let floor = minCompleteness;
      const applied: string[] = [];
      for (const step of steps) {
        if (step.key === null) floor = BASE_MIN_COMPLETENESS;
        else disabled.add(step.key);
        if (step.label) applied.push(step.label);
        // Snapshot immuable de l'état cumulé à cette étape (copie du Set + des labels).
        snapshots.push({ disabled: new Set(disabled), floor, applied: applied.slice() });
      }
    }
    const counts = await Promise.all(snapshots.map((s) => countWith(s.disabled, s.floor)));
    const hit = counts.findIndex((c) => c > 0);
    if (hit !== -1) {
      const s = snapshots[hit];
      const r = await loadPage(s.disabled, s.floor);
      if ("errorResp" in r) return r.errorResp;
      deduped = r.data;
      total = r.total;
      relaxed = s.applied;
    }
  }

  // ── Quel filtre vide la liste ───────────────────────────────────────────────
  // Toujours zéro après relâchement : le blocage vient d'un filtre STRUCTURANT, que
  // l'on ne relâche pas de force — un plafond de risque n'est pas un confort qu'on
  // cède dans le dos du conseiller (cf. RELAXABLE_ORDER). On se contente donc de
  // DÉSIGNER le coupable, et l'écran propose de le retirer.
  //
  // Sans ça, « un etf monde à risque éligible pea » rendait un écran vide et un
  // conseil circulaire — « élargissez vos filtres » — devant quatre filtres dont
  // un seul, `sri_max:3` (que personne n'avait demandé), excluait à lui seul les
  // dix ETF monde éligibles PEA, tous en SRI 4.
  //
  // On sonde chaque structurant SEUL, au plancher de complétude de base, et on rend
  // TOUS ceux qui débloquent, chacun avec ce qu'il rendrait. On n'en désigne aucun.
  //
  // Désigner « le » coupable a été essayé, et ne tient pas : sur le cas d'origine,
  // trois filtres débloquent chacun à eux seuls. Classer par volume décroissant
  // proposait de lâcher l'enveloppe PEA (225 fonds) — l'éligibilité que le conseiller
  // avait écrite noir sur blanc ; par volume croissant, la zone Monde (3 fonds).
  // Aucun des deux n'était le plafond de risque, le seul filtre que personne n'avait
  // demandé. Le volume ne dit rien de l'intention, et le serveur ne peut pas la
  // deviner. On montre donc ce que coûte chaque renoncement, et le conseiller tranche.
  let unblock: Array<{ key: string; count: number }> | undefined;
  if (total === 0 && page === 1) {
    // Assureur / contrat sont absents à dessein : le bandeau de référencement les
    // affiche déjà, avec son propre retrait. Le dire deux fois n'aiderait pas.
    const candidats: Array<[string, boolean]> = [
      ["sri_max", sriMax != null], ["sri_min", sriMin != null],
      ["envelopes", envelopes.length > 0], ["universe", universe.length > 0],
      ["region", regions.length > 0], ["asset_class", assetClasses.length > 0],
      ["sector", sectors.length > 0], ["sfdr", sfdr.length > 0],
      ["management_style", mgmtStyles.length > 0], ["currency", currency.length > 0],
      ["tax_schemes", taxSchemes.length > 0], ["labels", esgLabels.length > 0],
      ["allocation_profile", allocProfiles.length > 0],
      ["exclude_sectors", exclSectors.length > 0], ["exclude_regions", exclRegions.length > 0],
      ["gestionnaires", gestIn.length > 0], ["manager_search", !!mgr && !mgrRedundant],
      ["has_kid", hasKid], ["no_entry_fee", noEntryFee],
      ["broad_market", broadMarket],
    ];
    const poses = candidats.filter(([, actif]) => actif).map(([k]) => k);
    // Un seul filtre posé qui bloque : le dire n'apprend rien (l'écran le montre
    // déjà seul). On ne sonde qu'à partir de deux.
    if (poses.length > 1) {
      const sondes = await Promise.all(
        poses.map((k) => countWith(new Set([k]), BASE_MIN_COMPLETENESS)),
      );
      const utiles = poses
        .map((key, i) => ({ key, count: sondes[i] }))
        .filter((u) => u.count > 0);
      if (utiles.length) unblock = utiles;
    }
  }

  // ── Filet recherche approximative (tolérance aux fautes) ────────────────────
  // Zéro correspondance exacte sur une recherche texte (1re page) : on propose les
  // fonds dont le NOM est le plus proche (RPC trigramme inv_search_funds_fuzzy),
  // en réappliquant les filtres ad hoc par intersection sur l'ISIN. Pas de contrainte
  // texte ici : la source est la liste d'ISIN approchants (applyFilters = structurés).
  let fuzzyData = deduped;
  let fuzzyTotal = total;
  let isFuzzy = false;
  if (total === 0 && search && page === 1) {
    const { data: fz } = await db.rpc("inv_search_funds_fuzzy", { q: search, lim: perPage });
    const isins = ((fz as { isin: string }[] | null) ?? []).map((r) => r.isin);
    if (isins.length) {
      // Filet fuzzy = chemin texte → même admission des share-classes de PE.
      const fuzzyBase = (db.from(VIEW).select(COLS) as any)
        .or(`is_primary_share_class.eq.true,${NON_LISTED_IN}`);
      const fuzzyGated = relaxReferenced
        ? (fuzzyBase as any).or(`data_completeness.gte.50,performance_1y.not.is.null,${NON_LISTED_IN}`)
        : (fuzzyBase as any).or(`data_completeness.gte.50,${NON_LISTED_IN}`);
      const { data: frows } = await applyFilters(fuzzyGated).in("isin", isins);
      const rank = new Map(isins.map((id, i) => [id, i] as const));
      const rows = ((frows as unknown as Fund[]) ?? [])
        .sort((a, b) => (rank.get(a.isin) ?? 1e9) - (rank.get(b.isin) ?? 1e9));
      const mapped = dedup(rows).map(toApi).slice(0, perPage);
      if (mapped.length) {
        fuzzyData = mapped;
        fuzzyTotal = mapped.length;
        isFuzzy = true;
      }
    }
  }

  const resp: ScreenerResponse = {
    // `stripInternal` en dernier : après dédup, classement par adéquation et
    // repli fuzzy, qui lisent tous la complétude.
    data: stripInternal(fuzzyData),
    total: fuzzyTotal,
    page,
    per_page: perPage,
    total_pages: Math.ceil(fuzzyTotal / perPage),
    fuzzy: isFuzzy || undefined,
    relaxed: relaxed.length ? relaxed : undefined,
    // Écarté si le filet fuzzy a finalement rendu des noms approchants : l'écran
    // n'est plus vide, proposer de lever un filtre n'aurait plus d'objet.
    unblock: isFuzzy ? undefined : unblock,
  };
  // Liste vide : la base l'est-elle tout entière ? L'écran dit alors d'importer
  // des données, et non d'élargir des filtres qui n'y sont pour rien.
  if (fuzzyTotal === 0 && (await baseSansFonds())) resp.empty_base = true;

  return NextResponse.json(resp);
}
