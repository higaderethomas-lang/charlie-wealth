import { NextResponse } from "next/server";
import { getPg } from "@/lib/db/engine";
import { estOrigineLocale, REPONSE_ORIGINE_REFUSEE } from "@/lib/origineLocale";
import { validerCorrespondance } from "@/lib/depot/correspondance";
import { convertir } from "@/lib/depot/conversion";
import { classerParRegles, deriverChamps, type Classement } from "@/lib/depot/categories";
import { classerCategories, clientOuErreur } from "@/lib/depot/ia";
import { ecrireFonds, ucGammeIntrouvables } from "@/lib/depot/ecriture";
import { consommerSession, lireSession } from "@/lib/depot/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });

  let corps: { jeton?: unknown; correspondance?: unknown; retirerAbsents?: unknown };
  try {
    corps = await req.json();
  } catch {
    return NextResponse.json({ code: "requete_invalide", message: "Requête illisible." }, { status: 400 });
  }

  const session = typeof corps.jeton === "string" ? lireSession(corps.jeton) : null;
  if (!session || typeof corps.jeton !== "string") {
    return NextResponse.json(
      { code: "depot_expire", message: "Ce dépôt a expiré. Déposez le fichier à nouveau." },
      { status: 410 },
    );
  }

  let correspondance;
  try {
    correspondance = validerCorrespondance(corps.correspondance, session.tableau.entetes);
  } catch (e) {
    return NextResponse.json(
      { code: "correspondance_invalide", message: e instanceof Error ? e.message : "Correspondance invalide." },
      { status: 400 },
    );
  }

  const { fonds, ecarts, dateDonnees } = convertir(session.tableau, correspondance);
  const ecartes: Record<string, number> = {};
  for (const e of ecarts) ecartes[e.motif] = (ecartes[e.motif] ?? 0) + 1;

  // Classement par l'IA seulement pour un format lu par l'IA ; tout échec retombe sur les règles.
  let classement: (cat: string) => Classement = classerParRegles;
  if (session.origine === "ia") {
    try {
      const categories = [...new Set(fonds.map((f) => f.category).filter((c): c is string => typeof c === "string" && c.trim() !== ""))];
      if (categories.length > 0) {
        const table = await classerCategories(categories, await clientOuErreur());
        classement = (cat) => table[cat] ?? classerParRegles(cat);
      }
    } catch {
      classement = classerParRegles;
    }
  }
  const derives = deriverChamps(fonds, classement);

  try {
    const pg = await getPg();
    const { ajoutes, misAJour, retires } = await ecrireFonds(
      pg,
      derives,
      {
        source: session.origine === "charlie" ? "charlie" : "import",
        nomFichier: session.nomFichier,
        dateDonnees,
      },
      { retirerAbsents: corps.retirerAbsents === true },
    );
    consommerSession(corps.jeton);
    return NextResponse.json({ ajoutes, misAJour, retires, ucGammeIntrouvables: await ucGammeIntrouvables(pg), ecartes });
  } catch {
    return NextResponse.json(
      { code: "ecriture_impossible", message: "L'enregistrement a échoué. Aucun fonds n'a été modifié." },
      { status: 500 },
    );
  }
}
