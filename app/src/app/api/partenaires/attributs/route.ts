import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";

// Attributs CLASSABLES des partenaires — la matière des questions superlatives
// de l'onglet (« le contrat avec les frais les plus bas », « l'assureur qui
// référence le plus d'ETF »). Le classement lui-même se fait côté client, dans
// `lib/partnerRanking`, pour partager `contractTotalCost` avec les fiches : un
// chiffre calculé deux fois est un chiffre qui finit par diverger.
//
// Route dynamique : elle rend les contrats avec toute leur structure de frais, lue
// à chaque appel dans la base du cabinet.
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest): Promise<NextResponse> {
  // Une base illisible rend un objet vide plutôt qu'un 500.
  try {
    const { data, error } = await db.rpc("get_partner_attributes");
    // 500 franc plutôt qu'un objet vide : sans ça, une panne de base se
    // déguiserait en « aucun contrat n'a de frais connus », et l'écran
    // répondrait qu'il ne sait pas classer alors qu'il ne sait pas lire.
    if (error) return NextResponse.json({ error: "rpc_failed" }, { status: 500 });
    return NextResponse.json(data ?? { contracts: [], insurers: [] });
  } catch {
    return NextResponse.json({ contracts: [], insurers: [] });
  }
}
