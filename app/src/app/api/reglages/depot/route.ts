import { NextResponse } from "next/server";
import { getPg } from "@/lib/db/engine";
import { estOrigineLocale, REPONSE_ORIGINE_REFUSEE } from "@/lib/origineLocale";
import { ErreurDepot, lireFichier, TAILLE_MAX_OCTETS } from "@/lib/depot/lecture";
import { correspondanceQuantalys, estQuantalys } from "@/lib/depot/quantalys";
import { convertir } from "@/lib/depot/conversion";
import { clientOuErreur, ErreurIa, proposerCorrespondance } from "@/lib/depot/ia";
import { creerSession } from "@/lib/depot/session";
import type { Correspondance } from "@/lib/depot/correspondance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MSG_TROP_GROS = "Ce fichier est trop volumineux (30 Mo maximum).";

export async function POST(req: Request) {
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ code: "fichier_absent", message: "Aucun fichier reçu." }, { status: 400 });
  }
  const fichier = form.get("fichier");
  if (!(fichier instanceof File)) {
    return NextResponse.json({ code: "fichier_absent", message: "Aucun fichier reçu." }, { status: 400 });
  }
  if (fichier.size > TAILLE_MAX_OCTETS) {
    return NextResponse.json({ code: "trop_volumineux", message: MSG_TROP_GROS }, { status: 413 });
  }

  try {
    const tableau = lireFichier(new Uint8Array(await fichier.arrayBuffer()), fichier.name);

    let correspondance: Correspondance;
    if (estQuantalys(tableau.entetes)) {
      correspondance = correspondanceQuantalys(tableau.entetes);
    } else {
      try {
        correspondance = await proposerCorrespondance(tableau, await clientOuErreur());
      } catch (e) {
        if (e instanceof ErreurIa && e.code === "sans_cle") {
          return NextResponse.json(
            {
              code: "format_inconnu",
              message: "Ce format n'est pas reconnu. Ajoutez une clé IA plus bas pour qu'il soit lu automatiquement.",
            },
            { status: 422 },
          );
        }
        throw e;
      }
    }

    const { fonds, ecarts, alertes, dateDonnees } = convertir(tableau, correspondance);

    const pg = await getPg();
    const isins = fonds.map((f) => f.isin);
    const { rows } = isins.length
      ? await pg.query<{ isin: string }>("SELECT isin FROM investissement_funds WHERE isin = ANY($1::text[])", [isins])
      : { rows: [] as { isin: string }[] };
    const dejaEnBase = rows.length;

    // Tous les écarts, comptés par motif (un fonds gardé peut avoir un champ hors bornes).
    const ecartes: Record<string, number> = {};
    for (const e of ecarts) ecartes[e.motif] = (ecartes[e.motif] ?? 0) + 1;

    const utilisees = new Set<string>(correspondance.lignes.map((l) => l.colonne));
    if (correspondance.dateDonnees) utilisees.add(correspondance.dateDonnees.colonne);
    const colonnesIgnorees = tableau.entetes.filter((h) => !utilisees.has(h));

    const jeton = creerSession({ tableau, nomFichier: fichier.name, origine: correspondance.origine });

    return NextResponse.json({
      jeton,
      origine: correspondance.origine,
      correspondance,
      colonnesIgnorees,
      exemples: fonds.slice(0, 2),
      bilan: { lus: fonds.length, nouveaux: fonds.length - dejaEnBase, dejaEnBase, ecartes },
      alertes,
      entetes: tableau.entetes,
      dateDonnees,
    });
  } catch (e) {
    if (e instanceof ErreurDepot) {
      return NextResponse.json(
        { code: e.code, message: e.message },
        { status: e.code === "trop_volumineux" ? 413 : 400 },
      );
    }
    if (e instanceof ErreurIa) {
      return NextResponse.json({ code: e.code, message: e.message }, { status: 502 });
    }
    return NextResponse.json(
      { code: "lecture_impossible", message: "Ce fichier n'a pas pu être traité." },
      { status: 500 },
    );
  }
}
