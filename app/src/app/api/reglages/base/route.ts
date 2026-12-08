import { NextResponse } from "next/server";
import { getPg } from "@/lib/db/engine";
import { estOrigineLocale, REPONSE_ORIGINE_REFUSEE } from "@/lib/origineLocale";
import { etatBase, reinitialiserFonds } from "@/lib/depot/ecriture";
import { nombreFondsDemo } from "@/lib/demo/fondsDemo";
import { derniereSauvegarde } from "@/lib/sauvegarde";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const pg = await getPg();
  return NextResponse.json({
    ...(await etatBase(pg)),
    nbDemo: await nombreFondsDemo(pg),
    derniereSauvegarde: await derniereSauvegarde(),
  });
}

export async function DELETE(req: Request) {
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });
  const supprimes = await reinitialiserFonds(await getPg());
  return NextResponse.json({ supprimes });
}
