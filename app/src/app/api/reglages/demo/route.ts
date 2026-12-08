import { NextResponse } from "next/server";
import { getPg } from "@/lib/db/engine";
import { estOrigineLocale, REPONSE_ORIGINE_REFUSEE } from "@/lib/origineLocale";
import { chargerDemo, retirerDemo } from "@/lib/demo/fondsDemo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Charge les fonds de démonstration. */
export async function POST(req: Request) {
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });
  try {
    return NextResponse.json({ charges: await chargerDemo(await getPg()) });
  } catch {
    return NextResponse.json(
      { code: "demo_impossible", message: "Les fonds de démonstration n'ont pas pu être chargés." },
      { status: 500 },
    );
  }
}

/** Retire les fonds de démonstration, et eux seuls. */
export async function DELETE(req: Request) {
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });
  return NextResponse.json({ retires: await retirerDemo(await getPg()) });
}
