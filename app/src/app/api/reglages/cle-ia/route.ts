import { NextResponse } from "next/server";
import { estOrigineLocale, REPONSE_ORIGINE_REFUSEE } from "@/lib/origineLocale";
import { CLE_IA, invaliderClientIa, masquerCle } from "@/lib/cleIa";
import { ecrireParametre, lireParametre, supprimerParametre } from "@/lib/parametres";
import { verifierCleAnthropic } from "@/lib/verifierCle";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Etat = { presente: boolean; masquee: string | null; source: "reglages" | "environnement" | null };

function nette(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

async function etat(): Promise<Etat> {
  const enBase = nette(await lireParametre<string>(CLE_IA));
  if (enBase) return { presente: true, masquee: masquerCle(enBase), source: "reglages" };
  const env = nette(process.env.ANTHROPIC_API_KEY);
  if (env) return { presente: true, masquee: masquerCle(env), source: "environnement" };
  return { presente: false, masquee: null, source: null };
}

export async function GET() {
  return NextResponse.json(await etat());
}

export async function PUT(req: Request) {
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });
  let corps: { cle?: unknown } = {};
  try {
    corps = await req.json();
  } catch {
    /* corps vide : traité comme une clé vide */
  }
  const cle = nette(corps.cle);
  if (!cle) return NextResponse.json({ code: "cle_vide", message: "Collez une clé IA." }, { status: 400 });

  let valide: boolean;
  try {
    valide = await verifierCleAnthropic(cle);
  } catch {
    return NextResponse.json(
      { code: "verification_impossible", message: "La clé n'a pas pu être vérifiée. Contrôlez votre connexion et recommencez." },
      { status: 502 },
    );
  }
  if (!valide) {
    return NextResponse.json(
      { code: "cle_refusee", message: "Cette clé est refusée par Anthropic. Vérifiez-la et recommencez." },
      { status: 400 },
    );
  }
  await ecrireParametre(CLE_IA, cle);
  invaliderClientIa();
  return NextResponse.json(await etat());
}

export async function DELETE(req: Request) {
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });
  await supprimerParametre(CLE_IA);
  invaliderClientIa();
  return NextResponse.json(await etat());
}
