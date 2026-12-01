import type { FundBreakdownHF } from "@/lib/types";

// Libellés « fourre-tout » d'une ventilation, quelle que soit la source.
const RESIDUAL_LABELS = new Set(["autre", "autres", "other", "others"]);
const RESIDUAL_LABEL = "Autres";
// En deçà de ce reste (0,5 %), on considère la ventilation déjà complète
// (simples arrondis) : pas de tranche résiduelle ajoutée.
const RESIDUAL_MIN = 0.005;

/**
 * Traduit les libellés d'une ventilation, puis FUSIONNE ceux qui deviennent
 * identiques. La fusion n'est pas optionnelle : les sources mélangent plusieurs
 * taxonomies, et deux libellés distincts en entrée se rabattent souvent sur le
 * même libellé français (« Technology » et « Information Technology » donnent
 * tous deux « Technologie »). Sans fusion, la ventilation afficherait deux fois
 * la même ligne et son camembert deux parts pour un seul secteur.
 *
 * `label` rend `null` pour une ligne à écarter (artefact d'enricher, ISIN collé
 * en guise de secteur — cf. canonicalSector). L'ordre d'entrée est conservé ;
 * `normalizeBreakdown` retrie ensuite par poids.
 *
 * À appliquer AVANT `normalizeBreakdown` : les reliquats traduits (« Other » →
 * « Autres ») tombent alors dans les libellés résiduels reconnus ci-dessus, et
 * repartent en fin de liste au lieu de compter comme un poste nommé. PURE.
 */
export function translateBreakdown(
  items: FundBreakdownHF[],
  label: (raw: string) => string | null,
): FundBreakdownHF[] {
  const fusion = new Map<string, FundBreakdownHF>();
  for (const item of items) {
    const traduit = label(item.label);
    if (!traduit) continue;
    const existant = fusion.get(traduit);
    if (existant) existant.weight += item.weight;
    else fusion.set(traduit, { ...item, label: traduit });
  }
  return Array.from(fusion.values());
}

/**
 * Normalise une ventilation (secteurs / zones géographiques) POUR L'AFFICHAGE.
 * La donnée n'est jamais modifiée : on réordonne et on complète l'affichage.
 *
 *  - Les tranches « résiduelles » (Autre / Autres / Other) sont fusionnées et
 *    renvoyées EN FIN de liste : un résidu n'est pas un poste dominant, il ne
 *    doit pas remonter en tête d'un tri par poids (cas justETF « Autre » en 1er).
 *  - Si la somme des poids nommés < ~99,5 % (source tronquée au top-N, ex.
 *    justETF ne renvoie que les 1res zones géo), on complète par une tranche
 *    « Autres » = reste non ventilé, pour fermer la ventilation à 100 %.
 *
 * Poids en fractions (0–1), comme en base.
 */
export function normalizeBreakdown(items: FundBreakdownHF[]): FundBreakdownHF[] {
  if (items.length === 0) return items;

  const isResidual = (x: FundBreakdownHF) =>
    RESIDUAL_LABELS.has(x.label.trim().toLowerCase());

  const named = items.filter((x) => !isResidual(x));
  const declaredResidual = items
    .filter(isResidual)
    .reduce((s, x) => s + x.weight, 0);

  const namedSum = named.reduce((s, x) => s + x.weight, 0);
  const gap = Math.max(0, 1 - namedSum - declaredResidual);
  const residual = declaredResidual + gap;

  const sorted = [...named].sort((a, b) => b.weight - a.weight);
  if (residual > RESIDUAL_MIN) {
    sorted.push({ label: RESIDUAL_LABEL, weight: residual });
  }
  return sorted;
}
