// Format CHARLIE « CSV Complet » : reconnu par ses en-têtes, sans IA (docs/formats/charlie-csv-complet.md).
import type { Correspondance, LigneCorrespondance } from "./correspondance";

const COLONNES_SIGNATURE = ["Code ISIN", "Nom du fonds"];

/**
 * La catégorie du fonds porte, dans l'export, le nom du fournisseur de données
 * (« Catégorie <nom> ») : on la reconnaît à ce motif. La catégorie AMF, voisine, est
 * une autre information.
 */
export function colonneCategorie(entetes: string[]): string | null {
  return entetes.find((e) => /^Catégorie \S+$/.test(e) && e !== "Catégorie AMF") ?? null;
}

export function estFormatCharlie(entetes: string[]): boolean {
  return COLONNES_SIGNATURE.every((c) => entetes.includes(c)) && colonneCategorie(entetes) !== null;
}

type Regle = Omit<LigneCorrespondance, "colonne"> & { colonne: string };

const REGLES: Regle[] = [
  { champ: "isin", colonne: "Code ISIN", source: "texte" },
  { champ: "name", colonne: "Nom du fonds", source: "texte" },
  { champ: "product_type", colonne: "Type de produit", source: "texte" },
  { champ: "currency", colonne: "Devise", source: "texte" },
  { champ: "management_company", colonne: "Société de gestion", source: "texte" },
  { champ: "benchmark_index", colonne: "Indice de référence", source: "texte" },
  { champ: "sri", colonne: "SRI", source: "entier" },
  { champ: "srri", colonne: "SRI", source: "entier" },
  { champ: "pea_eligible", colonne: "PEA", source: "booleen" },
  { champ: "pea_pme_eligible", colonne: "PEA PME", source: "booleen" },
  { champ: "sfdr_article", colonne: "Article SFDR", source: "sfdr" },
  { champ: "labels", colonne: "Noms des Labels", source: "labels" },
  { champ: "aum_eur", colonne: "Actif (€)", source: "entier" },
  { champ: "min_subscription_eur", colonne: "Minimum d'investissement", source: "entier" },
  { champ: "performance_1y", colonne: "Perf cumulée glissante 1 an", source: "fraction", forme: "cumulee" },
  { champ: "performance_3y", colonne: "Perf cumulée glissante 3 ans", source: "fraction", forme: "cumulee" },
  { champ: "performance_5y", colonne: "Perf cumulée glissante 5 ans", source: "fraction", forme: "cumulee" },
  { champ: "volatility_1y", colonne: "Risque 1 an fin de mois", source: "fraction" },
  { champ: "volatility_3y", colonne: "Risque 3 ans fin de mois", source: "fraction" },
  { champ: "sharpe_1y", colonne: "Sharpe 1 an fin de mois", source: "nombre" },
  { champ: "sharpe_3y", colonne: "Sharpe 3 ans fin de mois", source: "nombre" },
  { champ: "max_drawdown_1y", colonne: "Perte max 1 an fin de mois", source: "fraction" },
  { champ: "max_drawdown_3y", colonne: "Perte max 3 ans fin de mois", source: "fraction" },
  { champ: "ongoing_charges", colonne: "Frais PRIIPS", source: "fraction" },
  { champ: "ter", colonne: "Frais PRIIPS", source: "fraction" },
  { champ: "entry_fee_max", colonne: "Frais souscription", source: "fraction" },
  { champ: "exit_fee_max", colonne: "Frais rachat", source: "fraction" },
];

/** Correspondance intégrée : une colonne absente de `entetes` est simplement omise. */
export function correspondanceCharlie(entetes: string[]): Correspondance {
  const lignes = REGLES.filter((r) => entetes.includes(r.colonne)).map((r) => ({ ...r }));
  const categorie = colonneCategorie(entetes);
  // À sa place d'origine, après la société de gestion : l'ordre des lignes est celui de l'aperçu.
  if (categorie) {
    const apres = lignes.findIndex((l) => l.champ === "management_company");
    lignes.splice(apres >= 0 ? apres + 1 : Math.min(2, lignes.length), 0, { champ: "category", colonne: categorie, source: "texte" });
  }
  const c: Correspondance = { origine: "charlie", lignes };
  if (entetes.includes("Date de calcul fin de mois")) c.dateDonnees = { colonne: "Date de calcul fin de mois" };
  return c;
}

export { deriverChamps, classerParRegles, type FondsDerive } from "./categories";
