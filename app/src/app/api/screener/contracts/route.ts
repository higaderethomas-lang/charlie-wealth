import { NextResponse } from "next/server";
import { db } from "@/lib/db";

// Lue à chaque appel : la liste suit les imports du cabinet.
export const dynamic = "force-dynamic";

// Liste des contrats (assureur + contrat + nombre de fonds), pour alimenter la
// sélection « par contrat » imbriquée sous chaque assureur du screener.
// Chaque entrée porte une clé composite "Assureur::Contrat" utilisée comme valeur
// de filtre (cf. colonne contracts[] de la vue investissement_funds_cgp_ref).
export async function GET(): Promise<NextResponse> {
  // Une base qui ne s'ouvre pas rend une liste vide ; une requête en erreur, un 500.
  let data: unknown[] | null = null;
  try {
    const res = await db.rpc("get_contracts_list");
    // 500 (et non 200 + []) sur erreur : voir la route insurers.
    if (res.error) return NextResponse.json({ error: "rpc_failed" }, { status: 500 });
    data = res.data;
  } catch {
    return NextResponse.json({ data: [] });
  }
  return NextResponse.json({ data: data ?? [] });
}
