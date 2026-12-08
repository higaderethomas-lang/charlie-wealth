import { NextResponse } from "next/server";
import { getPg } from "@/lib/db/engine";
import { resumeProvenance } from "@/lib/provenance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RE_ISIN = /^[A-Z0-9][A-Z0-9_]{1,29}$/;

/** Sources et dates des chiffres d'un ensemble de fonds (portefeuille proposé ou détenu). */
export async function POST(req: Request) {
  const corps = (await req.json().catch(() => null)) as { isins?: unknown } | null;
  const isins = Array.isArray(corps?.isins)
    ? [...new Set(corps.isins.filter((i): i is string => typeof i === "string").map((i) => i.toUpperCase()))]
        .filter((i) => RE_ISIN.test(i))
        .slice(0, 200)
    : [];
  return NextResponse.json({ lignes: await resumeProvenance(await getPg(), isins) });
}
