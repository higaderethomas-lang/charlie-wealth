import { NextResponse } from "next/server";
import { getPg } from "@/lib/db/engine";
import { estOrigineLocale, REPONSE_ORIGINE_REFUSEE } from "@/lib/origineLocale";
import {
  derniereSauvegarde,
  exporterDonnees,
  lireSauvegarde,
  noterSauvegarde,
  restaurerDonnees,
  SauvegardeInvalide,
} from "@/lib/sauvegarde";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ derniere: await derniereSauvegarde() });
}

/**
 * Les données de la base à sauvegarder. POST et non GET : un autre site ouvert
 * dans le navigateur ne peut pas les demander (contrôle de l'origine). L'écran y
 * ajoute ce que garde le navigateur, puis enregistre le fichier.
 */
export async function POST(req: Request) {
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });
  const pg = await getPg();
  const s = await exporterDonnees(pg);
  await noterSauvegarde();
  return NextResponse.json(s, { headers: { "Cache-Control": "no-store" } });
}

/** Restaure une sauvegarde : fonds et réglages remplacés, clé IA conservée. */
export async function PUT(req: Request) {
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });
  let s;
  try {
    s = lireSauvegarde(await req.json());
  } catch {
    return NextResponse.json(
      { code: "sauvegarde_illisible", message: "Ce fichier n'est pas une sauvegarde de Charlie Wealth. Rien n'a été modifié." },
      { status: 400 },
    );
  }
  try {
    const fonds = await restaurerDonnees(await getPg(), s);
    return NextResponse.json({ fonds });
  } catch (e) {
    const message =
      e instanceof SauvegardeInvalide
        ? "Ce fichier n'est pas une sauvegarde de Charlie Wealth. Rien n'a été modifié."
        : "La restauration a échoué. Votre base n'a pas été modifiée.";
    return NextResponse.json({ code: "restauration_impossible", message }, { status: 400 });
  }
}
