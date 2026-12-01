import { productTypeLabel } from "@/lib/format";
import { clampDescription } from "@/lib/seo";

// Titre et description d'une fiche fonds pour les moteurs et les aperçus de lien.
// Ils ne disent que ce que la fiche montre, et rien de daté : ni « au … », ni
// millésime de donnée (règle produit : aucun signal de fraîcheur visible).

type FicheSeo = {
  isin: string;
  name: string;
  gestionnaire: string | null;
  productType: string | null;
  category: string | null;
};

/** Vrai ISIN (2 lettres, 9 alphanumériques, 1 chiffre de contrôle), pas un identifiant interne. */
const VRAI_ISIN = /^[A-Z]{2}[A-Z0-9]{9}\d$/;

/** Types qui n'ont ni société de gestion ni composition : un titre vif, pas un fonds. */
const SANS_GESTION = new Set(["action", "crypto", "livret", "obligation"]);

/**
 * « Nom (ISIN) » : l'ISIN est la requête exacte d'un conseiller qui cherche une
 * part précise. Omis pour un identifiant interne (FE_…, CRYPTO_…), qui ne
 * désigne rien hors de chez nous, ou s'il figure déjà dans le nom.
 */
export function fundMetaTitle(f: Pick<FicheSeo, "isin" | "name">): string {
  const name = f.name.replace(/\s+/g, " ").trim();
  if (!VRAI_ISIN.test(f.isin) || name.toUpperCase().includes(f.isin)) return name;
  return `${name} (${f.isin})`;
}

/**
 * « ETF Actions Monde. Société de gestion : BlackRock. Performances, frais… »
 * La société de gestion est introduite par un deux-points plutôt que par
 * « géré par » : une SCPI est gérée, un fonds est géré, l'accord ne se devine pas.
 */
export function fundMetaDescription(f: FicheSeo): string {
  const type = (f.productType ?? "").toLowerCase();
  const nature = [productTypeLabel(f.productType), f.category].filter(Boolean).join(" ");
  const parts: string[] = [];
  if (nature) parts.push(`${nature}.`);
  if (f.gestionnaire && !SANS_GESTION.has(type)) parts.push(`Société de gestion : ${f.gestionnaire}.`);
  parts.push(
    SANS_GESTION.has(type)
      ? "Performances, risque et contrats qui le référencent."
      : "Performances, frais, risque, composition et contrats qui le référencent.",
  );
  return clampDescription(parts.join(" "));
}
