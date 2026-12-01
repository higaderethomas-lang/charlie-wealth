// Défiscalisation FCPI / FIP : réduction d'IR au titre de la souscription de
// parts (art. 199 terdecies-0 A CGI). Versement plafonné (12 000 € seul /
// 24 000 € couple), réduction = versement retenu × taux. Le taux est révisé
// chaque loi de finances — laissé en CHAMP avec défaut par dispositif. Déterministe.

import type { SimulateurDef, CalcValues, CalcDiagnostic } from "../types";
import { eur, pct, num, str, bool } from "../types";

const PLAFOND_VERSEMENT_SEUL = 12_000;
const PLAFOND_VERSEMENT_COUPLE = 24_000;
const PLAFOND_NICHES = 10_000; // plafonnement global des niches fiscales / an

/** Taux de réduction par défaut selon le dispositif (à ajuster chaque LF). */
export function tauxParDispositif(dispositif: string): number {
  switch (dispositif) {
    case "fip_corse_om":
      return 0.3; // FIP Corse et Outre-mer
    default:
      return 0.18; // FCPI / FIP de droit commun
  }
}

function compute(v: CalcValues) {
  const montant = num(v, "montant");
  const dispositif = str(v, "dispositif") || "fcpi";
  const couple = bool(v, "couple");
  const tauxSaisi = num(v, "taux");
  const taux = tauxSaisi > 0 ? tauxSaisi / 100 : tauxParDispositif(dispositif);

  const plafond = couple ? PLAFOND_VERSEMENT_COUPLE : PLAFOND_VERSEMENT_SEUL;
  const versementRetenu = Math.min(montant, plafond);
  const partNonReduite = Math.max(0, montant - plafond);
  const reduction = versementRetenu * taux;
  const ticketNet = montant - reduction;
  const tauxEffectif = montant > 0 ? reduction / montant : 0;

  const notes = [
    `Versement retenu : ${eur(versementRetenu)} (plafond ${eur(plafond)}${couple ? " pour un couple" : ""}) × ${pct(taux * 100)} de réduction.`,
    partNonReduite > 0 ? `${eur(partNonReduite)} au-delà du plafond n'ouvrent pas de réduction.` : "Versement intégralement dans le plafond.",
    `Réduction imputable sur l'impôt de l'année, dans le plafonnement global des niches fiscales (${eur(PLAFOND_NICHES)}/an, base du calcul ci-dessous). Les FIP Corse et Outre-mer y restent soumis malgré leur taux majoré : le plafond relevé à 18 000 € vise le Girardin industriel et les Sofica, pas eux.`,
    "Contrepartie : risque de perte en capital et blocage des parts 5 à 10 ans. Le taux de réduction évolue à chaque loi de finances.",
  ];

  // Ce que le client doit récupérer, au minimum, pour ne pas perdre d'argent :
  // la réduction ne compense une perte en capital que jusqu'à ce seuil.
  const seuilEquilibre = montant > 0 ? (ticketNet / montant) * 100 : 0;
  const plafondRestant = Math.max(0, plafond - versementRetenu);
  const partNiches = PLAFOND_NICHES > 0 ? (reduction / PLAFOND_NICHES) * 100 : 0;

  const diagnostics: CalcDiagnostic[] = [
    {
      label: `${eur(montant)} investis coûtent réellement ${eur(ticketNet)}.`,
      detail: `La réduction de ${eur(reduction)} ramène l'effort à ${pct(seuilEquilibre)} du montant. Le placement peut perdre jusqu'à ${pct(100 - seuilEquilibre)} de sa valeur avant que l'opération ne devienne perdante.`,
      tone: "ok",
    },
    {
      label: "L'avantage fiscal ne fait pas le rendement.",
      detail: "Parts bloquées 5 à 10 ans, risque de perte en capital, valorisation à la sortie incertaine. La réduction compense un risque, elle ne le supprime pas.",
      tone: "warn",
    },
  ];

  if (partNonReduite > 0) {
    diagnostics.push({
      label: `${eur(partNonReduite)} n'ouvrent aucune réduction.`,
      detail: `Le plafond de versement est de ${eur(plafond)}${couple ? " pour un couple" : ""}. Au-delà, l'investissement conserve son risque sans contrepartie fiscale.`,
      tone: "bad",
    });
  } else if (plafondRestant > 0) {
    diagnostics.push({
      label: `${eur(plafondRestant)} de plafond encore disponibles.`,
      detail: `Les mobiliser apporterait jusqu'à ${eur(plafondRestant * taux)} de réduction supplémentaire, au même taux de ${pct(taux * 100)}.`,
      tone: "ok",
    });
  }

  diagnostics.push({
    label: `Cette réduction consomme ${pct(partNiches)} du plafond des niches.`,
    detail: `Le plafonnement global est de ${eur(PLAFOND_NICHES)} par an, toutes réductions confondues. Il faut le vérifier avec les autres dispositifs déjà engagés par le foyer.`,
    tone: partNiches > 60 ? "warn" : "ok",
  });

  return {
    kpis: [
      {
        label: "Réduction d'impôt",
        value: eur(reduction),
        tone: "ok" as const,
      },
      {
        label: "Ticket net",
        value: eur(ticketNet),
      },
      {
        label: "Taux effectif",
        value: pct(tauxEffectif * 100),
      },
      {
        label: "Perte absorbable",
        value: pct(100 - seuilEquilibre),
      },
      {
        label: "Versement retenu",
        value: eur(versementRetenu),
        tone: partNonReduite > 0 ? ("warn" as const) : ("ok" as const),
},
      {
        label: "Part du plafond des niches",
        value: pct(partNiches),
        tone: partNiches > 60 ? ("warn" as const) : ("ok" as const),
      },
    ],
    diagnostics,
    charts: [
      {
        type: "donut" as const,
        title: "Décomposition de l'investissement",
        items: [
          { label: "Effort net", value: ticketNet },
          { label: "Réduction d'impôt", value: reduction },
        ].filter((i) => i.value > 0),
      },
      {
        type: "progress" as const,
        title: `Réduction face au plafond des niches (${eur(PLAFOND_NICHES)})`,
        max: PLAFOND_NICHES,
        maxLabel: "Plafond des niches",
        items: [{ label: "Réduction obtenue", value: reduction }],
      },
    ],
    tables: [
      {
        title: "Du versement à l'effort réel",
        columns: ["Poste", "Montant"],
        rows: [
          ["Montant investi", eur(montant)],
          ["Versement ouvrant droit à réduction", eur(versementRetenu)],
          ...(partNonReduite > 0 ? [["Fraction hors plafond", eur(partNonReduite)]] : []),
          [`Réduction d'impôt (${pct(taux * 100)})`, eur(reduction)],
        ],
        total: ["Ticket net", eur(ticketNet)],
      },
    ],
    notes,
    refs: ["Art. 199 terdecies-0 A CGI", `Plafond niches ${eur(PLAFOND_NICHES)}`],
  };
}

const def: SimulateurDef = {
  id: "defisc-fcpi-fip",
  title: "Défiscalisation FCPI / FIP",
  description:
    "Réduction d'impôt sur le revenu d'une souscription FCPI ou FIP : versement plafonné, réduction obtenue, ticket net et taux effectif.",
  category: "fiscalite",
  aliases: ["réduire l'impôt", "réduire son impôt sur le revenu", 
    "FCPI",
    "FIP",
    "réduction d'impôt",
    "défiscalisation",
    "199 terdecies",
    "fonds innovation proximité",
    "réduire son IR",
    "FIP Corse",
  ],
  related: ["impot-revenu", "per-economie-impot"],
  fields: [
    { key: "montant", label: "Montant investi", type: "eur", default: 10_000, min: 0 },
    {
      key: "dispositif",
      label: "Dispositif",
      type: "enum",
      default: "fcpi",
      options: [
        { value: "fcpi", label: "FCPI (innovation)" },
        { value: "fip", label: "FIP (proximité)" },
        { value: "fip_corse_om", label: "FIP Corse / Outre-mer" },
      ],
    },
    {
      key: "couple",
      semantic: "couple",
      label: "Couple (marié / pacsé)",
      type: "bool",
      default: false,
      help: "Plafond de versement porté à 24 000 €.",
    },
    {
      key: "taux",
      label: "Taux de réduction",
      type: "pct",
      default: 0,
      min: 0,
      max: 30,
      required: false,
      help: "Laisser vide pour le taux par défaut du dispositif (18 %, ou 30 % Corse/Outre-mer, le taux le plus élevé connu). À ajuster selon la loi de finances en vigueur.",
    },
  ],
  compute,
};

export default def;
