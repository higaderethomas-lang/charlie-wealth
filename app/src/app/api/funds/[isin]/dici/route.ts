import { NextResponse } from "next/server";
import { getPg } from "@/lib/db/engine";
import { estOrigineLocale, REPONSE_ORIGINE_REFUSEE } from "@/lib/origineLocale";
import { lireDici } from "@/lib/dici/lire";
import { completerFonds, DiciAutreFonds, LIBELLES_DICI } from "@/lib/dici/completer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ isin: string }> };

/** Complète la fiche d'un fonds avec son DICI : seuls les champs vides sont remplis. */
export async function POST(req: Request, { params }: Ctx) {
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });
  const isin = (await params).isin.toUpperCase();
  const corps = (await req.json().catch(() => ({}))) as { file_base64?: unknown };
  if (typeof corps.file_base64 !== "string" || !corps.file_base64) {
    return NextResponse.json({ message: "Aucun fichier reçu." }, { status: 400 });
  }
  // Lecture complète (IA) si une clé est là ; sinon la lecture du texte suffit aux frais et au SRI.
  let lecture = await lireDici(corps.file_base64);
  if (!lecture.ok && lecture.code === "sans_cle") lecture = await lireDici(corps.file_base64, "fees");
  if (!lecture.ok) {
    const message =
      lecture.code === "not_pdf"
        ? "Ce fichier n'est pas un PDF."
        : lecture.code === "too_large"
          ? "Ce fichier est trop volumineux pour un DICI."
          : lecture.code === "sans_cle"
            ? "Ce DICI n'a pas pu être lu sans IA. Ajoutez une clé IA dans Réglages pour le lire."
            : lecture.code === "unreadable"
              ? "Ce document n'a pas pu être lu."
              : "La lecture par l'IA est indisponible pour l'instant. Recommencez plus tard.";
    return NextResponse.json({ code: lecture.code, message }, { status: lecture.status });
  }
  try {
    const champs = await completerFonds(await getPg(), isin, lecture.fiche);
    if (champs === null) return NextResponse.json({ message: "Ce fonds n'est pas dans votre base." }, { status: 404 });
    return NextResponse.json({ champs, libelles: champs.map((c) => LIBELLES_DICI[c]) });
  } catch (e) {
    if (e instanceof DiciAutreFonds) return NextResponse.json({ code: "autre_fonds", message: e.message }, { status: 409 });
    throw e;
  }
}
