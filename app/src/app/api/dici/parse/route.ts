import { NextRequest, NextResponse } from "next/server";
import { estOrigineLocale, REPONSE_ORIGINE_REFUSEE } from "@/lib/origineLocale";
import { lireDici } from "@/lib/dici/lire";

export const runtime = "nodejs";

// Lecture d'un DICI déposé (analyse de l'existant : fonds hors catalogue).
// Le cœur est dans lib/dici/lire, partagé avec le complément d'une fiche de fonds.
export async function POST(req: NextRequest) {
  // Un appel peut être facturé (IA) : réservé à l'outil local.
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });
  let body: { file_base64?: string; fields?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Requête illisible" }, { status: 400 });
  }
  if (!body.file_base64) return NextResponse.json({ error: "file_base64 requis" }, { status: 400 });
  const r = await lireDici(body.file_base64, body.fields);
  if (!r.ok) {
    return NextResponse.json(
      { error: r.error, message: r.error, code: r.code, ...(r.max_mb ? { max_mb: r.max_mb } : {}) },
      { status: r.status },
    );
  }
  return NextResponse.json(r.fiche);
}
