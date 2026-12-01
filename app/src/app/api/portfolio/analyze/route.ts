import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { PORTFOLIO_ISIN_RE, BENCHMARK_CODE_RE, type PortfolioAnalysis } from "@/lib/portfolio";
import { displayAssetClass } from "@/lib/allocationInput";
import { dbFailure } from "@/lib/apiError";

export const dynamic = "force-dynamic";

// Analyse d'un portefeuille pondéré : délègue au RPC SQL inv_portfolio_analyze
// (courbe composite + ratios + corrélation, multi-rythme) puis enrichit avec les
// noms des fonds pour l'affichage. Stateless : tout vient de l'URL (lien partageable).
export async function GET(req: NextRequest): Promise<NextResponse> {

  const p = req.nextUrl.searchParams;

  const isins = (p.get("isins") ?? "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s) => PORTFOLIO_ISIN_RE.test(s));
  const unique = Array.from(new Set(isins));

  if (unique.length < 1) {
    return NextResponse.json({ error: "Aucun fonds valide" }, { status: 400 });
  }
  if (unique.length > 20) {
    return NextResponse.json(
      { error: "20 fonds maximum par portefeuille" },
      { status: 400 },
    );
  }

  // Poids (pourcentages) ; le RPC renormalise. Absent/incohérent → équipondéré.
  const rawW = (p.get("weights") ?? "").split(",").map((s) => Number(s.trim()));
  const weights =
    rawW.length === unique.length && rawW.every((w) => Number.isFinite(w) && w >= 0)
      ? rawW
      : unique.map(() => 1);

  // 15 ans max : la fenêtre réelle reste bornée par l'historique disponible
  // (le RPC prend le plus tardif des premiers points des fonds retenus).
  const years = Math.min(Math.max(Number(p.get("years")) || 5, 1), 15);

  const benchRaw = (p.get("benchmark") ?? "").trim().toLowerCase();
  const benchmark = BENCHMARK_CODE_RE.test(benchRaw) ? benchRaw : null;

  const [{ data, error }, namesRes] = await Promise.all([
    db.rpc("inv_portfolio_analyze", {
      p_isins: unique,
      p_weights: weights,
      p_years: years,
      p_benchmark: benchmark,
    }),
    db
      .from("investissement_funds")
      // `product_type` : repli de classement quand la classe large manque
      // (SCPI, private equity), comme dans l'atelier de construction.
      .select("isin, name, asset_class_broad, product_type, sfdr_article")
      .in("isin", unique),
  ]);

  if (error) return dbFailure("portfolio/analyze", error);

  const names: Record<string, string> = {};
  const classes: Record<string, string> = {};
  const sfdr: Record<string, number> = {};
  for (const row of (namesRes.data ?? []) as {
    isin: string; name: string; asset_class_broad: string | null;
    product_type: string | null; sfdr_article: number | null;
  }[]) {
    names[row.isin] = row.name;
    // La colonne parle au SINGULIER (« action », « obligation »), le type
    // AssetClass et CLASS_LABEL au pluriel : recopiée telle quelle, une ligne
    // d'actions ou d'obligations tombait en « Autres » dans la répartition par
    // classe — et deux « Autres » distincts s'affichaient côte à côte.
    //
    // Variante d'AFFICHAGE de la conversion de l'atelier : cette route décrit ce
    // qu'un client DÉTIENT, pas ce qu'on peut lui proposer. Une action en direct
    // y compte donc comme action, là où l'optimiseur continue de l'ignorer.
    const classe = displayAssetClass(row);
    if (classe) classes[row.isin] = classe;
    if (row.sfdr_article != null) sfdr[row.isin] = row.sfdr_article;
  }

  const result = { ...(data as object), names, classes, sfdr } as PortfolioAnalysis;
  // Portefeuille réellement analysé (onglet Analyser). C'est ici qu'on compte, et
  // pas dans /api/portfolio/review : la revue IA est coupée en production, son
  // compteur serait resté à zéro.
  //
  // MAIS cette route n'est pas « l'onglet Analyser » : c'est le moteur de séries
  // partagé de tout le produit. Le graphique de backtest l'appelle, la sonde de
  // profondeur à 15 ans aussi, et l'historique par support UNE FOIS PAR LIGNE
  // (`isins=<un seul>&weights=100`). Sans discriminant, ouvrir un portefeuille de
  // 7 supports dans l'atelier (un geste de CONSTRUCTION, déjà compté par
  // /optimize) écrivait neuf « portefeuilles analysés ». Le compteur mesurait le
  // chargement des courbes, pas l'usage.
  //
  // Seul l'onglet Analyser pose `from=analyse` (cf. AnalyseExistantContext), et
  // seul ce geste compte. Le marqueur est falsifiable, comme toute la télémétrie
  // navigateur ; il sépare des intentions, il ne défend rien.
  //
  // Sous-compte assumé : la réponse est mise en cache 5 min à la bordure, donc un
  // rechargement de la même analyse ne repasse pas par ici. Chaque portefeuille
  // ayant sa propre URL (isins + poids), l'écart porte sur les relectures, pas
  // sur les analyses distinctes.
  if (p.get("from") === "analyse") {
  }
  return NextResponse.json(result, {
    headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=60" },
  });
}
