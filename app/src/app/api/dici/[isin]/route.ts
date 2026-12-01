import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { dbFailure } from "@/lib/apiError";
import { lireBorne, safePublicFetch } from "@/lib/ssrfGuard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// DICI d'un fonds, servi par Charlie plutôt que par un lien vers l'émetteur.
//
// POURQUOI CE DÉTOUR. Ouvrir `kid_url` dans un onglet ferait sortir le document du
// produit sans rien demander, dans un dispositif construit pour qu'aucun document ne
// s'emporte sans coordonnées (règle produit). Un `window.open` ne peut pas passer par le mur : après la
// soumission du formulaire on n'est plus dans le geste de l'utilisateur, et le navigateur
// bloque l'onglet. En rendant le PDF ici, le DICI se télécharge comme le PowerPoint —
// requête, blob, ancre — et devient donc gardable comme lui.
//
// 🛑 CE N'EST PAS UN PROXY OUVERT. L'URL n'est jamais reçue de l'appelant : elle est lue
// en base à partir de l'ISIN. Sans ça, la route deviendrait un moyen de faire émettre à
// notre serveur des requêtes vers n'importe quelle adresse, y compris interne.

/** Au-delà, on ne relaie pas : un DICI fait quelques centaines de kilo-octets. */
const MAX_BYTES = 15 * 1024 * 1024;

/** Le document vient d'un tiers : il ne doit pas pouvoir faire attendre indéfiniment. */
const TIMEOUT_MS = 15_000;

/** ISIN : 2 lettres, 9 alphanumériques, 1 chiffre de contrôle. */
const ISIN_RE = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ isin: string }> },
): Promise<NextResponse> {

  const { isin: brut } = await ctx.params;
  const isin = (brut ?? "").trim().toUpperCase();
  if (!ISIN_RE.test(isin)) {
    return NextResponse.json({ error: "ISIN invalide." }, { status: 400 });
  }

  const { data, error } = await db
    .from("investissement_funds")
    .select("kid_url, name")
    .eq("isin", isin)
    .maybeSingle();

  if (error) return dbFailure("dici", error);
  if (!data?.kid_url) {
    return NextResponse.json({ error: "Aucun DICI pour ce fonds." }, { status: 404 });
  }

  // 🛑 Le schéma est vérifié même si l'URL vient de NOTRE base : elle y est arrivée par
  // le pipeline de données, donc d'une source qu'on ne contrôle pas. Un `file:` ou un `data:` stocké par
  // accident ferait lire un fichier du serveur.
  let cible: URL;
  try {
    cible = new URL(data.kid_url as string);
  } catch {
    return NextResponse.json({ error: "Lien de DICI illisible." }, { status: 502 });
  }
  if (cible.protocol !== "https:" && cible.protocol !== "http:") {
    return NextResponse.json({ error: "Lien de DICI illisible." }, { status: 502 });
  }

  // 🛑 PAR `safePublicFetch`, PAS PAR `fetch`. Le schéma vérifié plus haut ne dit rien
  // de l'HÔTE : avec `redirect: "follow"`, n'importe quel 302 serait suivi, et un domaine
  // d'émetteur expiré puis racheté, ou une simple redirection, ferait lire au serveur une
  // adresse interne dont il RENVERRAIT le corps. Chaque saut est donc résolu, refusé s'il
  // vise une adresse privée, et la connexion épinglée sur l'adresse validée
  // (cf. `lib/ssrfGuard`).
  const amont = await getDici(cible.href);
  if (!amont || !amont.ok || !amont.body) {
    return NextResponse.json({ error: "Le DICI n'a pas pu être récupéré." }, { status: 502 });
  }

  const annonce = Number(amont.headers.get("content-length") ?? "0");
  if (annonce > MAX_BYTES) {
    return NextResponse.json({ error: "DICI trop volumineux." }, { status: 502 });
  }

  // La taille annoncée peut mentir ou manquer : c'est celle qu'on a REÇUE qui tranche,
  // lue en flux et coupée au plafond plutôt que chargée entière (cf. `lireBorne`).
  const { buf: buffer, tronque } = await lireBorne(amont, MAX_BYTES);
  if (tronque) {
    return NextResponse.json({ error: "DICI trop volumineux." }, { status: 502 });
  }


  return new NextResponse(buffer as unknown as BodyInit, {
    headers: {
      // Toujours un PDF : le type de l'émetteur n'est pas recopié, pour qu'une page
      // HTML servie à sa place ne parte jamais de notre domaine sous son propre type.
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="dici-${isin}.pdf"`,
      // Le document d'un fonds ne change pas d'une heure à l'autre, mais il change :
      // une journée de cache de bordure évite de retourner chez l'émetteur à chaque clic
      // sans figer une version périmée.
      "Cache-Control": "public, max-age=0, s-maxage=86400",
    },
  });
}

/** Le document de l'émetteur, ou `null` (cible interdite, réseau, délai). Testable. */
async function getDici(url: string): Promise<Response | null> {
  try {
    return await safePublicFetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        // Certains hébergeurs d'émetteurs refusent une requête sans agent nommé.
        "User-Agent": "charlie-dici/1.0 (+https://www.charliewealth.fr)",
        Accept: "application/pdf,*/*",
      },
    });
  } catch {
    return null;
  }
}
