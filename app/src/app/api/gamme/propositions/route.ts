import { NextResponse } from "next/server";
import { getPg } from "@/lib/db/engine";
import { listerPropositions } from "@/lib/gamme/donnees";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Contrats proposés à l'ajout : catalogue public et référentiel de contrats. */
export async function GET() {
  return NextResponse.json({ data: await listerPropositions(await getPg()) });
}
