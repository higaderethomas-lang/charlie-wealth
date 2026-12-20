"use client";

// Visite guidée de première visite : une fenêtre au premier plan qui présente
// chaque onglet en une phrase. Contenu volontairement court et factuel.
// La logique de stockage est isolée ici pour rester testable hors composant.

export type TourStep = {
  /** Clé stable, sert aussi à choisir l'icône côté composant. */
  key: "recherche" | "contrats" | "portefeuille" | "analyse" | "dossiers" | "aide";
  title: string;
  body: string;
};

// La visite suit l'ordre du rail, pas l'ordre d'un dossier client : elle sert à
// reconnaître l'interface, et ses icônes sont celles des onglets. Dernière étape :
// les deux repères hors onglets (l'aide contextuelle et les Réglages), regroupés
// pour ne pas allonger la visite d'une septième fenêtre.
export const TOUR_STEPS: TourStep[] = [
  {
    key: "recherche",
    title: "Recherche",
    body: "Les fonds de votre base. Décrivez en une phrase ce que vous cherchez, ou réglez les filtres : chaque fonds porte sa performance, sa volatilité et son Sharpe à 3 ans.",
  },
  {
    key: "contrats",
    title: "Gamme produit",
    body: "Votre gamme : choisissez vos assureurs et vos contrats, puis déposez la liste d'UC de chaque contrat. Le catalogue public reste disponible pour comparer et ajouter des contrats.",
  },
  {
    key: "portefeuille",
    title: "Portefeuille",
    body: "L'allocation, construite à partir du profil du client. Décrivez le dossier en une phrase, ou réglez les blocs, et Charlie propose le portefeuille.",
  },
  {
    key: "analyse",
    title: "Analyse de l'existant",
    body: "Déposez le relevé d'un client : Charlie mesure le risque, les frais et la diversification de ce qu'il détient, et propose des arbitrages.",
  },
  {
    key: "dossiers",
    title: "Dossiers",
    body: "Les dossiers clients enregistrés sur ce poste, à rouvrir là où vous les aviez laissés.",
  },
  {
    key: "aide",
    title: "Aide et réglages",
    body: "L'icône d'aide, en haut à droite, explique la page ouverte et rouvre cette visite. En pied de rail, Réglages accueille le dépôt de vos fonds, la clé IA et la sauvegarde.",
  },
];

// Versionné : bump le suffixe pour réafficher la visite après une refonte.
// v3 : fusion Portefeuille + Allocation, cabinet passé en pied de rail.
// v4 : ajout de l'étape Frais.
// v5 : accueil recentré sur recherche + reprise d'activité (profil déplacé dans
//      Portefeuille), assureurs devenus fiches-contrat.
// v6 : onglet Documents retiré (DICI fusionné dans Portefeuille → Analyser).
// v7 : tour recentré sur les 4 piliers du rail (Accueil / Partenaires /
//      Portefeuille / Frais) ; étape Recherche fusionnée dans Accueil ;
//      « Assurances vie » renommé « Partenaires ».
// v8 : rail réordonné selon le flux de travail (Portefeuille remonte devant
//      Partenaires), ajout de l'étape Simulateurs, étapes Mon cabinet et guide
//      fusionnées, et l'aide n'est plus le logo Charlie mais l'icône d'aide.
// v9 : les Simulateurs sortent de veille. L'onglet apparaît dans le rail de tous
//      ceux qui avaient déjà vu la visite ; sans bump, leur clé v8 est posée et
//      la visite ne se rejoue jamais — ils découvriraient un onglet de plus sans
//      un mot d'explication. Le bump la rejoue une fois, étape Simulateurs
//      comprise.
// v10 : Portefeuille devient l'atelier de construction (plus de page-carrefour)
//       et le diagnostic d'un portefeuille existant devient un simulateur. Sans
//       bump, celui qui a déjà vu la visite chercherait l'analyse dans l'onglet
//       d'où elle est partie.
// v11 : l'accueil disparaît, le premier onglet EST la recherche (nouvelle icône,
//       nouveau nom). Sans bump, celui qui a déjà vu la visite trouverait un
//       rail qui ne ressemble plus à celui qu'on lui a présenté.
// v12 : version locale du club. Le rail n'a plus Simulateurs, Frais, Partenaires
//       ni Mon cabinet ; il gagne Contrats, Analyse de l'existant et Dossiers. La
//       visite v11 présentait des onglets absents : le bump la rejoue une fois.
const KEY = "charlie_tour_v12_done";

export function isTourDone(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return true;
  }
}

export function markTourDone(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    /* stockage indisponible : on n'insiste pas */
  }
}

// ─── Quand la visite s'ouvre d'elle-même ─────────────────────────────────────
//
// Une fenêtre qui couvre la page à l'arrivée est un interstitiel : Google le
// pénalise sur mobile, et le visiteur venu d'un résultat de recherche pour UNE
// fiche (fonds, contrat, simulateur) la ferme sans la lire. La visite ne s'ouvre
// donc seule qu'à l'ENTRÉE dans l'outil (la recherche de supports), et sur un
// écran large. Partout ailleurs, elle reste à la demande (icône d'aide).

/** Largeur minimale (px) pour une ouverture spontanée : le `md` de Tailwind. */
export const TOUR_LARGEUR_MIN = 768;

/** L'entrée dans l'outil : la recherche, réglages ou résultats. */
const ENTREES_OUTIL = new Set(["/recherche", "/recherche/resultat"]);

/**
 * La visite peut-elle s'ouvrir d'elle-même ici ? Pur : le composant lui passe le
 * chemin et la largeur de la fenêtre. L'accueil (`/`), la landing et toute fiche
 * atteinte en direct répondent non, comme un écran de moins de 768 px.
 */
export function visiteSpontaneePermise(pathname: string | null | undefined, largeur: number): boolean {
  if (!pathname || !ENTREES_OUTIL.has(pathname)) return false;
  return largeur >= TOUR_LARGEUR_MIN;
}

/** Événement qui ouvre la visite à la demande (panneau d'aide). */
export const TOUR_OPEN_EVENT = "charlie:visite";

/** Ouvre la visite, qu'elle ait déjà été vue ou non. */
export function ouvrirVisite(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(TOUR_OPEN_EVENT));
}

// La visite est-elle à l'écran en ce moment ? Lu par l'invitation, qui ne doit
// jamais s'empiler sur elle (design.md, « une seule fenêtre au premier plan »).
let visiteAffichee = false;

export function setVisiteAffichee(v: boolean): void {
  visiteAffichee = v;
}

export function isVisiteAffichee(): boolean {
  return visiteAffichee;
}
