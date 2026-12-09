// Ce qui appartient au TRAVAIL EN COURS, et ce qui appartient au CABINET.
//
// Le produit se traverse sans ressaisie : on construit un portefeuille, on va
// voir ce qu'il coûte, on ouvre l'assureur qui le loge, on chiffre la
// fiscalité. Tout ce qu'on a produit circule d'un onglet à l'autre. C'est la
// promesse, et elle tient tant qu'on travaille sur le MÊME sujet.
//
// Une demande écrite en langage naturel ouvre un AUTRE sujet. Un conseiller qui
// règle un dossier le matin puis décrit un autre client l'après-midi ne doit
// rien retrouver du premier : les réglages hérités ne se voient pas (ils sont
// dans des sections repliées, dans un instantané de session, dans un stockage
// local qui survit à la fermeture du navigateur) et ils faussent tout ce qui
// suit — un profil « prudent » posé par-dessus une tolérance à −20 %, une
// répartition à 70 % actions, des supports imposés d'un autre contrat.
//
// D'où la règle, unique et sans exception :
//
//   TOUT PROMPT SOUMIS REMET À ZÉRO TOUT CE QUI CIRCULE, PUIS LA PHRASE REMPLIT.
//
// D'où qu'il vienne — la landing ou la zone de demande d'un onglet. Entre deux
// prompts, rien n'est effacé : naviguer, revenir en arrière, rouvrir un onglet
// retrouvent le travail intact. Seul un nouveau prompt fait table rase.
//
// ─────────────────────────────────────────────────────────────────────────────
// La distinction qui compte, et qu'il ne faut jamais confondre :
//
//   TRAVAIL   ce que le conseiller vient de produire pour un sujet donné.
//             Éphémère par nature. Effacé par tout prompt.
//
//   CABINET   ce qui décrit le cabinet lui-même : sa marque, ses contrats
//             distribués, ses conventions de rémunération, et les préférences
//             d'affichage de l'utilisateur. Vrai d'un dossier à l'autre, saisi
//             une fois pour toutes. N'est JAMAIS effacé — le faire obligerait à
//             reparamétrer le cabinet à chaque nouveau client, ce qui serait
//             exactement la ressaisie qu'on cherche à supprimer.
//
// Toute nouvelle clé de stockage doit être rangée dans l'une des deux listes.
// `dossier.test.ts` garde l'invariant : aucune clé du produit ne peut rester
// hors des deux, et les deux ne peuvent pas se recouper.

/** Clés du travail en cours, effacées par tout prompt. */
export const CLES_TRAVAIL = {
  /** Survivent à la fermeture du navigateur — les plus piégeuses. */
  local: [
    // Bloc « Profil client » de l'atelier Portefeuille (âge, montant, profil de
    // risque, tolérance, classes, zones). Lu par le moteur d'allocation et par
    // les simulateurs (capital, horizon, TMI).
    "charlie_client_profile",
    // Dernier portefeuille construit, relayé vers l'onglet Frais.
    "charlie_last_portfolio",
    // Fil conducteur entre simulateurs (grandeurs calculées + étapes faites) :
    // il décrit LE dossier en cours, il meurt avec lui.
    "charlie_sim_context",
  ],
  /** Meurent avec l'onglet du navigateur. */
  session: [
    // Instantané de l'atelier Portefeuille : allocation produite + réglages.
    "charlie_studio_snapshot",
    // Simulation de frais : montant, durée, part d'UC, supports, taux ajustés.
    "charlie_fee_snapshot",
    // Dernière recherche du screener (requête, filtres, résultats, tri).
    "charlie_search_state_v2",
    // Sélection de fonds à comparer / à imposer au portefeuille.
    "charlie_comparison",
    // Panier de comparaison transversale de contrats.
    "charlie_contract_compare",
    // Relevé analysé (positions validées + diagnostic).
    "charlie_analyse_snapshot",
    // Relais d'un relevé parsé entre Frais et Analyser.
    "charlie:releve-handoff",
    // Simulateur ouvert et ses valeurs (le résultat, lui, se recalcule).
    "charlie_simulateur_snapshot",
    // Dossier client ouvert (id et nom) : « Enregistrer » le met à jour au lieu
    // d'en créer un autre. Un prompt ouvre un autre sujet, donc aucun dossier.
    "charlie_dossier_courant",
    // Dernier écran vu dans chaque onglet, pour que le rail y renvoie plutôt
    // que sur les réglages (cf. lib/dernierEcran). C'est du TRAVAIL : un prompt
    // ouvre un autre sujet, il n'y a plus de résultat où revenir.
    "charlie_dernier_ecran",
    // Liste des contrats telle qu'on l'a laissée (phrase, enveloppe, tri), pour
    // la retrouver en revenant d'une fiche contrat ou d'un autre onglet.
    "charlie_contrats_liste",
  ],
} as const;

/**
 * Clés du cabinet et des préférences. JAMAIS effacées.
 *
 * Listées, et pas seulement « non listées ailleurs » : c'est ce qui permet à la
 * garde de repérer une clé nouvelle qu'on aurait oublié de classer, au lieu de
 * la laisser silencieusement du côté qui survit.
 */
export const CLES_CABINET = [
  // Marque du cabinet : nom, logo, couleur d'accent.
  "charlie_branding",
  // Contrats distribués et conventions de rémunération.
  "charlie_cabinet_settings",
  // Visite guidée déjà vue.
  "charlie_tour_v12_done",
  // Compteurs d'usage servant de pré-filtre à l'invitation (cf. lib/engagement).
  "charlie_reach_v1",
  // Coordonnées déjà laissées depuis ce navigateur (cf. lib/contactLocal). Effacer
  // cette clé ferait redemander ses coordonnées à quelqu'un qui vient de les donner.
  "charlie_contact_v1",
  // Le serveur a déjà répondu « aucun contact pour cette session » (cf.
  // lib/contactRattrapage). Ne porte aucune décision : l'effacer ne fait que reposer
  // une question à laquelle on connaît la réponse.
  "charlie_contact_demande_v1",
  // Compteurs d'actions de valeur qui lèvent le mur de contact (cf. lib/mur).
  // 🛑 CÔTÉ CABINET, ET C'EST STRUCTURANT. Côté travail, un prompt soumis les
  // effacerait — or enchaîner les demandes écrites est exactement ce que fait
  // quelqu'un qui monte vers le seuil. Le geste qui doit faire monter le compteur le
  // remettrait à zéro, et le mur ne tomberait jamais.
  "charlie_mur_v1",
  // « Voir tout l'univers » : l'utilisateur a écarté le filtre de distribution
  // pour la session. C'est une préférence d'affichage, pas un réglage de
  // dossier — la réimposer à chaque prompt reviendrait à ignorer son choix.
  "charlie_distribution_optout_v1",
] as const;

/**
 * Évènement diffusé après le nettoyage.
 *
 * Les paniers montés au layout de l'application (sélection de fonds,
 * comparaison de contrats) ne sont PAS démontés par une navigation entre
 * onglets : vider leur clé de stockage ne toucherait pas leur état en mémoire,
 * et la barre flottante continuerait d'afficher les fonds du dossier précédent.
 * Ils écoutent donc cet évènement et se vident eux-mêmes.
 */
export const EVT_RESET_TRAVAIL = "charlie:reset-travail";

/**
 * Table rase avant d'appliquer une demande.
 *
 * À appeler au moment où un prompt est SOUMIS — jamais à l'ouverture d'une page
 * ni à une navigation, sous peine d'effacer un travail que le conseiller n'a
 * pas demandé à jeter.
 *
 * Ne touche à rien côté cabinet, et ne fait jamais échouer l'appelant : un
 * stockage indisponible (mode privé, quota) doit laisser passer la demande.
 */
export function resetTravail(): void {
  if (typeof window === "undefined") return;
  try {
    for (const cle of CLES_TRAVAIL.local) localStorage.removeItem(cle);
  } catch {
    /* stockage indisponible : la demande passe quand même */
  }
  try {
    for (const cle of CLES_TRAVAIL.session) sessionStorage.removeItem(cle);
  } catch {
    /* idem */
  }
  try {
    window.dispatchEvent(new CustomEvent(EVT_RESET_TRAVAIL));
  } catch {
    /* environnement sans CustomEvent */
  }
}
