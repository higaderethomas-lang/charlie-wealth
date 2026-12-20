// Contenu du panneau « Charlie » (ex-chatbot) : une explication contextuelle de
// la page courante — ce qu'elle contient et comment l'exploiter pleinement.
// Module pur (pas de dépendance React) → sélection testable hors composant.

type GuideSection = {
  /** Intitulé court de la section (ex. « Sur cette page »). */
  heading: string;
  /** Puces concrètes, orientées CGP. */
  items: string[];
};

export type PageGuide = {
  /** Nom de la page (titre du panneau). */
  title: string;
  /** Une à deux phrases : à quoi sert la page. */
  intro: string;
  sections: GuideSection[];
};

// Ordre significatif : la première entrée dont le préfixe matche gagne. Les plus
// spécifiques (ex. /fonds/) doivent donc précéder les plus génériques.
const GUIDES: { prefixes: string[]; guide: PageGuide }[] = [
  // Plus spécifique d'abord : /recherche/resultat est le tableau, /recherche
  // l'écran de réglages qui y mène.
  {
    prefixes: ["/recherche/resultat"],
    guide: {
      title: "Résultats",
      intro:
        "Le moteur de sélection. Resserrez l'univers des fonds par le texte ou les filtres, puis comparez et ouvrez les fiches.",
      sections: [
        {
          heading: "Sur cette page",
          items: [
            "Une barre de recherche en langage naturel ou par ISIN exact ; les critères compris par l'IA s'affichent en pastilles.",
            "Des bandeaux contextuels « Profil client » et « Référencement » rappellent les filtres hérités, retirables en un clic.",
            "Un tri complet : pertinence, performance 1/3/5 ans, encours, Sharpe, volatilité, TER, Morningstar, ancienneté.",
            "Un panneau de filtres détaillé : type de produit, classe d'actifs, région, performance, risque, frais, critères ESG.",
            "Une table de résultats avec sélection multiple pour comparer, et clic sur une ligne pour la fiche.",
          ],
        },
        {
          heading: "Comment l'utiliser",
          items: [
            "Partez d'une phrase, puis resserrez avec le panneau de filtres ou en retirant des pastilles.",
            "Cochez plusieurs fonds pour les comparer côte à côte.",
            "Si les résultats manquent, Charlie assouplit certains critères et vous le signale (bandeau « critères relâchés »).",
          ],
        },
      ],
    },
  },
  {
    prefixes: ["/recherche"],
    guide: {
      title: "Recherche",
      intro:
        "L'écran de réglages de la recherche : ce que vous écrivez et ce que vous cochez partent ensemble vers les résultats.",
      sections: [
        {
          heading: "Sur cette page",
          items: [
            "Une zone de demande en plein texte : décrivez le support (« ETF monde capitalisant éligible PEA, moins de 0,25 % de frais »).",
            "Six familles de filtres repliées : type et univers, performance et risque, frais, distribution, durabilité, fiscalité.",
            "Une pastille sur une famille repliée signale qu'un filtre y est posé.",
          ],
        },
        {
          heading: "Comment l'utiliser",
          items: [
            "Écrivez et lancez : la phrase devient des critères, vous arrivez sur les résultats.",
            "Ou n'écrivez rien et cochez les filtres à la main : les deux chemins mènent au même tableau.",
            "Les deux se combinent : ce qui est coché l'emporte sur ce que la phrase aurait deviné.",
          ],
        },
      ],
    },
  },
  {
    prefixes: ["/contrats/comparer"],
    guide: {
      title: "Comparer des contrats",
      intro: "Deux à quatre contrats en regard : frais, fonds euros, solidité de l'assureur et qualité de l'univers.",
      sections: [
        {
          heading: "Sur cette page",
          items: [
            "La meilleure valeur de chaque ligne chiffrée passe en vert : frais les plus bas, taux servi, solvabilité ou Sharpe médian les plus hauts.",
            "Le nombre d'unités de compte communes dit si un arbitrage d'un contrat à l'autre garde les mêmes supports.",
            "Les cinq meilleurs Sharpe en actions de chaque contrat, pour juger l'univers sur ce qui pèse dans une allocation.",
          ],
        },
      ],
    },
  },
  {
    prefixes: ["/contrats/"],
    guide: {
      title: "Fiche contrat",
      intro: "Un contrat d'assurance et tout son univers d'unités de compte, jugé sur la performance, la volatilité et le Sharpe.",
      sections: [
        {
          heading: "Sur cette page",
          items: [
            "Les conditions du contrat (frais d'entrée, de gestion, d'arbitrage, fonds euros) et la solidité de l'assureur (Solvabilité II, notation).",
            "La carte risque et rendement : chaque support placé par sa volatilité et sa performance annualisée à 3 ans, coupée par les médianes du contrat.",
            "Les meilleurs Sharpe par classe d'actifs : un Sharpe se compare au sein d'une même classe.",
            "Le tableau complet des supports, trié par Sharpe, triable sur chaque colonne.",
          ],
        },
        {
          heading: "Comment l'utiliser",
          items: [
            "Filtrez par classe d'actifs pour ne lire que les actions ou que les obligations du contrat.",
            "Cliquez un point de la carte ou une ligne pour ouvrir la fiche du fonds.",
            "« Rechercher dans cet univers » ouvre la recherche de fonds limitée aux supports de ce contrat.",
          ],
        },
      ],
    },
  },
  {
    prefixes: ["/contrats"],
    guide: {
      title: "Gamme produit",
      intro:
        "Votre gamme : les contrats que vous distribuez, avec la liste d'UC remise par l'assureur. Le catalogue public reste à côté pour comparer et ajouter des contrats.",
      sections: [
        {
          heading: "Sur cette page",
          items: [
            "Une zone de demande : « un PER à moins de 0,6 % de frais de gestion », « une assurance vie luxembourgeoise classée par Sharpe ».",
            "Pour chaque contrat : nombre de supports, frais de gestion et d'entrée, taux du fonds euros, et les médianes à 3 ans de son univers (performance, volatilité, Sharpe).",
            "Une médiane n'est donnée qu'à partir de 10 supports notés : en dessous, elle ne résume rien.",
          ],
        },
        {
          heading: "Comment l'utiliser",
          items: [
            "Filtrez par enveloppe ou sur le Luxembourg, puis triez sur le critère qui compte pour le client.",
            "Cochez deux ou trois contrats pour les comparer côte à côte.",
            "Ouvrez un contrat pour voir son univers complet et ses meilleurs supports.",
          ],
        },
      ],
    },
  },
  {
    prefixes: ["/partenaires"],
    guide: {
      title: "Partenaires",
      intro:
        "Le choix du partenaire : le mapping exhaustif des partenaires et de leurs contrats pour savoir où loger fiscalement chaque support, avec qui travailler, ce que chacun propose (contrats, frais, rémunération) et ses forces et limites.",
      sections: [
        {
          heading: "Sur cette page",
          items: [
            "Une zone de demande en plein texte : « le PER de Suravenir », « les contrats de capitalisation encore commercialisés ».",
            "Des onglets d'enveloppe : Assurance vie, Capitalisation, PER, PEA.",
            "Une grille de cartes partenaire : nombre de supports référencés, liste des contrats et leur statut (ouvert / fermé).",
          ],
        },
        {
          heading: "Comment l'utiliser",
          items: [
            "Décrivez ce que vous cherchez : l'enveloppe se règle, la liste se restreint, et la fiche s'ouvre directement quand la demande ne nomme qu'un partenaire ou qu'un contrat.",
            "Cliquez un contrat pour ouvrir sa fiche : enveloppe, supports référencés, frais et rémunération, répartition (classes, zones, gestionnaires, risque).",
            "Comparez les partenaires pour choisir où loger un support trouvé à la recherche.",
            "Depuis la fiche, « Voir les supports » ouvre le screener filtré sur ce contrat ; cliquez un partenaire pour afficher tous ses supports au screener.",
          ],
        },
      ],
    },
  },
  {
    // Plus spécifique que /simulateurs → doit précéder l'entrée générique.
    prefixes: ["/simulateurs/analyse-portefeuille"],
    guide: {
      title: "Analyser un portefeuille existant",
      intro:
        "Le diagnostic de ce que le client détient déjà : Charlie consolide le portefeuille et recommande, sans refaire l'allocation.",
      sections: [
        {
          heading: "Sur cette page",
          items: [
            "Un portefeuille type à l'ouverture (cinq supports courants sur 100 000 €) : de quoi voir le diagnostic tout de suite, remplacé par le premier relevé déposé et démarqué dès la première retouche.",
            "Le dépôt des relevés (PDF, Excel ou CSV, jamais conservés) et la validation des positions : contrat reconnu ou à choisir, montants éditables, fonds à ajouter à la main.",
            "« Analyser » ouvre une page entièrement dédiée, au même rendu que « Construire » : bandeau de synthèse, répartition, distribution du risque, diversification, frais et historique, plus les points d'attention triés par impact (corrélation, concentration, frais).",
            "Un fonds hors catalogue (produit structuré, fonds fermé…) se documente en place via son DIC / reporting, pour rejoindre l'analyse au lieu d'en être exclu.",
          ],
        },
        {
          heading: "Comment l'utiliser",
          items: [
            "Posez les relevés du client par-dessus le portefeuille type, vérifiez les contrats et les montants, puis cliquez « Analyser » pour ouvrir la page de diagnostic dédiée.",
            "Pour une ligne absente de la base : cliquez « Déposez son DIC/reporting » sur la position. Charlie en extrait nom, frais et SRI.",
            "Prolongez si besoin dans l'onglet Frais, ou basculez vers « Construire un portefeuille » pour proposer une réallocation complète.",
          ],
        },
      ],
    },
  },
  {
    prefixes: ["/portefeuille"],
    guide: {
      title: "Portefeuille",
      intro:
        "L'atelier de construction : le portefeuille d'un client bâti de A à Z, cohérent avec son profil (contrat → allocation optimisée max-Sharpe ou HRP, back-test historique, proposition PowerPoint). Pour diagnostiquer un portefeuille déjà en place, voir le simulateur « Analyser un portefeuille ».",
      sections: [
        {
          heading: "Sur cette page",
          items: [
            "Une zone de demande en plein texte : décrivez le client et le portefeuille, les deux blocs se remplissent et la construction se lance.",
            "Le profil du client, enregistré automatiquement : il pilote les contraintes du portefeuille. Sans niveau de risque coché, c'est le niveau médian qui s'applique, celui que montre le formulaire.",
            "Les réglages du conseiller : contrat visé, moteur de pondération (max-Sharpe ou HRP), nombre de supports, plafond de risque (SRI), zones, ESG, frais maximum.",
            "« Construire » ouvre une page entièrement dédiée : supports et poids, indicateurs attendus (rendement / volatilité / Sharpe, SRI pondéré), plan de Markowitz interactif, matrice de corrélation et back-test historique.",
            "Sur cette page dédiée, les projets du client (une poche par objectif) et le pilotage support par support (imposer, écarter, remplacer).",
          ],
        },
        {
          heading: "Comment l'utiliser",
          items: [
            "Décrivez la demande en une phrase, ou renseignez le profil et les réglages, puis construisez.",
            "Sur la page dédiée, ajustez les poids (curseurs de Markowitz) ou écartez un support : le portefeuille et le back-test se recalculent.",
            "Affinez support par support, puis téléchargez la proposition d'investissement en PDF ou PowerPoint.",
          ],
        },
      ],
    },
  },
  {
    prefixes: ["/frais"],
    guide: {
      title: "Frais",
      intro:
        "La comptabilité du portefeuille : ce qu'il rapporte, ce que gagne le cabinet et ce qu'il coûte au client. Rétrocessions récurrentes et commission d'entrée, cumulées et détaillées support par support, avec le partage assureur / société de gestion / cabinet, prêtes à éditer en rapport.",
      sections: [
        {
          heading: "Sur cette page",
          items: [
            "Un dossier type à l'ouverture (versement, durée, part d'unités de compte) : de quoi voir le chiffrage tout de suite, remplacé par ce que vous saisissez, importez ou décrivez.",
            "Les paramètres du contrat (frais d'entrée / gestion / sortie) et des UC, pré-remplis par des valeurs de place, surchargeables.",
            "Des UC réelles ajoutées depuis la base (performance 5 ans et frais réels), pondérées.",
            "Les résultats : valeur nette vs brute, coût de structure, part des frais dans le gain, courbe des frais cumulés par poste, projections 5 / 10 / 15 ans, détail par UC.",
          ],
        },
        {
          heading: "Comment l'utiliser",
          items: [
            "Posez le contrat et le montant du client par-dessus le dossier type, ajoutez ses UC, ajustez les frais si besoin.",
            "Lisez les frais en regard des gains (transparence DDA) et comparez les projections par horizon.",
          ],
        },
      ],
    },
  },
  {
    prefixes: ["/simulateurs"],
    guide: {
      title: "Simulateurs",
      intro:
        "Le chiffrage patrimonial et fiscal : 26 simulateurs déterministes, des barèmes officiels tenus par millésime, et un résultat exportable en deck.",
      sections: [
        {
          heading: "Sur cette page",
          items: [
            "Une barre en langage naturel : décrivez le calcul (« économie d'impôt pour 8 000 € sur un PER, 95 000 € de revenus, 2 parts ») et Charlie ouvre le bon simulateur, pré-rempli.",
            "Le catalogue par familles : Patrimoine, Épargne et projection, Retraite, Fiscalité, Immobilier.",
            "« Analyser un portefeuille », en tête de la famille Patrimoine : le diagnostic d'un portefeuille déjà en place, à partir des relevés du client.",
            "Un résultat chiffré avec ses hypothèses, ses graphiques et le détail poste par poste.",
            "Un export PowerPoint aux couleurs du cabinet, graphiques compris.",
          ],
        },
        {
          heading: "Comment l'utiliser",
          items: [
            "Partez d'une phrase, ou ouvrez directement le simulateur depuis sa famille dans le catalogue : chacun s'ouvre sur des valeurs types et calcule tout de suite.",
            "Les valeurs suivent d'un parcours à l'autre : un portefeuille construit, un relevé analysé ou une simulation de frais alimentent le simulateur suivant, et la page indique d'où viennent les chiffres.",
            "En fin de résultat, « Aller plus loin » enchaîne sur le simulateur voisin en reportant ce qui a déjà été saisi.",
          ],
        },
      ],
    },
  },
  {
    prefixes: ["/cabinet"],
    guide: {
      title: "Mon cabinet",
      intro:
        "Les réglages de votre cabinet, renseignés une fois et réutilisés par toute la plateforme (portefeuille, rapports) : nom du cabinet, partenaires et conventions de rétrocession.",
      sections: [
        {
          heading: "Sur cette page",
          items: [
            "Le nom du cabinet / conseiller, repris automatiquement dans les études et les rapports.",
            "Vos partenaires : recherchez et ajoutez les partenaires avec lesquels vous travaillez.",
            "Pour chaque partenaire, les contrats référencés et vos conventions de rétrocession.",
          ],
        },
        {
          heading: "Comment l'utiliser",
          items: [
            "Ajoutez vos partenaires : la sélection alimente le référencement et le portefeuille.",
            "Renseignez les rétrocessions par contrat pour qu'elles remontent dans les restitutions.",
            "Une fois rempli, tout le reste de la plateforme réutilise ces informations sans re-saisie.",
          ],
        },
      ],
    },
  },
  {
    prefixes: ["/reglages"],
    guide: {
      title: "Réglages",
      intro: "Ce qui fait tourner Charlie sur votre poste : vos fonds, la clé IA et l'état de votre base.",
      sections: [
        {
          heading: "Comment l'utiliser",
          items: [
            "Déposez l'export CSV ou Excel de vos fonds. Un export CHARLIE est lu directement, un autre format est lu par l'IA.",
            "Vérifiez l'aperçu : chaque champ reconnu, sa colonne et deux exemples. Corrigez une colonne ou retirez-la, puis validez.",
            "Un fonds déjà dans votre base est mis à jour, jamais effacé : une case vide garde la valeur existante.",
            "Redéposez un export récent quand la base le signale.",
          ],
        },
      ],
    },
  },
  {
    prefixes: ["/fonds/"],
    guide: {
      title: "Fiche fonds",
      intro:
        "La fiche complète d'un fonds : performance, risque, frais, composition, durabilité et référencement au même endroit.",
      sections: [
        {
          heading: "Sur cette page",
          items: [
            "L'en-tête : nom, ISIN, gestionnaire, type de produit, et les badges d'éligibilité (PEA, PER, AV France / Luxembourg, CTO).",
            "Les indicateurs : performance 1/3/5 ans vs indice, volatilité, Sharpe, drawdown, alpha, frais (TER, entrée / sortie), encours.",
            "Les notations SRI et Morningstar ; les données ESG (article SFDR, taxonomie, PAI).",
            "La composition : principales lignes, ventilation sectorielle et géographique, historique de VL.",
            "Les partenaires qui référencent le fonds et dans quels contrats.",
          ],
        },
        {
          heading: "Comment l'utiliser",
          items: [
            "Comparez la performance à l'indice de référence et vérifiez les frais réels.",
            "Contrôlez les enveloppes éligibles via les badges de l'en-tête.",
            "Cliquez un contrat pour retrouver au screener les supports du même partenaire.",
          ],
        },
      ],
    },
  },
];

// Guide par défaut, servi en repli sur les routes non listées (racine,
// redirections, pages transverses). Il décrit l'outil, pas un écran : c'est
// justement parce qu'on ne sait pas où on est qu'il est servi.
const HOME_GUIDE: PageGuide = {
  title: "Charlie",
  intro:
    "Cinq onglets pour le travail du CGP : trouver le support, choisir le contrat, bâtir l'allocation, diagnostiquer l'existant, retrouver le dossier.",
  sections: [
    {
      heading: "Les onglets",
      items: [
        "Recherche : les fonds de votre base, avec performance, volatilité et Sharpe à 3 ans.",
        "Gamme produit : vos assureurs et vos contrats, avec la liste d'UC de chaque contrat, et le catalogue public des contrats.",
        "Portefeuille : l'allocation, à partir d'un profil client.",
        "Analyse de l'existant : le diagnostic d'un portefeuille à partir du relevé du client.",
        "Dossiers : les dossiers clients enregistrés sur ce poste.",
      ],
    },
    {
      heading: "Comment l'utiliser",
      items: [
        "Sur chaque onglet, la zone de texte suffit : décrivez ce que vous cherchez en une phrase.",
        "Réglages, en pied de rail, accueille le dépôt de vos fonds, la clé IA et la sauvegarde.",
      ],
    },
  ],
};

/**
 * Sélectionne le guide correspondant au chemin courant. Repli sur le guide
 * général pour toute route non listée (racine, redirections, pages
 * transverses). Pur.
 */
export function guideForPath(pathname: string): PageGuide {
  const hit = GUIDES.find((g) => g.prefixes.some((p) => pathname === p || pathname.startsWith(p)));
  return hit ? hit.guide : HOME_GUIDE;
}
