import { NextResponse } from "next/server";
import { getPg } from "@/lib/db/engine";
import { estOrigineLocale, REPONSE_ORIGINE_REFUSEE } from "@/lib/origineLocale";
import { creerDossier, DossierInvalide, listerDossiers } from "@/lib/dossiers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });
  return NextResponse.json(await listerDossiers(await getPg()));
}

export async function POST(req: Request) {
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });
  const corps = (await req.json().catch(() => ({}))) as { nom?: unknown; contenu?: unknown };
  try {
    return NextResponse.json(await creerDossier(await getPg(), corps.nom, corps.contenu), { status: 201 });
  } catch (e) {
    if (e instanceof DossierInvalide) return NextResponse.json({ message: e.message }, { status: 400 });
    throw e;
  }
}
