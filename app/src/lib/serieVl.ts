// Lecture d'une série de VL, jamais tronquée en silence.
//
// 🛑 PostgREST écrête toute réponse à 1 000 lignes, quel que soit le `.limit()`
// demandé, sans erreur ni avertissement. Une lecture en ordre CROISSANT bornée à
// 1 000 rend donc les 1 000 points les plus ANCIENS : une VL quotidienne sur 5 ans
// (~1 250 points) perdrait sa dernière année (courbe coupée, bouton « 3A » qui ne
// montre que deux ans, rapport PowerPoint qui hérite de la même coupe).
//
// La fiche fonds, `/api/funds/[isin]` et le rapport PowerPoint passent tous ici : lecture du plus récent au plus ancien, par
// tranches de 1 000, puis remise en ordre croissant. La pagination est stable :
// la clé primaire est (isin, price_date), le tri suffit à départager.

import { db } from "@/lib/db";

/** Plafond dur d'une réponse PostgREST. */
const PAGE = 1000;

export type PointVl = { price_date: string; nav: number };

/**
 * Les VL d'un fonds depuis `depuis` (AAAA-MM-JJ), en ordre croissant.
 *
 * `max` borne le nombre de points ; quand la série le dépasse, ce sont les plus
 * ANCIENS qui tombent, jamais les plus récents. Erreur de lecture : on rend ce
 * qui a été lu (série vide au pire), comme les appelants le faisaient déjà.
 */
export async function lireSerieVl(isin: string, depuis: string, max = 2000): Promise<PointVl[]> {
  const lignes: PointVl[] = [];
  for (let debut = 0; debut < max; debut += PAGE) {
    const fin = Math.min(debut + PAGE, max) - 1;
    const { data, error } = await db
      .from("investissement_fund_prices")
      .select("price_date, nav")
      .eq("isin", isin)
      .gte("price_date", depuis)
      .order("price_date", { ascending: false })
      .range(debut, fin);
    if (error) break;
    const tranche = (data ?? []) as PointVl[];
    lignes.push(...tranche);
    // Tranche incomplète : la série est épuisée.
    if (tranche.length < fin - debut + 1) break;
  }
  return lignes.reverse();
}
