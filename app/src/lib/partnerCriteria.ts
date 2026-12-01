// Registre des critères sur lesquels on sait CLASSER les partenaires, et lecture
// de la question qui les nomme.
//
// « Quel contrat a les frais les plus bas ? » n'est pas une recherche par nom :
// c'est un classement. Ce fichier est la seule autorité sur ce qu'on sait
// classer — il sert à la fois de lexique (reconnaître la question), de contrat
// d'URL (`?rang=<clé>`), de garde pour la sortie du modèle, et de libellé à
// l'écran. Un critère absent d'ici n'existe nulle part ailleurs.
//
// Rien n'est calculé ici : le classement vit dans `partnerRanking`, les valeurs
// dans `/api/partenaires/attributs`.

import { normalize } from "./simulateurs/match";
import { readSuperlatif, demandeLePire, type Sens } from "./askSuperlatif";

/** Ce qu'on classe : un contrat, ou la compagnie qui le porte. */
type Entite = "contrat" | "assureur";

export interface Critere {
  /** Clé stable : voyage dans l'URL (`?rang=cout_total`), ne change jamais. */
  cle: string;
  entite: Entite;
  /** Nom du critère, sans son sens (« coût total de détention »). */
  libelle: string;
  /**
   * Le classement écrit en français, dans les deux sens. Un critère seul ne dit
   * pas ce qu'on cherche : « coût total » ne distingue pas le moins cher du plus
   * cher, et c'est justement ce que le bandeau de réponse doit annoncer.
   */
  superlatifs: { min: string; max: string };
  /** Sens du « meilleur » pour ce critère : des frais bas, un taux haut. */
  meilleurEst: Sens;
  /**
   * Mots qui désignent ce critère, en mots entiers sur la phrase normalisée.
   * Le motif le plus LONG l'emporte : « frais de gestion » est plus précis que
   * « frais », et doit gagner quand les deux répondent.
   */
  motifs: readonly string[];
}

/**
 * Les critères, contrats d'abord.
 *
 * `cout_total` est le défaut de « frais » et de « cher » : c'est ce que le
 * client paie vraiment (frais du contrat + frais courants moyens des supports),
 * et c'est déjà la ligne mise en avant par le comparateur. Un frais isolé ne
 * répond qu'à celui qui le nomme.
 */
export const CRITERES: readonly Critere[] = [
  {
    cle: "cout_total",
    entite: "contrat",
    libelle: "coût total de détention",
    superlatifs: { min: "le coût total le plus bas", max: "le coût total le plus élevé" },
    meilleurEst: "min",
    motifs: ["frais", "cout", "couts", "coute", "coutent", "cher", "chere", "chers", "cheres", "couteux", "tarif", "tarifs", "cout total", "couts totaux", "frais totaux", "cout de detention", "frais reels"],
  },
  {
    cle: "frais_gestion",
    entite: "contrat",
    libelle: "frais de gestion",
    superlatifs: { min: "les frais de gestion les plus bas", max: "les frais de gestion les plus élevés" },
    meilleurEst: "min",
    motifs: ["frais de gestion", "frais de gestion uc", "frais de gestion sur uc", "frais du contrat", "frais de contrat", "frais annuels"],
  },
  {
    cle: "frais_entree",
    entite: "contrat",
    libelle: "frais d'entrée",
    superlatifs: { min: "les frais d'entrée les plus bas", max: "les frais d'entrée les plus élevés" },
    meilleurEst: "min",
    motifs: ["frais d entree", "droits d entree", "frais sur versement", "frais sur les versements", "frais de versement", "frais de souscription"],
  },
  {
    cle: "frais_arbitrage",
    entite: "contrat",
    libelle: "frais d'arbitrage",
    superlatifs: { min: "les frais d'arbitrage les plus bas", max: "les frais d'arbitrage les plus élevés" },
    meilleurEst: "min",
    motifs: ["frais d arbitrage", "arbitrage", "arbitrages", "frais sur arbitrage"],
  },
  {
    cle: "taux_fonds_euros",
    entite: "contrat",
    libelle: "taux du fonds euros",
    superlatifs: { min: "le taux de fonds euros le plus bas", max: "le taux de fonds euros le plus élevé" },
    meilleurEst: "max",
    motifs: ["taux", "taux servi", "taux du fonds euros", "fonds euros", "fonds en euros", "fonds euro", "rendement du fonds euros", "rendement servi", "rendement"],
  },
  {
    cle: "supports",
    entite: "contrat",
    libelle: "nombre de supports",
    superlatifs: { min: "le moins de supports", max: "le plus de supports" },
    meilleurEst: "max",
    motifs: ["supports", "support", "unites de compte", "uc", "univers", "choix", "catalogue", "supports references", "fonds references"],
  },
  {
    cle: "versement_min",
    entite: "contrat",
    libelle: "versement minimum",
    superlatifs: { min: "le versement minimum le plus bas", max: "le versement minimum le plus élevé" },
    meilleurEst: "min",
    motifs: ["versement minimum", "versement mini", "ticket d entree", "ticket", "minimum de versement", "accessible", "abordable"],
  },
  {
    cle: "supports_assureur",
    entite: "assureur",
    libelle: "supports référencés",
    superlatifs: { min: "le moins de supports référencés", max: "le plus de supports référencés" },
    meilleurEst: "max",
    motifs: ["supports", "support", "unites de compte", "uc", "univers", "catalogue", "supports references", "fonds references", "fonds"],
  },
  {
    cle: "nb_contrats",
    entite: "assureur",
    libelle: "nombre de contrats",
    superlatifs: { min: "le moins de contrats", max: "le plus de contrats" },
    meilleurEst: "max",
    motifs: ["contrats", "gamme", "offre"],
  },
  {
    cle: "solvabilite",
    entite: "assureur",
    libelle: "ratio de solvabilité",
    superlatifs: { min: "le ratio de solvabilité le plus faible", max: "le meilleur ratio de solvabilité" },
    meilleurEst: "max",
    // « sûr » et « fiable » sont écartés : trop vagues pour engager un chiffre
    // réglementaire, et « sur » se sert dans « sur 10 ans », « sur le contrat ».
    motifs: ["solvabilite", "solidite", "solide", "solides", "ratio de solvabilite", "robuste", "robustes"],
  },
  {
    cle: "taux_fonds_euros_assureur",
    entite: "assureur",
    libelle: "taux du fonds euros",
    superlatifs: { min: "le taux de fonds euros le plus bas", max: "le taux de fonds euros le plus élevé" },
    meilleurEst: "max",
    motifs: ["taux", "taux servi", "fonds euros", "fonds en euros", "fonds euro", "rendement du fonds euros", "rendement servi", "rendement"],
  },
] as const;

/** Un critère par sa clé (garde des entrées externes : URL, sortie du modèle). */
export function critereParCle(cle: string | null | undefined): Critere | null {
  return CRITERES.find((c) => c.cle === cle) ?? null;
}

/**
 * Familles de supports sur lesquelles on sait compter séparément.
 *
 * « Le meilleur contrat pour avoir des ETF » ne demande pas le plus gros
 * catalogue : il demande celui qui en référence le plus DE CETTE FAMILLE. Les
 * clés `produits` sont les `product_type` de la base, exactement — c'est ce que
 * `get_partner_attributes` compte.
 */
export interface Univers {
  cle: string;
  libelle: string;
  produits: readonly string[];
  motifs: readonly string[];
}

export const UNIVERS: readonly Univers[] = [
  {
    cle: "etf",
    libelle: "ETF",
    produits: ["etf"],
    motifs: ["etf", "etfs", "tracker", "trackers", "indiciel", "indiciels", "gestion indicielle"],
  },
  {
    cle: "scpi",
    libelle: "SCPI",
    produits: ["scpi"],
    motifs: ["scpi", "scpis", "pierre papier"],
  },
  {
    cle: "structure",
    libelle: "produits structurés",
    produits: ["structuré"],
    motifs: ["structure", "structures", "produit structure", "produits structures", "autocall"],
  },
  {
    cle: "private_equity",
    libelle: "private equity",
    produits: ["fcpr", "fpci"],
    motifs: ["private equity", "fcpr", "fpci", "capital investissement", "non cote"],
  },
] as const;

/** Un univers par sa clé (garde des entrées externes : URL, sortie du modèle). */
export function universParCle(cle: string | null | undefined): Univers | null {
  return UNIVERS.find((u) => u.cle === cle) ?? null;
}

/**
 * Famille de supports nommée par la phrase, ou `null`.
 *
 * Le motif le plus long gagne, pour la même raison que les critères :
 * « produits structurés » est plus précis que « structure ».
 */
export function readUnivers(text: string): Univers | null {
  const padded = ` ${normalize(text)} `;
  let gagnant: { univers: Univers; longueur: number } | null = null;
  for (const univers of UNIVERS) {
    for (const motif of univers.motifs) {
      if (!padded.includes(` ${motif} `)) continue;
      if (!gagnant || motif.length > gagnant.longueur) gagnant = { univers, longueur: motif.length };
    }
  }
  return gagnant?.univers ?? null;
}

/**
 * Mots qui nomment l'ENTITÉ demandée. Le premier rencontré gouverne : « quel
 * assureur a le plus de contrats » parle des assureurs, même s'il cite les
 * contrats juste après — et c'est justement là que « contrats » devient le
 * critère plutôt que l'objet.
 */
const MOTS_ENTITE: { mot: string; entite: Entite; pluriel: boolean }[] = [
  { mot: "assureur", entite: "assureur", pluriel: false },
  { mot: "assureurs", entite: "assureur", pluriel: true },
  { mot: "compagnie", entite: "assureur", pluriel: false },
  { mot: "compagnies", entite: "assureur", pluriel: true },
  { mot: "partenaire", entite: "assureur", pluriel: false },
  { mot: "partenaires", entite: "assureur", pluriel: true },
  { mot: "courtier", entite: "assureur", pluriel: false },
  { mot: "courtiers", entite: "assureur", pluriel: true },
  { mot: "contrat", entite: "contrat", pluriel: false },
  { mot: "contrats", entite: "contrat", pluriel: true },
  { mot: "enveloppe", entite: "contrat", pluriel: false },
  { mot: "enveloppes", entite: "contrat", pluriel: true },
  // Une enveloppe nommée désigne un contrat aussi sûrement que le mot
  // « contrat » : « le meilleur PER en frais » ne parle pas d'autre chose.
  { mot: "per", entite: "contrat", pluriel: false },
  { mot: "pers", entite: "contrat", pluriel: true },
  { mot: "pea", entite: "contrat", pluriel: false },
  { mot: "assurance vie", entite: "contrat", pluriel: false },
  { mot: "assurances vie", entite: "contrat", pluriel: true },
  { mot: "capitalisation", entite: "contrat", pluriel: false },
];

export interface EntiteLue {
  entite: Entite;
  pluriel: boolean;
  /** Position du mot dans la phrase normalisée : il sera consommé. */
  index: number;
  mot: string;
}

/** Entité gouvernante d'une phrase : la première nommée, ou `null`. */
export function readEntite(text: string): EntiteLue | null {
  const padded = ` ${normalize(text)} `;
  let meilleur: EntiteLue | null = null;
  for (const { mot, entite, pluriel } of MOTS_ENTITE) {
    const index = padded.indexOf(` ${mot} `);
    if (index === -1) continue;
    if (!meilleur || index < meilleur.index) meilleur = { entite, pluriel, index, mot };
  }
  return meilleur;
}

/**
 * La demande porte-t-elle sur PLUSIEURS objets ?
 *
 * Se lit sans modèle : le pluriel est une affaire de grammaire, pas de sens.
 * Exportée parce que la sortie du modèle ne peut pas être crue là-dessus — il
 * rendait `plusieurs: true` sur « QUEL contrat coûtera le moins », ce qui
 * ouvrait le comparateur au lieu de la fiche demandée.
 */
export function lireNombre(text: string): boolean {
  return (readSuperlatif(text)?.plusieurs ?? false) || (readEntite(text)?.pluriel ?? false);
}

export interface PartnerQuestion {
  critere: Critere;
  sens: Sens;
  /** La demande veut plusieurs objets : on comparera au lieu d'ouvrir une fiche. */
  plusieurs: boolean;
  /** Famille de supports sur laquelle compter, quand la demande en nomme une. */
  univers: Univers | null;
}

/** Le sens inverse — « le pire » d'un critère est le contraire de son meilleur. */
function inverse(s: Sens): Sens {
  return s === "min" ? "max" : "min";
}

/**
 * Nom du classement tel qu'il s'écrit dans le bandeau de réponse : « frais les
 * plus bas », « le plus de supports ETF ». Le sens est repris, parce qu'un
 * classement sans son sens ne veut rien dire — « coût total » ne dit pas si on
 * cherche le plus cher ou le moins cher.
 */
export function libelleQuestion(q: {
  critere: Critere;
  sens: Sens;
  univers?: Univers | null;
}): string {
  if (q.univers) {
    return q.sens === "min"
      ? `le moins de supports ${q.univers.libelle}`
      : `le plus de supports ${q.univers.libelle}`;
  }
  return q.critere.superlatifs[q.sens];
}

/**
 * Question classante portée par une phrase, ou `null`.
 *
 * Deux lectures se composent : le SUPERLATIF dit le sens, le CRITÈRE dit sur
 * quoi. Il faut les deux — « les contrats de Spirica » n'a pas de sens de
 * classement, « le plus » tout seul n'a rien à classer.
 *
 * 🛑 Le mot qui a nommé l'entité est retiré avant de chercher le critère : un
 * mot ne sert qu'à une chose (même règle que `AXIS_WORDS` dans `partnerQuery`).
 * Sans ça, « les contrats les moins chers » se classait par NOMBRE DE CONTRATS,
 * le mot servant deux fois.
 */
export function readPartnerQuestion(text: string): PartnerQuestion | null {
  const superlatif = readSuperlatif(text);
  if (!superlatif) return null;

  const lue = readEntite(text);
  // 🛑 Sans entité nommée, il n'y a pas de question de partenaire.
  //
  // « Les fonds les plus performants sur 5 ans » et « les ETF les moins chers »
  // sont des demandes de SCREENER, et leurs mots (« fonds », « chers »)
  // répondent pourtant aux critères d'ici. Les lire comme un classement de
  // partenaires enverrait une recherche de supports sur une fiche assureur.
  // Le mot qui dit de quoi on parle est donc obligatoire, pas facultatif.
  if (!lue) return null;

  const padded = ` ${normalize(text)} `;
  const reste = padded.slice(0, lue.index) + " " + padded.slice(lue.index + lue.mot.length + 2);

  // Motif le plus long : « frais de gestion » l'emporte sur « frais », qui
  // renverrait au coût total.
  let gagnant: { critere: Critere; longueur: number } | null = null;
  for (const critere of CRITERES) {
    if (critere.entite !== lue.entite) continue;
    for (const motif of critere.motifs) {
      if (!reste.includes(` ${motif} `)) continue;
      if (!gagnant || motif.length > gagnant.longueur) gagnant = { critere, longueur: motif.length };
    }
  }

  const univers = readUnivers(text);
  const entite: Entite = lue.entite;

  // Une famille nommée sans critère EST le critère : « le meilleur contrat pour
  // avoir des ETF » demande celui qui en référence le plus. C'est la question
  // qui a ouvert ce chantier, et elle ne porte aucun mot de classement.
  if (!gagnant && univers) {
    gagnant = {
      critere: CRITERES.find((c) => c.entite === entite && c.cle.startsWith("supports"))!,
      longueur: 0,
    };
  }
  if (!gagnant) return null;

  const naturel = demandeLePire(text)
    ? inverse(gagnant.critere.meilleurEst)
    : gagnant.critere.meilleurEst;

  return {
    critere: gagnant.critere,
    sens: superlatif.sens ?? naturel,
    plusieurs: superlatif.plusieurs || lue.pluriel,
    // La famille ne filtre QUE des comptages : « le contrat le moins cher en
    // ETF » demanderait le coût des seuls ETF, qu'on ne sait pas isoler. On
    // classe alors sur le coût du contrat entier plutôt que d'inventer.
    univers: gagnant.critere.cle.startsWith("supports") ? univers : null,
  };
}
