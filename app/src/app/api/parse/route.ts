import { NextRequest, NextResponse } from "next/server";
import { parseFrenchQueryResult } from "@/lib/claude";
import { getCachedFilters, setCachedFilters, normalizeNlQuery } from "@/lib/nlpCache";

export const runtime = "nodejs";

export async function POST(req: NextRequest): Promise<NextResponse> {
  // Anti-bot + anti-burst en amont du quota IA journalier : un client
  // non-navigateur ou une rafale d'une même IP sont écartés avant tout appel
  // facturé (défense en profondeur, cf. lib/rateLimit).
  // Le corps MALFORMÉ est distingué du reste, et lui seul. Le repli `200 {}` plus
  // bas est DÉLIBÉRÉ (il protège d'une panne IA : aucun filtre trouvé, la recherche
  // continue en texte libre) — mais il avalait aussi un JSON cassé, si bien que
  // l'appelant ne pouvait pas distinguer « aucun filtre » d'« envoi malformé ».
  let body: { query?: string };
  try {
    body = (await req.json()) as { query?: string };
  } catch {
    return NextResponse.json({ error: "Corps de requête JSON invalide" }, { status: 400 });
  }

  try {
    const q = body.query?.trim();
    if (!q) {
      return NextResponse.json({}, { status: 200 });
    }
    const norm = normalizeNlQuery(q);
    // 1) Cache : une requête déjà interprétée est resservie sans réappeler le
    //    modèle — ni token, ni quota IA consommés (le cache passe AVANT le quota).
    const cached = await getCachedFilters(norm);
    if (cached) {
      return NextResponse.json(cached);
    }
    // 2) Miss : on applique le quota IA, puis on interroge le modèle.
    const { filters, ok } = await parseFrenchQueryResult(q);
    // Write-through : on ne mémorise QUE les succès réels (jamais le repli d'erreur).
    if (ok) void setCachedFilters(norm, filters);
    // Télémétrie : recherche en langage naturel — capte les mots-clés réellement tapés.
    return NextResponse.json(filters);
  } catch {
    return NextResponse.json({}, { status: 200 });
  }
}
