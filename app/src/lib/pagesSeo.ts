import type { Metadata } from "next";
import { SIMULATEURS, SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";
import { clampDescription, noindexMetadata, pageMetadata } from "@/lib/seo";

/** Adresse d'un simulateur, ouvert en paramètre de l'onglet. */
export function simulateurPath(id: string): string {
  return `/simulateurs?sim=${encodeURIComponent(id)}`;
}

// Titres et descriptions des onglets, repris de la copie de la landing (une
// promesse, une seule formulation, cf. design.md « zéro redondance »). Ce sont
// des textes lus dans une page de résultats de moteur : mêmes règles que l'UI,
// pas de cadratin, pas de superlatif.

export const RECHERCHE_META: Metadata = pageMetadata({
  title: "Recherche de fonds, ETF et SCPI",
  description:
    "Fonds, ETF, SCPI, produits structurés : chaque support avec son risque, ses frais et sa performance, filtrable et comparable.",
  path: "/recherche",
});

export const PORTEFEUILLE_META: Metadata = pageMetadata({
  title: "Construire un portefeuille",
  description:
    "Profil de risque, horizon, projets du client. L'allocation se construit poche par poche, avec des supports référencés dans le contrat choisi.",
  path: "/portefeuille",
});

export const ANALYSE_META: Metadata = pageMetadata({
  title: "Analyser un portefeuille",
  description:
    "Déposez les relevés. Répartition, concentration, frais réels et points d'attention ressortent en un écran.",
  path: "/simulateurs/analyse-portefeuille",
});

export const FRAIS_META: Metadata = pageMetadata({
  title: "Frais d'un portefeuille",
  description:
    "Le coût supporté par le client, la rémunération du cabinet, et le manque à gagner sur toute la durée.",
  path: "/frais",
});

export const PARTENAIRES_META: Metadata = pageMetadata({
  title: "Assureurs et contrats",
  description:
    "Frais de gestion, rendement des fonds en euros, supports référencés : les contrats des assureurs, comparés.",
  path: "/partenaires",
});

/** Réglages du poste : rien à montrer à un moteur. */
export const REGLAGES_META: Metadata = noindexMetadata("Réglages");
export const DOSSIERS_META: Metadata = noindexMetadata("Dossiers");
/** Contrats des assureurs : lus dans la base du cabinet, rien à indexer. */
export const CONTRATS_META: Metadata = noindexMetadata("Contrats d'assurance");

/** Écrans de résultat : calculés dans le navigateur, sans contenu pour un moteur. */
export const RESULTAT_META: Metadata = noindexMetadata("Résultat");

/**
 * « PER : économie d'impôt » → « Simulateur PER : économie d'impôt ».
 * L'initiale passe en minuscule sauf sigle (PER, LMNP, SCPI) : « Simulateur
 * bilan patrimonial », pas « Simulateur Bilan patrimonial ».
 */
export function simulateurTitle(title: string): string {
  const sigle = title.length > 1 && title[1] === title[1].toUpperCase() && /[A-Z]/.test(title[1]);
  const corps = sigle ? title : title.charAt(0).toLocaleLowerCase("fr") + title.slice(1);
  return `Simulateur ${corps}`;
}

/**
 * Métadonnées de l'onglet Simulateurs. Avec `?sim=<id>` connu, la page est
 * celle DU simulateur (titre, description, canonique propres) ; sinon le
 * catalogue. Les autres paramètres (valeurs reportées, `from`, `q`) ne font pas
 * une autre page : le canonique les ignore.
 */
export function simulateursMetadata(simId: string | undefined): Metadata {
  const def = simId ? SIMULATEUR_BY_ID[simId] : undefined;
  if (def) {
    return pageMetadata({
      title: simulateurTitle(def.title),
      // Une seule description, celle du registre, pour l'écran et pour les
      // moteurs. Aucune ne nomme un sujet hors périmètre (IFI, donation,
      // succession) : garde seo.regression-1.
      description: clampDescription(def.description),
      path: simulateurPath(def.id),
    });
  }
  return pageMetadata({
    title: "Simulateurs patrimoniaux",
    description: `${SIMULATEURS.length} simulateurs, du bilan patrimonial à la cession d'entreprise : impôt, retraite, crédit, immobilier. Barèmes officiels, tenus millésime par millésime.`,
    path: "/simulateurs",
  });
}
