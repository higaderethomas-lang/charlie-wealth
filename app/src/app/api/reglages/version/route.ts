import { NextResponse } from "next/server";
import { estOrigineLocale, REPONSE_ORIGINE_REFUSEE } from "@/lib/origineLocale";
import { etatVersion, mettreAJour } from "@/lib/miseAJour";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await etatVersion());
}

export async function POST(req: Request) {
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });
  const r = await mettreAJour();
  return NextResponse.json(r, { status: r.ok ? 200 : 409 });
}
