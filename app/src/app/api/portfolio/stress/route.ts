import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { dbFailure } from "@/lib/apiError";
import type { FactorBetasResponse } from "@/lib/stress";

export const dynamic = "force-dynamic";

const ISIN_RE = /^[A-Z0-9][A-Z0-9_]{1,29}$/;

/**
 * Sensibilité factorielle BRUTE par fonds (bêtas actions / taux / crédit), pour
 * le stress test du portefeuille. Comme /api/portfolio/exposure, la route ne
 * renvoie que ce qui dépend des seuls ISIN : l'agrégation aux poids et
 * l'application des scénarios se font côté client, où les curseurs du conseiller
 * bougent en continu.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {

  const p = req.nextUrl.searchParams;
  const raw = (p.get("isins") ?? "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s) => ISIN_RE.test(s));
  const isins = Array.from(new Set(raw));

  if (isins.length === 0) {
    return NextResponse.json({ error: "Aucun fonds valide" }, { status: 400 });
  }
  // Même plafond que /api/portfolio/analyze : au-delà, ce n'est plus un
  // portefeuille de conseil, et la régression est facturée par fonds.
  if (isins.length > 20) {
    return NextResponse.json({ error: "20 fonds maximum" }, { status: 400 });
  }

  // 3 ans : assez de points pour une régression stable, assez court pour décrire
  // le fonds tel qu'il est géré aujourd'hui.
  const years = Math.min(Math.max(Number(p.get("years")) || 3, 1), 10);

  const { data, error } = await db.rpc("inv_fund_factor_betas", {
    p_isins: isins,
    p_years: years,
  });

  if (error) return dbFailure("portfolio/stress", error);

  return NextResponse.json(data as FactorBetasResponse, {
    headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=300" },
  });
}
