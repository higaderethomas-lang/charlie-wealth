import { NextResponse } from "next/server";
import { db } from "@/lib/db";

// Lue à chaque appel : la liste suit les imports du cabinet.
export const dynamic = "force-dynamic";

// Liste des assureurs référençant des fonds (nom + nombre de fonds), pour
// alimenter le filtre « Référencé chez » du screener.
export async function GET(): Promise<NextResponse> {
  // Une base qui ne s'ouvre pas rend une liste vide ; une requête en erreur, un 500.
  let data: unknown[] | null = null;
  try {
    const res = await db.rpc("get_insurers_list");
    // 500 (et non 200 + []) sur erreur : une panne ne doit pas se déguiser en
    // « 0 résultat ». Le FilterPanel du screener dégrade déjà proprement sur !r.ok.
    if (res.error) return NextResponse.json({ error: "rpc_failed" }, { status: 500 });
    data = res.data;
  } catch {
    return NextResponse.json({ data: [] });
  }
  return NextResponse.json({ data: data ?? [] });
}
