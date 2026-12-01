// Récupération DÉTERMINISTE (0 token IA) de l'identité d'un ISIN ABSENT de notre
// catalogue, au moment d'un dépôt de portefeuille. But : qu'une ligne hors base
// soit quand même IDENTIFIÉE (nom), pour une analyse plus complète, sans jamais
// consommer de crédit IA. Sources, par domiciliation de l'ISIN :
//   • FR…  → API AMF GECO (part → compartiment) : nom + société de gestion,
//            en 2 appels JSON ;
//   • sinon → justETF (page profil) : nom de l'ETF depuis le <title>.
// Best-effort, borné en temps, JAMAIS bloquant : tout échec/timeout → null, la
// ligne reste éditable à la main. Les résultats sont mis en cache
// (investissement_external_fund_cache) : un ISIN déjà vu n'est pas re-résolu
// tant que son entrée reste valide — voir `verdictCache` pour ce qui l'invalide
// (version du résolveur, puis âge). Une résolution n'est JAMAIS définitive :
// un hit qui n'expire pas figerait un faux nom de fonds indéfiniment.
//
// La table a été créée aussi comme LISTE DE SEEDS pour l'enrichissement offline
// (cf. sa migration). Aucun script ne la lit à ce titre : ne pas la supposer
// branchée.
//
// Server-only : n'importer que depuis des routes `runtime = "nodejs"`.

import { db } from "@/lib/db";
import { isValidIsin } from "@/lib/releve";

/** Identité minimale d'un fonds récupérée en externe. */
export interface ExternalFund {
  isin: string;
  name: string;
  source: "amf-geco" | "justetf";
  /** best-effort ('opcvm' | 'etf' | null). */
  productType: string | null;
  managementCompany: string | null;
}

const CACHE_TABLE = "investissement_external_fund_cache";
// Un « miss » (source sans réponse pour cet ISIN) n'est pas re-tenté avant ce délai
// — évite de re-frapper une source qui n'a rien, à chaque dépôt du même relevé.
const MISS_TTL_DAYS = 30;

// Version du résolveur. À incrémenter dès qu'un changement peut modifier le NOM
// rendu pour un même ISIN : les entrées des versions antérieures sont alors
// ignorées et re-résolues, sans purge manuelle.
//
// v2 : le garde justETF EXIGE l'ISIN demandé dans le titre de la page (au lieu
// d'énumérer des titres à refuser). Le bump de version est ce qui invalide les
// entrées produites par l'ancienne logique : sans lui, un nom faux déjà en
// cache (un nom d'ACTION attribué à un ISIN de fonds) continuerait d'arriver
// dans les relevés clients, même avec la logique corrigée.
export const RESOLVER_VERSION = "v2";

// Fraîcheur d'un HIT. Un nom de fonds ne bouge quasiment jamais : ce délai n'est
// pas là pour suivre les renommages, mais pour BORNER LA DURÉE DE VIE D'UNE
// ERREUR que personne n'a remarquée — le cas où la source elle-même se met à
// répondre autre chose, sans qu'aucun correctif de code ne vienne bumper la
// version ci-dessus. Filet de sécurité, donc généreux : le volume est faible
// (16 entrées en huit jours), re-résoudre ne coûte presque rien.
const HIT_TTL_DAYS = 90;

/** Ce qu'on fait d'une ligne de cache : la servir, la sauter, ou la re-résoudre. */
export type CacheVerdict = "hit" | "miss" | "perime";

/**
 * Verdict sur une ligne de cache. Séparée de l'accès base pour être testable
 * sans base — même parti pris que `shapeFreshness`. PURE.
 *
 * Une version de résolveur dépassée l'emporte sur tout le reste, y compris sur
 * un miss récent : le résolveur corrigé trouve peut-être ce que l'ancien ratait.
 */
export function verdictCache(
  row: { miss: boolean; resolved_at: string; resolver_version: string | null },
  now: number = Date.now(),
): CacheVerdict {
  if (row.resolver_version !== RESOLVER_VERSION) return "perime";
  const ageMs = now - new Date(row.resolved_at).getTime();
  if (Number.isNaN(ageMs)) return "perime"; // date illisible : on ne parie pas dessus
  const ttlJours = row.miss ? MISS_TTL_DAYS : HIT_TTL_DAYS;
  if (ageMs > ttlJours * 86_400_000) return "perime";
  return row.miss ? "miss" : "hit";
}
// Plafond dur d'appels externes réellement émis par requête : les appels HTTP,
// bien que 0-token, sont une ressource — on borne la latence et l'exposition à
// l'abus. Au-delà, les ISIN restants ne sont pas résolus (identité à la main).
const MAX_EXTERNAL_FETCH = 15;
// Timeout court par appel : la source doit répondre vite ou on abandonne.
const FETCH_TIMEOUT_MS = 4000;

const BROWSER_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  "Accept-Language": "fr-FR,fr;q=0.9",
};

// Résolution exacte par ISIN en 2 temps :
// shareByCmpCodeParPrincp/{ISIN} → cmpId, puis compartment/{cmpId} → cmpNom.
// ⚠️ NE PAS utiliser getCompartmentsBycriteria?globalFilter=ISIN : ce endpoint
// fait une recherche LARGE (il renvoie des fonds sans rapport pour un ISIN),
// il attacherait un mauvais nom. Le chemin part/compartiment est EXACT.
const GECO_SHARE = "https://geco.amf-france.org/back-office/funds/shareByCmpCodeParPrincp/";
const GECO_COMPARTMENT = "https://geco.amf-france.org/back-office/funds/compartment/";
const JUSTETF_PROFILE = "https://www.justetf.com/fr/etf-profile.html?isin=";

// ── Parseurs PURS (testables sans réseau) ──────────────────────────────────

/** cmpId de la part depuis la réponse shareByCmpCodeParPrincp (ou null). PURE. */
export function parseGecoShareId(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const id = (data as { cmpId?: unknown }).cmpId;
  return typeof id === "string" && id.trim() ? id.trim() : null;
}

/** Compartiment brut renvoyé par GECO (endpoint compartment/{cmpId}). */
interface GecoCompartment {
  cmpNom?: unknown;
  gestionnaire?: unknown;
  societeGestion?: unknown;
}

/**
 * Identité d'un ISIN FR depuis la réponse compartment/{cmpId} : nom (cmpNom) +
 * société de gestion (gestionnaire). Null si nom absent. Fonction PURE.
 */
export function parseGecoCompartment(data: unknown, isin: string): ExternalFund | null {
  if (!data || typeof data !== "object") return null;
  const c = data as GecoCompartment;
  const name = (typeof c.cmpNom === "string" ? c.cmpNom : "").trim();
  if (!name) return null;
  const company = (
    (typeof c.gestionnaire === "string" && c.gestionnaire) ||
    (typeof c.societeGestion === "string" && c.societeGestion) ||
    ""
  ).trim();
  return {
    isin: isin.toUpperCase(),
    name: name.slice(0, 160),
    source: "amf-geco",
    productType: "opcvm",
    managementCompany: company || null,
  };
}

/**
 * Extrait le nom de l'ETF du <title> d'une page profil justETF. Le titre a la
 * forme « <Nom> | <ticker> | <ISIN> » : on prend le segment avant le premier
 * séparateur, purgé des mentions résiduelles. Null si introuvable. PURE.
 *
 * L'ISIN demandé DOIT figurer dans le titre. Un ISIN inconnu ne rend pas une
 * page d'erreur : justETF redirige vers son moteur de recherche, qui répond 200
 * avec le titre « Sélecteur d'ETF et comparaisons d'ETF | justETF ». La liste de
 * titres génériques ne l'attrapait pas, et ce libellé de page arrivait jusque
 * dans le relevé du client, présenté comme le nom de son fonds. Exiger l'ISIN
 * ferme la famille entière plutôt que ce cas-là : une vraie page profil le
 * porte toujours, aucune page de repli ne le porte.
 */
export function parseJustEtfName(html: string, isin?: string): string | null {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html || "");
  if (!m) return null;
  const raw = m[1]
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .trim();
  if (isin && !raw.toUpperCase().includes(isin.toUpperCase())) return null;
  // Segment avant le premier séparateur « | » ou « - justETF ».
  let name = raw.split("|")[0].replace(/\bjustetf\b.*$/i, "").trim();
  name = name.replace(/[\s|·–—-]+$/,"").trim();
  // Un titre générique (page d'accueil, erreur) ne porte pas de nom de fonds.
  if (name.length < 4 || /^justetf/i.test(name) || /page introuvable|not found|error/i.test(name)) {
    return null;
  }
  return name.slice(0, 160);
}

// ── Couche réseau (best-effort, bornée) ─────────────────────────────────────

async function timedFetch(url: string, init?: RequestInit): Promise<Response | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** GECO : identité d'un OPCVM FR par ISIN, en 2 appels (part → compartiment).
 *  Null si indisponible ou ISIN inconnu de GECO. */
async function fetchGeco(isin: string): Promise<ExternalFund | null> {
  const headers = { ...BROWSER_HEADERS, Accept: "application/json", Referer: "https://geco.amf-france.org/" };
  // 1) La part → son cmpId.
  const shareResp = await timedFetch(`${GECO_SHARE}${encodeURIComponent(isin)}`, { headers });
  if (!shareResp || !shareResp.ok) return null;
  let cmpId: string | null = null;
  try {
    const txt = (await shareResp.text()).trim();
    if (txt && txt !== "null" && txt !== "{}") cmpId = parseGecoShareId(JSON.parse(txt));
  } catch {
    return null;
  }
  if (!cmpId) return null;
  // 2) Le compartiment → le nom.
  const compResp = await timedFetch(`${GECO_COMPARTMENT}${encodeURIComponent(cmpId)}`, { headers });
  if (!compResp || !compResp.ok) return null;
  try {
    return parseGecoCompartment(await compResp.json(), isin);
  } catch {
    return null;
  }
}

/** justETF : nom d'un ETF par ISIN (page profil, extraction du <title>). */
async function fetchJustEtf(isin: string): Promise<ExternalFund | null> {
  const resp = await timedFetch(`${JUSTETF_PROFILE}${encodeURIComponent(isin)}`, {
    headers: { ...BROWSER_HEADERS, Accept: "text/html", Referer: "https://www.justetf.com/fr/" },
  });
  if (!resp || !resp.ok) return null;
  const html = await resp.text().catch(() => "");
  const name = parseJustEtfName(html, isin);
  if (!name) return null;
  return { isin: isin.toUpperCase(), name, source: "justetf", productType: "etf", managementCompany: null };
}

/** Résout l'identité d'UN ISIN en externe (sans cache). Null si rien. */
async function fetchExternal(isin: string): Promise<ExternalFund | null> {
  // Les OPCVM/ETF domiciliés en France passent par GECO (source officielle AMF) ;
  // le reste (ETF étrangers surtout) par justETF.
  return isin.toUpperCase().startsWith("FR") ? fetchGeco(isin) : fetchJustEtf(isin);
}

// ── Cache + orchestration ───────────────────────────────────────────────────

/** Lit le cache pour un lot d'ISIN → { isin: {name, source, ...} | null(miss récent) }. */
async function readCache(isins: string[]): Promise<Map<string, ExternalFund | "miss">> {
  const out = new Map<string, ExternalFund | "miss">();
  if (isins.length === 0) return out;
  try {
    const { data } = await db
      .from(CACHE_TABLE)
      .select("isin, name, source, product_type, management_company, miss, resolved_at, resolver_version")
      .in("isin", isins);
    for (const row of data ?? []) {
      const verdict = verdictCache({
        miss: Boolean(row.miss),
        resolved_at: row.resolved_at as string,
        resolver_version: (row.resolver_version as string | null) ?? null,
      });
      // « perime » : absent de la map → l'appelant le remet dans les ISIN à
      // résoudre en live. Vaut pour un miss dépassé comme pour un hit trop vieux
      // ou produit par une version antérieure du résolveur.
      if (verdict === "perime") continue;
      if (verdict === "miss") {
        out.set(row.isin as string, "miss");
        continue;
      }
      if (row.name) {
        out.set(row.isin as string, {
          isin: row.isin as string,
          name: row.name as string,
          source: (row.source as ExternalFund["source"]) ?? "amf-geco",
          productType: (row.product_type as string | null) ?? null,
          managementCompany: (row.management_company as string | null) ?? null,
        });
      }
    }
  } catch {
    /* cache illisible : on résout tout en live, best-effort */
  }
  return out;
}

/** Écrit les résolutions (hits + miss) dans le cache. Best-effort, non bloquant. */
async function writeCache(rows: { isin: string; fund: ExternalFund | null }[]): Promise<void> {
  if (rows.length === 0) return;
  const payload = rows.map(({ isin, fund }) => ({
    isin,
    name: fund?.name ?? null,
    source: fund?.source ?? null,
    product_type: fund?.productType ?? null,
    management_company: fund?.managementCompany ?? null,
    miss: fund === null,
    resolved_at: new Date().toISOString(),
    // Sans cette colonne, une entrée écrite aujourd'hui serait relue comme
    // périmée à chaque dépôt (version null ≠ RESOLVER_VERSION) : le cache ne
    // servirait plus jamais à rien.
    resolver_version: RESOLVER_VERSION,
  }));
  try {
    await db.from(CACHE_TABLE).upsert(payload, { onConflict: "isin" });
  } catch {
    /* écriture cache ignorée : sans effet fonctionnel (juste re-fetch au prochain dépôt) */
  }
}

/**
 * Résout en externe l'identité d'un lot d'ISIN hors catalogue. Cache d'abord ;
 * seuls les ISIN inconnus (et miss expirés) sont récupérés en live, dans la limite
 * de MAX_EXTERNAL_FETCH (borne de latence/abus) et en parallèle. Renvoie une Map
 * des ISIN RÉSOLUS (nom disponible). N'échoue jamais.
 */
export async function resolveExternalFunds(isinsRaw: string[]): Promise<Map<string, ExternalFund>> {
  const resolved = new Map<string, ExternalFund>();
  const isins = Array.from(new Set(isinsRaw.map((i) => i.trim().toUpperCase()))).filter(isValidIsin);
  if (isins.length === 0) return resolved;

  const cache = await readCache(isins);
  const toFetch: string[] = [];
  for (const isin of isins) {
    const c = cache.get(isin);
    if (c && c !== "miss") resolved.set(isin, c); // hit
    else if (c === "miss") continue;              // miss récent : on saute
    else toFetch.push(isin);                       // inconnu / miss expiré
  }

  const batch = toFetch.slice(0, MAX_EXTERNAL_FETCH);
  if (batch.length > 0) {
    const results = await Promise.all(batch.map((isin) => fetchExternal(isin)));
    const cacheRows: { isin: string; fund: ExternalFund | null }[] = [];
    batch.forEach((isin, i) => {
      const fund = results[i];
      cacheRows.push({ isin, fund });
      if (fund) resolved.set(isin, fund);
    });
    await writeCache(cacheRows);
  }
  return resolved;
}
