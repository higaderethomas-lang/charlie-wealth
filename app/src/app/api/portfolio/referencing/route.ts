import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

// Référencement des supports imposés dans les contrats retenus : pour une ou
// plusieurs clés « Assureur::Contrat » et une liste d'ISIN, renvoie ceux qui
// sont RÉELLEMENT référencés dans AU MOINS UN de ces contrats (même source de
// vérité que le screener : la vue investissement_funds_cgp_ref, colonne
// contracts[]). L'atelier s'en sert pour pastiller « non référencé » les fonds
// absents du périmètre et bloquer la génération tant qu'ils ne sont pas retirés.
//
// L'union est la bonne règle : elle est exactement celle de l'univers construit
// par le moteur (allocationService, `overlaps` sur la liste de contrats). Un
// fonds logeable dans l'un des contrats retenus est logeable, point.
export async function GET(req: NextRequest): Promise<NextResponse> {

  const sp = req.nextUrl.searchParams;
  // `contracts` porte le périmètre multiple, séparé par « ; » — la virgule sert
  // déjà DANS les noms de contrats. `contract` (singulier) reste accepté : les
  // liens déjà en circulation le portent.
  const contracts = [
    ...(sp.get("contracts") ?? "").split(";"),
    ...(sp.get("contract") ?? "").split(";"),
  ]
    .map((s) => s.trim())
    .filter((c) => c.includes("::"));
  const isins = (sp.get("isins") ?? "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);

  // Sans contrat réel (« Assureur::Contrat ») ou sans ISIN : rien à vérifier.
  // Le contrat démo n'a pas de référencement → tout est considéré référencé.
  if (contracts.length === 0 || isins.length === 0) {
    return NextResponse.json({ referenced: isins }, { headers: { "Cache-Control": "private, no-store" } });
  }

  const { data, error } = await db
    .from("investissement_funds_cgp_ref")
    .select("isin")
    .overlaps("contracts", contracts)
    .in("isin", isins);

  if (error) {
    return NextResponse.json({ error: "referencing_lookup_failed" }, { status: 500 });
  }

  const referenced = (data ?? []).map((r) => (r as { isin: string }).isin.toUpperCase());
  return NextResponse.json(
    { referenced },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
