import { NextResponse } from "next/server";
import { getPg } from "@/lib/db/engine";
import { estOrigineLocale, REPONSE_ORIGINE_REFUSEE } from "@/lib/origineLocale";
import { ErreurDepot, lireFichier, TAILLE_MAX_OCTETS } from "@/lib/depot/lecture";
import { ecrireHistorique, lireHistorique } from "@/lib/vl/historique";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ILLISIBLE = "Aucune colonne de dates et de valeurs liquidatives n'a été reconnue dans ce fichier.";

/**
 * Import d'un historique de VL. Champ `fichier` (CSV ou Excel) ; champ `isin`
 * facultatif : le fonds visé quand le fichier n'a pas de colonne ISIN.
 */
export async function POST(req: Request) {
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ message: "Aucun fichier reçu." }, { status: 400 });
  }
  const fichier = form.get("fichier");
  const isinBrut = form.get("isin");
  const isin = typeof isinBrut === "string" && isinBrut.trim() ? isinBrut.trim().toUpperCase() : undefined;
  if (!(fichier instanceof File)) return NextResponse.json({ message: "Aucun fichier reçu." }, { status: 400 });
  if (fichier.size > TAILLE_MAX_OCTETS) {
    return NextResponse.json({ message: "Ce fichier est trop volumineux (30 Mo maximum)." }, { status: 413 });
  }
  try {
    const t = lireFichier(new Uint8Array(await fichier.arrayBuffer()), fichier.name);
    const lu = lireHistorique(t, isin);
    if (!lu) {
      const message = isin
        ? ILLISIBLE
        : `${ILLISIBLE} Pour un fichier sans colonne ISIN, importez-le depuis la fiche du fonds.`;
      return NextResponse.json({ message }, { status: 422 });
    }
    const { ecrits, inconnus } = await ecrireHistorique(await getPg(), lu.series);
    if (ecrits.length === 0) {
      return NextResponse.json(
        { message: inconnus.length ? "Aucun des fonds de ce fichier n'est dans votre base." : ILLISIBLE },
        { status: 422 },
      );
    }
    return NextResponse.json({ ecrits, inconnus: inconnus.length, lignesIgnorees: lu.lignesIgnorees });
  } catch (e) {
    if (e instanceof ErreurDepot) return NextResponse.json({ message: e.message }, { status: 400 });
    return NextResponse.json({ message: "Ce fichier n'a pas pu être traité." }, { status: 500 });
  }
}
