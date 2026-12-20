import { NextResponse } from "next/server";
import { getPg } from "@/lib/db/engine";
import { estOrigineLocale, REPONSE_ORIGINE_REFUSEE } from "@/lib/origineLocale";
import { enregistrerListe, lireContratGamme } from "@/lib/gamme/donnees";
import { consommerSessionListe, lireSessionListe } from "@/lib/gamme/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EXPIRE = { code: "depot_expire", message: "Ce dépôt a expiré. Déposez le fichier à nouveau." };

/** Valide l'aperçu : la liste de l'assureur remplace celle du contrat. Corps `{ jeton }`. */
export async function POST(req: Request) {
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });
  let corps: { jeton?: unknown };
  try {
    corps = await req.json();
  } catch {
    return NextResponse.json({ code: "requete_invalide", message: "Requête illisible." }, { status: 400 });
  }
  const jeton = typeof corps.jeton === "string" ? corps.jeton : null;
  const session = jeton ? lireSessionListe(jeton) : null;
  if (!jeton || !session) return NextResponse.json(EXPIRE, { status: 410 });

  const pg = await getPg();
  if (!(await lireContratGamme(pg, session.cle))) {
    consommerSessionListe(jeton);
    return NextResponse.json({ code: "contrat_absent", message: "Ce contrat n'est plus dans votre gamme." }, { status: 404 });
  }
  await enregistrerListe(pg, session.cle, session.isins, session.nomFichier);
  consommerSessionListe(jeton);
  return NextResponse.json({ cle: session.cle });
}
