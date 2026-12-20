import { NextResponse } from "next/server";
import { getPg } from "@/lib/db/engine";
import { estOrigineLocale, REPONSE_ORIGINE_REFUSEE } from "@/lib/origineLocale";
import { ErreurDepot, lireLignes, TAILLE_MAX_OCTETS } from "@/lib/depot/lecture";
import { clientOuErreur, designerColonneIsin, ErreurIa } from "@/lib/depot/ia";
import { detecterColonneIsin, extraireIsins, tableauDeListe } from "@/lib/gamme/listeIsin";
import { lireContratGamme, revenirAuCatalogue } from "@/lib/gamme/donnees";
import { creerSessionListe } from "@/lib/gamme/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SANS_ISIN = { code: "sans_isin", message: "Aucune colonne d'ISIN trouvée dans ce fichier." };

/**
 * Dépôt de la liste d'UC d'un contrat (form-data `fichier`, `cle`) : rend un aperçu
 * (lus, trouvés dans les données, non trouvés) et un jeton à valider. Rien n'est écrit.
 */
export async function POST(req: Request) {
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ code: "fichier_absent", message: "Aucun fichier reçu." }, { status: 400 });
  }
  const fichier = form.get("fichier");
  const cle = form.get("cle");
  if (!(fichier instanceof File) || typeof cle !== "string") {
    return NextResponse.json({ code: "fichier_absent", message: "Aucun fichier reçu." }, { status: 400 });
  }
  if (fichier.size > TAILLE_MAX_OCTETS) {
    return NextResponse.json(
      { code: "trop_volumineux", message: "Ce fichier est trop volumineux (30 Mo maximum)." },
      { status: 413 },
    );
  }
  const pg = await getPg();
  if (!(await lireContratGamme(pg, cle))) {
    return NextResponse.json({ code: "contrat_absent", message: "Ce contrat n'est pas dans votre gamme." }, { status: 404 });
  }

  try {
    const tableau = tableauDeListe(lireLignes(new Uint8Array(await fichier.arrayBuffer()), fichier.name));
    let colonne = detecterColonneIsin(tableau);
    if (colonne === null) {
      try {
        colonne = await designerColonneIsin(tableau, await clientOuErreur());
      } catch (e) {
        if (!(e instanceof ErreurIa) || e.code !== "sans_cle") throw e;
      }
    }
    if (colonne === null) return NextResponse.json(SANS_ISIN, { status: 422 });

    const { isins, ignorees } = extraireIsins(tableau, colonne);
    if (!isins.length) return NextResponse.json(SANS_ISIN, { status: 422 });
    const { rows } = await pg.query<{ isin: string }>(
      "SELECT isin FROM investissement_funds WHERE isin = ANY($1::text[])",
      [isins],
    );
    const trouves = new Set(rows.map((r) => r.isin));
    const jeton = creerSessionListe({ cle, isins, nomFichier: fichier.name });
    return NextResponse.json({
      jeton,
      lus: isins.length,
      trouves: trouves.size,
      nonTrouves: isins.filter((i) => !trouves.has(i)),
      ignorees,
      nomFichier: fichier.name,
    });
  } catch (e) {
    if (e instanceof ErreurDepot) {
      return NextResponse.json(
        { code: e.code, message: e.message },
        { status: e.code === "trop_volumineux" ? 413 : 400 },
      );
    }
    if (e instanceof ErreurIa) return NextResponse.json({ code: e.code, message: e.message }, { status: 502 });
    return NextResponse.json(
      { code: "lecture_impossible", message: "Ce fichier n'a pas pu être traité." },
      { status: 500 },
    );
  }
}

/** Revenir au catalogue : supprime la liste déposée du contrat (`?cle=`). */
export async function DELETE(req: Request) {
  if (!estOrigineLocale(req)) return NextResponse.json(REPONSE_ORIGINE_REFUSEE, { status: 403 });
  const cle = new URL(req.url).searchParams.get("cle");
  if (!cle) return NextResponse.json({ code: "requete_invalide", message: "Contrat absent." }, { status: 400 });
  await revenirAuCatalogue(await getPg(), cle);
  return NextResponse.json({ ok: true });
}
