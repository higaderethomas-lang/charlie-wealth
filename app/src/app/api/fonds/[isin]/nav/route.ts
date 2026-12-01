import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import type { NavPoint, NavResponse } from "@/lib/types";
import { dbFailure } from "@/lib/apiError";

export const dynamic = "force-dynamic";

// Même espace d'identifiants que la route sœur /api/funds/[isin] : la base ne
// porte pas que des ISIN à 12 caractères (SCPI, non coté, fonds euros — 6 578
// lignes, dont 129 avec un historique de VL totalisant ~28 700 points). Le motif
// strict à 12 rejetait tout cet historique en 400 « ISIN invalide », alors que la
// fiche du même fonds, elle, répondait.
const ISIN_RE = /^[A-Z0-9][A-Z0-9_]{1,29}$/i;

// PostgREST plafonne TOUTE réponse à 1 000 lignes, sans erreur ni signal : un
// simple `Math.min(2000, …)` serait inerte (?limit=2000 rendrait 1 000 points).
// On pagine donc par tranches de 1 000 pour tenir réellement le plafond annoncé.
const PG_PAGE = 1000;
const MAX_POINTS = 5000;
const DEFAULT_POINTS = 500;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** true si `s` est une date calendaire RÉELLE au format AAAA-MM-JJ (2026-02-31 → false). */
function isIsoDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// GET /api/fonds/[isin]/nav?from=YYYY-MM-DD&to=YYYY-MM-DD&limit=500
// Retourne l'historique de VL depuis investissement_fund_prices.
// Trié par date croissante — prêt pour un graphique temps-réel.
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ isin: string }> }
): Promise<NextResponse> {
  // C'est cette route que vise une énumération de fiches une à une.

  const { isin } = await params;

  if (!ISIN_RE.test(isin)) {
    return NextResponse.json({ error: "ISIN invalide" }, { status: 400 });
  }

  const upper = isin.toUpperCase();
  const sp = req.nextUrl.searchParams;

  const from  = sp.get("from");
  const to    = sp.get("to");

  // `from`/`to` partaient TELS QUELS dans .gte()/.lte() : `?from=notadate` faisait
  // échouer Postgres et sortait en 500 { error: "db_failed" } — la seule 500
  // déclenchable par une saisie sur les 49 routes. On valide avant la requête.
  for (const [name, value] of [["from", from], ["to", to]] as const) {
    if (value !== null && !isIsoDate(value)) {
      return NextResponse.json(
        { error: `Paramètre « ${name} » invalide : date attendue au format AAAA-MM-JJ` },
        { status: 400 },
      );
    }
  }

  const limit = Math.min(
    MAX_POINTS,
    Math.max(1, parseInt(sp.get("limit") ?? String(DEFAULT_POINTS), 10) || DEFAULT_POINTS),
  );

  // `source` (text) a été normalisée en `source_id` (smallint) + table de
  // lookup investissement_fund_price_sources, pour gagner du stockage. On
  // ré-embarque le code via la FK pour préserver le contrat NavPoint.source
  // (string | null) côté API.
  const SELECT = "isin, price_date, nav, currency, investissement_fund_price_sources(code)";
  type Row = {
    isin: string;
    price_date: string;
    nav: number;
    currency: string | null;
    investissement_fund_price_sources?: unknown;
  };

  // 🛑 Tri DÉCROISSANT, pas croissant. La route triait par date CROISSANTE puis
  // coupait à `limit` : elle rendait donc les N points les plus ANCIENS, jamais
  // les plus récents, en silence. Mesuré sur FR0000292278 (VL quotidienne courant
  // jusqu'au 2026-08-27) : ?limit=500 rendait 500 points s'arrêtant au 2023-05-11
  // — 3 ans et 3 mois manquants sur un graphe qui se présentait comme complet.
  // On lit donc du plus récent vers le plus ancien, par tranches de PG_PAGE, puis
  // on ré-inverse pour préserver le contrat (série croissante).
  // La pagination est stable : la PK est (isin, price_date), donc à `isin` fixé
  // `price_date` est une clé UNIQUE — le tri suffit à départager (une pagination
  // sans `.order()` sur une clé unique peut sauter ou répéter des lignes).
  const rows: Row[] = [];
  for (let start = 0; start < limit; start += PG_PAGE) {
    const end = Math.min(start + PG_PAGE, limit) - 1;
    let q = db
      .from("investissement_fund_prices")
      .select(SELECT)
      .eq("isin", upper)
      .order("price_date", { ascending: false })
      .range(start, end);

    if (from) q = q.gte("price_date", from);
    if (to)   q = q.lte("price_date", to);

    const { data, error } = await q;
    if (error) return dbFailure("fonds/[isin]/nav", error);

    const chunk = (data ?? []) as unknown as Row[];
    rows.push(...chunk);
    // Tranche incomplète = série épuisée : inutile de redemander la suivante.
    if (chunk.length < end - start + 1) break;
  }
  rows.reverse(); // du plus ancien au plus récent — contrat NavResponse inchangé.

  // Série vide : on distingue « fonds inconnu » (404, comme la route sœur
  // /api/funds/[isin]) de « fonds connu sans historique » (200, série vide).
  // Sonde payée UNIQUEMENT sur ce chemin rare.
  if (rows.length === 0) {
    const { data: known } = await db
      .from("investissement_funds")
      .select("isin")
      .eq("isin", upper)
      .maybeSingle();
    if (!known) {
      return NextResponse.json({ error: "Fonds non trouvé", isin: upper }, { status: 404 });
    }
  }

  // Normalise vers le format NavPoint (nav_date / nav_value).
  // L'embed FK peut arriver en objet ({code}) ou en tableau ([{code}]) selon la
  // façon dont le client type la relation — on gère les deux pour exposer le
  // code source en string (contrat NavPoint.source inchangé).
  const points: NavPoint[] = rows.map((row) => {
    const rel = (row as { investissement_fund_price_sources?: unknown })
      .investissement_fund_price_sources;
    const src = Array.isArray(rel) ? rel[0] : rel;
    const code = (src as { code?: string } | null | undefined)?.code ?? null;
    return {
      isin:      row.isin,
      nav_date:  row.price_date,
      nav_value: row.nav,
      currency:  row.currency ?? "EUR",
      source:    code,
    };
  });

  const response: NavResponse = {
    data:  points,
    isin:  upper,
    count: points.length,
  };

  return NextResponse.json(response, {
    headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=30" },
  });
}
