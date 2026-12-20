import { NextResponse } from "next/server";
import { getPg } from "@/lib/db/engine";
import { estOrigineLocale, REPONSE_ORIGINE_REFUSEE } from "@/lib/origineLocale";
import { ajouterContrat, listerGamme, retirerContrat, type OrigineGamme } from "@/lib/gamme/donnees";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ORIGINES: OrigineGamme[] = ["catalogue", "referentiel", "manuel"];

/** La gamme du cabinet. */
export async function GET() {
  return NextResponse.json({ data: await listerGamme(await getPg()) });
}

/** Ajoute un contrat : `{ assureur, contrat, origine }`. */
export async function POST(req: Request) {
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });
  let corps: { assureur?: unknown; contrat?: unknown; origine?: unknown };
  try {
    corps = await req.json();
  } catch {
    return NextResponse.json({ code: "requete_invalide", message: "Requête illisible." }, { status: 400 });
  }
  const assureur = typeof corps.assureur === "string" ? corps.assureur.trim() : "";
  const contrat = typeof corps.contrat === "string" ? corps.contrat.trim() : "";
  const origine = ORIGINES.find((o) => o === corps.origine);
  if (!assureur || !contrat || !origine) {
    return NextResponse.json(
      { code: "requete_invalide", message: "Indiquez l'assureur et le nom du contrat." },
      { status: 400 },
    );
  }
  const r = await ajouterContrat(await getPg(), { assureur, contrat, origine });
  if ("existe" in r) return NextResponse.json({ code: "existe", proposition: r.existe }, { status: 409 });
  return NextResponse.json(r);
}

/** Retire un contrat de la gamme, et sa liste : `?cle=`. */
export async function DELETE(req: Request) {
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });
  const cle = new URL(req.url).searchParams.get("cle");
  if (!cle) return NextResponse.json({ code: "requete_invalide", message: "Contrat absent." }, { status: 400 });
  await retirerContrat(await getPg(), cle);
  return NextResponse.json({ ok: true });
}
