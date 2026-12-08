import { NextResponse } from "next/server";
import { getPg } from "@/lib/db/engine";
import { estOrigineLocale, REPONSE_ORIGINE_REFUSEE } from "@/lib/origineLocale";
import { DossierInvalide, lireDossier, modifierDossier, supprimerDossier } from "@/lib/dossiers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const INTROUVABLE = { message: "Ce dossier n'existe plus." };

export async function GET(req: Request, { params }: Ctx) {
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });
  const d = await lireDossier(await getPg(), (await params).id);
  return d ? NextResponse.json(d) : NextResponse.json(INTROUVABLE, { status: 404 });
}

export async function PUT(req: Request, { params }: Ctx) {
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });
  const corps = (await req.json().catch(() => ({}))) as { nom?: unknown; contenu?: unknown };
  try {
    const d = await modifierDossier(await getPg(), (await params).id, corps);
    return d ? NextResponse.json(d) : NextResponse.json(INTROUVABLE, { status: 404 });
  } catch (e) {
    if (e instanceof DossierInvalide) return NextResponse.json({ message: e.message }, { status: 400 });
    throw e;
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });
  const ok = await supprimerDossier(await getPg(), (await params).id);
  return ok ? NextResponse.json({ supprime: true }) : NextResponse.json(INTROUVABLE, { status: 404 });
}
