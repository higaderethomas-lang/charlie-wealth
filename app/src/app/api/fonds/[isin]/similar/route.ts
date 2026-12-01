import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { feeFracToPct } from "@/lib/format";
import type { SimilarFund, SimilarFundsResponse } from "@/lib/types";
import { dbFailure } from "@/lib/apiError";

export const dynamic = "force-dynamic";

// Même espace d'identifiants que ses routes sœurs (/api/funds/[isin],
// /api/fonds/[isin]/nav) : la base porte 6 578 fonds dont l'identifiant n'est PAS
// un ISIN à 12 caractères (SCPI, non coté, fonds euros). Le motif strict à 12 les
// rejetait en 400 alors que leur fiche, elle, répondait.
const ISIN_RE = /^[A-Z0-9][A-Z0-9_]{1,29}$/i;

// GET /api/fonds/[isin]/similar?limit=6
// Retourne jusqu'à `limit` fonds similaires via RPC get_similar_funds.
// Similarité : même product_type + catégorie/région proches, complétude ≥ 60.
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ isin: string }> }
): Promise<NextResponse> {

  const { isin } = await params;

  if (!ISIN_RE.test(isin)) {
    return NextResponse.json({ error: "ISIN invalide" }, { status: 400 });
  }

  const upper = isin.toUpperCase();
  const limit = Math.min(
    20,
    Math.max(1, parseInt(req.nextUrl.searchParams.get("limit") ?? "6", 10) || 6)
  );

  const { data, error } = await db.rpc("get_similar_funds", {
    p_isin: upper,
    p_limit: limit,
  });

  if (error) return dbFailure("fonds/[isin]/similar", error);

  // Liste vide : on distingue « fonds inconnu » (404, comme les routes sœurs
  // /api/funds/[isin] et /api/fonds/[isin]/nav) de « fonds connu sans voisin »
  // (200, liste vide). Sonde payée UNIQUEMENT sur ce chemin rare.
  if (!data || (data as unknown[]).length === 0) {
    const { data: known } = await db
      .from("investissement_funds")
      .select("isin")
      .eq("isin", upper)
      .maybeSingle();
    if (!known) {
      return NextResponse.json({ error: "Fonds non trouvé", isin: upper }, { status: 404 });
    }
  }

  // Frontière API : frais fraction (DB) → % (le composant affiche via pct()).
  const funds = ((data as unknown as SimilarFund[]) ?? []).map((f) => ({
    ...f,
    ter: feeFracToPct(f.ter),
  }));

  const response: SimilarFundsResponse = {
    data: funds,
    ref_isin: upper,
  };

  return NextResponse.json(response, {
    headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=60" },
  });
}
