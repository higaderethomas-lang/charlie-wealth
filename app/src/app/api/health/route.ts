import { NextRequest, NextResponse } from "next/server";
import { readFreshnessMemo } from "@/lib/freshness";

export const dynamic = "force-dynamic";

// GET /api/health
// Sonde de disponibilité, et RIEN D'AUTRE.
//
// Réponse : { app: "charlie-wealth", status: "ok" | "degraded" | "error" }
//
// Cette route publiait jusqu'au 1ᵉʳ août 2026 l'inventaire complet de la base
// (49 842 fonds, répartition par type, complétude moyenne, dates de dernier
// enrichissement). Un audit externe l'a relevé : ce n'est pas une fuite de
// données personnelles, mais c'est la taille et la fraîcheur exactes de notre
// actif principal, offertes à qui passe. Le détail a déménagé derrière
// l'authentification admin (/api/admin/health) ; ici il ne reste que le mot
// qu'un moniteur attend.
export async function GET(req: NextRequest): Promise<NextResponse> {
  // Même garde-fou anti-scraping que les autres endpoints de données : la sonde
  // ne coûte plus rien à divulguer, mais elle coûte une RPC à servir.
  // Fail-open, ne casse pas un moniteur navigateur.

  // Mémorisé une minute : une chaîne de requête aléatoire contourne la bordure.
  const freshness = await readFreshnessMemo();

  if (!freshness) {
    // La forme { status } est conservée — c'est elle que lit un moniteur externe.
    return NextResponse.json({ app: "charlie-wealth", status: "error" }, { status: 500 });
  }

  return NextResponse.json(
    // `app` : le lanceur s'en sert pour ne pas confondre l'outil avec un autre logiciel
    // installé sur le même port.
    { app: "charlie-wealth", status: freshness.status },
    {
      // La RPC `get_data_freshness` agrège les 49 842 fonds en un seul balayage :
      // ~100 ms à chaud, mais 4 à 6 s quand les pages ne sont plus en cache côté
      // base (72 Mo de table à 97 colonnes). Un index couvrant ne règle rien —
      // l'enrichissement réécrit la table en continu, donc la carte de visibilité
      // reste périmée et le balayage d'index retombe sur le tas (mesuré : 28 000
      // heap fetches, plus de buffers qu'un seq scan).
      //
      // C'est le cache de bordure qui porte la réponse : au-delà de la fenêtre
      // fraîche, la bordure sert la version périmée SANS attendre et revalide en
      // fond, au lieu de faire patienter 5 s l'appelant malchanceux.
      headers: {
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
      },
    }
  );
}
