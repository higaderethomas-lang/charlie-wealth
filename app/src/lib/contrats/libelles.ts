// Libellés et chemins de l'onglet Contrats, partagés par l'écran et ses tests.
import { capitalize } from "@/lib/format";
import { CLASS_COLORS, CLASS_COLOR_FALLBACK } from "@/lib/chartColors";

const CLASSES: Record<string, string> = {
  action: "Actions",
  actions: "Actions",
  equity: "Actions",
  obligation: "Obligations",
  obligations: "Obligations",
  bond: "Obligations",
  obligataire: "Obligations",
  monetaire: "Monétaire",
  money_market: "Monétaire",
  diversifie: "Diversifié",
  diversified: "Diversifié",
  immobilier: "Immobilier",
  real_estate: "Immobilier",
  alternatif: "Alternatif",
  alternative: "Alternatif",
  matieres_premieres: "Matières premières",
  commodities: "Matières premières",
  crypto: "Crypto-actifs",
  private_equity: "Capital-investissement",
  fonds_euros: "Fonds euros",
};

export const NON_CLASSE = "Non classé";

/** Classe d'actifs lisible : « equity » et « actions » donnent tous deux « Actions ». */
export function libelleClasse(v: string | null | undefined): string {
  if (!v) return NON_CLASSE;
  const k = v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[\s-]+/g, "_");
  return CLASSES[k] ?? capitalize(v.replace(/_/g, " ")) ?? NON_CLASSE;
}

/** Chemin de la fiche d'un contrat. La clé « Assureur::Contrat » porte espaces et deux-points. */
export function cheminContrat(key: string): string {
  return `/contrats/${encodeURIComponent(key)}`;
}

/** Chemin du comparateur, dans l'ordre de sélection. */
export function cheminComparaison(keys: string[]): string {
  const sp = new URLSearchParams();
  for (const k of keys) sp.append("c", k);
  return `/contrats/comparer?${sp.toString()}`;
}

/** La recherche de supports, filtrée sur l'univers du contrat. */
export function cheminRechercheContrat(key: string): string {
  return `/recherche/resultat?${new URLSearchParams({ contracts: key }).toString()}`;
}

/**
 * Meilleure valeur d'une ligne de comparaison, ou `null` quand il n'y a rien à
 * départager (moins de deux valeurs, ou toutes égales).
 */
export function meilleure(valeurs: (number | null)[], sens: "haut" | "bas"): number | null {
  const v = valeurs.filter((x): x is number => x !== null);
  if (v.length < 2) return null;
  const m = sens === "haut" ? Math.max(...v) : Math.min(...v);
  return v.every((x) => x === m) ? null : m;
}

const CLE_COULEUR: Record<string, string> = {
  Actions: "actions",
  Obligations: "obligations",
  Monétaire: "monetaire",
  Diversifié: "diversifie",
  Immobilier: "immobilier",
  Alternatif: "alternatif",
  "Crypto-actifs": "crypto",
  "Fonds euros": "fonds_euros",
};

/** Couleur de dataviz d'une classe lisible (« Actions »), palette unique de `chartColors`. */
/**
 * Gris clair des supports non classés : le repli commun de la palette est le gris
 * foncé du diversifié, et les deux nuages se confondaient sur la carte.
 */
export const COULEUR_NON_CLASSE = "#B5B7BC";

export function couleurClasse(classe: string): string {
  if (classe === NON_CLASSE) return COULEUR_NON_CLASSE;
  return CLASS_COLORS[CLE_COULEUR[classe] ?? ""] ?? CLASS_COLOR_FALLBACK;
}
