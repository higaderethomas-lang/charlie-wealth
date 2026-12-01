// Exemples qui défilent dans la zone de demande des cinq onglets de travail.
//
// Une zone vide ne dit pas ce qu'elle sait lire. Un exemple unique le dit à
// moitié : le conseiller croit que l'onglet n'attend que ça (« 300 k€ sur 10
// ans ») et n'essaie jamais le reste. Les exemples défilent donc, et chaque
// liste couvre l'ÉTENDUE de ce que l'onglet comprend, pas dix variantes d'une
// même phrase. C'est la même intention que la rotation de la couverture
// publique (`landing/hero.tsx`), appliquée à l'outil.
//
// Règle dure : un exemple est une PROMESSE. On n'écrit ici que des demandes que
// l'onglet sait réellement lire. Un exemple que le parseur ne comprend pas
// renvoie « rien de lisible » sur la phrase même que l'écran venait de
// suggérer. Les gardes de `promptExamples.test.ts` tiennent cette règle.

/** Recherche : les filtres du screener, cf. `ParsedFilters` dans lib/types. */
export const EXEMPLES_RECHERCHE = [
  "Un ETF monde capitalisant éligible au PEA, moins de 0,25 % de frais.",
  "Des fonds obligataires article 9, SRI 3 au plus.",
  "Le fonds actions Europe le plus performant sur 5 ans, frais sous 1 %.",
  "Une SCPI diversifiée en Europe, taux de distribution supérieur à 5 %.",
  "Des fonds actions États-Unis en gestion passive, encours au-dessus de 500 M€.",
  "Un fonds monétaire euro pour placer de la trésorerie.",
  "Des fonds labellisés ISR, sans énergies fossiles.",
  "De l'obligataire daté à échéance 2029.",
  "Des fonds actions émergentes distribuants, perte maximale limitée à 20 %.",
  "Des fonds référencés chez Suravenir qui battent leur indice sur 3 ans.",
];

/** Portefeuille : profil client + réglages d'allocation, cf. lib/portfolioBrief. */
export const EXEMPLES_PORTEFEUILLE = [
  "Couple de 52 ans, 300 k€ à placer sur 10 ans, profil prudent.",
  "Un portefeuille équilibré chez Generali, 8 lignes au plus.",
  "60 % d'actions, 40 % d'obligations, horizon 15 ans.",
  "150 k€ sur un PER, profil dynamique, que des ETF.",
  "Portefeuille article 8 au minimum, sans énergies fossiles ni tabac.",
  "Pas plus de 20 % par ligne, SRI 4 maximum.",
  "Une allocation défensive avec 30 % de fonds en euros.",
  "200 k€ chez Spirica, au moins 20 % d'immobilier.",
  "Profil équilibré, frais courants sous 1 %, gestion indicielle.",
  "Retraité de 68 ans, 400 k€ sur 8 ans, exposition Europe et monde.",
];

/** Simulateurs : une situation à chiffrer, le catalogue fait le reste. */
export const EXEMPLES_SIMULATEURS = [
  "Mon client verse 5 000 € sur son PER, TMI 41 %, marié 2 enfants. Combien d'impôt en moins ?",
  "Achat en nue-propriété d'un appartement de 300 k€, décote de 35 % sur 15 ans.",
  "Rachat partiel de 30 000 € sur une assurance vie de 8 ans.",
  "Sortie en capital d'un PER de 150 k€ à 64 ans, TMI 30 %.",
  "Plus-value sur la vente d'un appartement acheté 180 k€ en 2012.",
  "Rembourser le crédit par anticipation ou placer 50 k€ ?",
  "Capacité d'emprunt avec 3 500 € de revenus et 20 % d'apport.",
  "Revenus LMNP d'un studio meublé loué 650 € par mois.",
  "Ce que rapportent 100 k€ placés à 4 % pendant 12 ans.",
  "Déficit foncier sur 25 000 € de travaux et 12 000 € de loyers.",
];

/**
 * Frais : la phrase ne porte que trois grandeurs (montant, durée, part d'UC),
 * cf. `readFeeBrief`. Chaque exemple en cite au moins une, sinon l'écran
 * répondrait « rien de chiffrable » à sa propre suggestion.
 */
export const EXEMPLES_FRAIS = [
  "300 k€ placés sur 10 ans, 60 % d'UC.",
  "Un versement de 150 000 € sur 8 ans, 100 % en unités de compte.",
  "500 k€ à investir sur 20 ans, 40 % d'UC.",
  "80 k€ placés sur 15 ans, 75 % d'UC.",
  "900 k€ sur 12 ans, 70 % en unités de compte.",
  "250 k€ sur 5 ans, 30 % d'UC.",
  "Un contrat alimenté de 50 000 €, horizon 10 ans.",
  "600 k€ sur 25 ans, 80 % d'UC.",
  // Les taux se lisent aussi désormais : les exemples doivent le montrer, sinon
  // personne ne pense à les écrire.
  "200 k€ sur 10 ans avec 2 % de frais courants.",
  "300 k€ sur 12 ans, 0,8 % de frais de gestion et 3 % de frais d'entrée.",
  "400 k€ sur 30 ans, 20 % d'UC, 1,2 % de frais courants.",
];

/**
 * Partenaires : lecture déterministe du référentiel (assureur, contrat,
 * enveloppe, statut de commercialisation), cf. lib/partnerQuery. Les noms cités
 * existent en base : un nom inconnu ne pré-sélectionne rien.
 */
export const EXEMPLES_PARTENAIRES = [
  "Le PER de Suravenir.",
  "Le contrat Himalia de Generali.",
  "Les contrats de capitalisation encore commercialisés.",
  "Comparer Spirica et Suravenir.",
  "Les assurances vie d'Apicil.",
  "Les contrats de Cardif, y compris les fermés.",
  "Les PER de Spirica.",
  "Amplea Vie.",
  "Les contrats d'AXA encore ouverts.",
  "Les PEA assurance de Cardif.",
  // L'onglet sait désormais CLASSER, pas seulement retrouver un nom. Sans
  // exemples, personne ne pense à poser la question : c'est ici qu'on le montre.
  "Le contrat avec les frais les plus bas.",
  "Quel assureur référence le plus de supports ?",
  "Le meilleur contrat pour avoir des ETF.",
  "Les contrats au meilleur taux de fonds euros.",
  "L'assureur le plus solide.",
];
