// Correspondance entre les colonnes d'un fichier de fonds et les champs de la base.
// Les unités de la base sont fixées par docs/data-standards-v3.md : une valeur dans la mauvaise
// unité fausse silencieusement toutes les recherches, d'où la table d'unités ci-dessous.

export type TypeChamp = "texte" | "entier" | "booleen" | "nombre" | "sfdr" | "date" | "labels";
export type UniteChamp = "pourcent" | "fraction" | "pourcent_negatif";

type Def = {
  champ: string;
  libelle: string;
  type: TypeChamp;
  unite?: UniteChamp;
  periode?: 1 | 3 | 5;
};

/**
 * Champs que le dépôt peut renseigner. Unités en base :
 * - pourcent : % absolu (12.5 = 12,5 %) ; performance_3y/5y sont CUMULÉES ;
 * - pourcent_negatif : % toujours négatif (-19.07) ;
 * - fraction : 0.0216 = 2,16 %, bornée à [0 ; 0,5] ;
 * - sans unité : nombre brut (Sharpe).
 */
export const CHAMPS_CIBLES = Object.freeze([
  { champ: "isin", libelle: "ISIN", type: "texte" },
  { champ: "name", libelle: "Nom du fonds", type: "texte" },
  { champ: "management_company", libelle: "Société de gestion", type: "texte" },
  { champ: "currency", libelle: "Devise", type: "texte" },
  { champ: "product_type", libelle: "Type de produit", type: "texte" },
  { champ: "category", libelle: "Catégorie", type: "texte" },
  { champ: "benchmark_index", libelle: "Indice de référence", type: "texte" },
  { champ: "sri", libelle: "SRI", type: "entier" },
  { champ: "srri", libelle: "SRRI", type: "entier" },
  { champ: "morningstar_rating", libelle: "Étoiles Morningstar", type: "entier" },
  { champ: "aum_eur", libelle: "Encours (EUR)", type: "entier" },
  { champ: "min_subscription_eur", libelle: "Souscription minimale (EUR)", type: "entier" },
  { champ: "performance_1y", libelle: "Performance 1 an", type: "nombre", unite: "pourcent", periode: 1 },
  { champ: "performance_3y", libelle: "Performance 3 ans (cumulée)", type: "nombre", unite: "pourcent", periode: 3 },
  { champ: "performance_5y", libelle: "Performance 5 ans (cumulée)", type: "nombre", unite: "pourcent", periode: 5 },
  { champ: "volatility_1y", libelle: "Volatilité 1 an", type: "nombre", unite: "pourcent", periode: 1 },
  { champ: "volatility_3y", libelle: "Volatilité 3 ans", type: "nombre", unite: "pourcent", periode: 3 },
  { champ: "sharpe_1y", libelle: "Ratio de Sharpe 1 an", type: "nombre", periode: 1 },
  { champ: "sharpe_3y", libelle: "Ratio de Sharpe 3 ans", type: "nombre", periode: 3 },
  { champ: "max_drawdown_1y", libelle: "Perte maximale 1 an", type: "nombre", unite: "pourcent_negatif", periode: 1 },
  { champ: "max_drawdown_3y", libelle: "Perte maximale 3 ans", type: "nombre", unite: "pourcent_negatif", periode: 3 },
  { champ: "ongoing_charges", libelle: "Frais courants", type: "nombre", unite: "fraction" },
  { champ: "ter", libelle: "TER", type: "nombre", unite: "fraction" },
  { champ: "entry_fee_max", libelle: "Frais d'entrée maximum", type: "nombre", unite: "fraction" },
  { champ: "exit_fee_max", libelle: "Frais de sortie maximum", type: "nombre", unite: "fraction" },
  { champ: "pea_eligible", libelle: "Éligible PEA", type: "booleen" },
  { champ: "pea_pme_eligible", libelle: "Éligible PEA-PME", type: "booleen" },
  { champ: "av_fr_eligible", libelle: "Éligible assurance vie française", type: "booleen" },
  { champ: "per_eligible", libelle: "Éligible PER", type: "booleen" },
  { champ: "cto_eligible", libelle: "Éligible compte-titres", type: "booleen" },
  { champ: "sfdr_article", libelle: "Article SFDR", type: "sfdr" },
  { champ: "labels", libelle: "Labels", type: "labels" },
  { champ: "inception_date", libelle: "Date de création", type: "date" },
] as const satisfies readonly Def[]);
for (const c of CHAMPS_CIBLES) Object.freeze(c);

export type ChampCible = (typeof CHAMPS_CIBLES)[number]["champ"];

const PAR_CHAMP = new Map<string, Def>(CHAMPS_CIBLES.map((c) => [c.champ, c]));
export function definitionChamp(champ: ChampCible): Def {
  return PAR_CHAMP.get(champ)!;
}

export type SourceUnite = "fraction" | "pourcent" | "nombre" | "texte" | "entier" | "booleen" | "sfdr" | "date" | "labels";
export type Forme = "cumulee" | "annualisee";

export type LigneCorrespondance = {
  champ: ChampCible;
  colonne: string;
  source: SourceUnite;
  forme?: Forme;
};

/** quantalys : format reconnu ; ia : lu par l'IA ; manuelle : proposé d'après les noms de colonnes, vérifié par le CGP. */
export type OrigineCorrespondance = "quantalys" | "ia" | "manuelle";

export type Correspondance = {
  origine: OrigineCorrespondance;
  lignes: LigneCorrespondance[];
  dateDonnees?: { colonne: string };
};

const SOURCES: readonly SourceUnite[] = ["fraction", "pourcent", "nombre", "texte", "entier", "booleen", "sfdr", "date", "labels"];

function sourcesAcceptees(def: Def): SourceUnite[] {
  switch (def.type) {
    case "nombre":
      return def.unite ? ["fraction", "pourcent"] : ["nombre"];
    case "entier":
      return ["entier", "nombre"];
    default:
      return [def.type];
  }
}

function estObjet(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

/** Vérifie une correspondance venue de l'IA ou d'une règle : toute anomalie lève une Error en français. */
export function validerCorrespondance(c: unknown, entetes: string[]): Correspondance {
  if (!estObjet(c)) throw new Error("La correspondance des colonnes est illisible.");
  if (c.origine !== "quantalys" && c.origine !== "ia" && c.origine !== "manuelle") {
    throw new Error("L'origine de la correspondance doit être « quantalys », « ia » ou « manuelle ».");
  }
  if (!Array.isArray(c.lignes)) throw new Error("La correspondance ne contient pas de liste de colonnes.");

  const vus = new Set<string>();
  const lignes: LigneCorrespondance[] = [];
  for (const brute of c.lignes) {
    if (!estObjet(brute)) throw new Error("Une ligne de la correspondance est illisible.");
    const { champ, colonne, source, forme } = brute;
    if (typeof champ !== "string" || !PAR_CHAMP.has(champ)) {
      throw new Error(`Le champ « ${String(champ)} » n'existe pas dans la base.`);
    }
    const def = PAR_CHAMP.get(champ)!;
    if (typeof colonne !== "string" || !entetes.includes(colonne)) {
      throw new Error(`La colonne « ${String(colonne)} » (pour ${def.libelle}) est absente du fichier.`);
    }
    if (vus.has(champ)) throw new Error(`Le champ ${def.libelle} est renseigné plusieurs fois.`);
    vus.add(champ);
    if (typeof source !== "string" || !SOURCES.includes(source as SourceUnite)) {
      throw new Error(`La nature de la colonne « ${colonne} » est inconnue.`);
    }
    if (!sourcesAcceptees(def).includes(source as SourceUnite)) {
      throw new Error(
        `La colonne « ${colonne} » ne peut pas alimenter ${def.libelle} en tant que « ${source} » (attendu : ${sourcesAcceptees(def).join(" ou ")}).`,
      );
    }
    if (forme !== undefined && forme !== "cumulee" && forme !== "annualisee") {
      throw new Error(`La forme de la performance « ${colonne} » doit être « cumulee » ou « annualisee ».`);
    }
    lignes.push({ champ: champ as ChampCible, colonne, source: source as SourceUnite, ...(forme ? { forme } : {}) });
  }
  if (!vus.has("isin")) throw new Error("Aucune colonne ne porte l'ISIN : impossible d'identifier les fonds.");
  if (!vus.has("name")) throw new Error("Aucune colonne ne porte le nom du fonds.");

  const out: Correspondance = { origine: c.origine, lignes };
  if (c.dateDonnees !== undefined) {
    if (!estObjet(c.dateDonnees) || typeof c.dateDonnees.colonne !== "string") {
      throw new Error("La colonne de la date des données est illisible.");
    }
    if (!entetes.includes(c.dateDonnees.colonne)) {
      throw new Error(`La colonne « ${c.dateDonnees.colonne} » (date des données) est absente du fichier.`);
    }
    out.dateDonnees = { colonne: c.dateDonnees.colonne };
  }
  return out;
}
