import { NextResponse } from "next/server";
import { getPg } from "@/lib/db/engine";
import { estOrigineLocale, REPONSE_ORIGINE_REFUSEE } from "@/lib/origineLocale";
import { ErreurDepot, lireFichier, TAILLE_MAX_OCTETS } from "@/lib/depot/lecture";
import { correspondanceCharlie, estFormatCharlie } from "@/lib/depot/formatCharlie";
import { convertir } from "@/lib/depot/conversion";
import { clientOuErreur, ErreurIa, proposerCorrespondance } from "@/lib/depot/ia";
import { creerSession } from "@/lib/depot/session";
import type { Correspondance } from "@/lib/depot/correspondance";
import { devinerCorrespondance } from "@/lib/depot/devinette";
import { fondsAbsents } from "@/lib/depot/ecriture";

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
    // Format inconnu lu sans IA (pas de clé, ou IA en échec) : proposition d'après
    // les noms de colonnes, que le CGP vérifie et complète dans l'aperçu.
    let note: string | null = null;
    if (estFormatCharlie(tableau.entetes)) {
      correspondance = correspondanceCharlie(tableau.entetes);
    } else {
      try {
        correspondance = await proposerCorrespondance(tableau, await clientOuErreur());
      } catch (e) {
        if (!(e instanceof ErreurIa)) throw e;
        correspondance = devinerCorrespondance(tableau);
        note =
          e.code === "sans_cle"
            ? "Format lu d'après les noms de colonnes. Vérifiez chaque correspondance et ajoutez les champs manquants avant de valider."
            : "L'IA n'a pas pu lire ce format : il a été lu d'après les noms de colonnes. Vérifiez chaque correspondance avant de valider.";
      }
    }

    const { fonds, ecarts, alertes, dateDonnees } = convertir(tableau, correspondance);

    const pg = await getPg();
    const isins = fonds.map((f) => f.isin);
    const { rows } = isins.length
      ? await pg.query<{ isin: string }>("SELECT isin FROM investissement_funds WHERE isin = ANY($1::text[])", [isins])
      : { rows: [] as { isin: string }[] };
    const dejaEnBase = rows.length;
    // Fonds déposés que ce fichier ne cite plus : l'aperçu propose de les retirer
    // (fichier complet du mois), sans jamais le faire d'office.
    const absents = await fondsAbsents(pg, isins);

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
      note,
      correspondance,
      colonnesIgnorees,
      exemples: fonds.slice(0, 2),
      bilan: { lus: fonds.length, nouveaux: fonds.length - dejaEnBase, dejaEnBase, absents, ecartes },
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
