// Défiscalisation immobilière : Malraux, Monument historique, Denormandie,
// statut du bailleur privé.
//
// 🛑 CES DISPOSITIFS NE FONCTIONNENT PAS DE LA MÊME FAÇON, et c'est ce qui rend
// leur comparaison si souvent fausse :
//   • une RÉDUCTION D'IMPÔT (Malraux, Denormandie) s'impute sur l'impôt dû.
//     Elle vaut son montant, quelle que soit la tranche du contribuable — et
//     elle est perdue si l'impôt de l'année ne suffit pas à l'absorber ;
//   • une DÉDUCTION du revenu (Monument historique, amortissement du bailleur
//     privé) réduit l'assiette. Elle ne vaut que la tranche marginale, donc
//     beaucoup plus pour un contribuable à 45 % que pour un autre à 30 %.
// Comparer 30 % de réduction à 100 % de déduction sans passer par l'économie
// réelle d'impôt n'a aucun sens, et c'est pourtant l'argument de vente courant.
//
// 🛑 Le PLAFONNEMENT DES NICHES à 10 000 € par an ne concerne que certains
// d'entre eux. Malraux et Monument historique y échappent : c'est ce qui les
// rend seuls capables d'absorber un impôt élevé.
//
// Les taux sont PARAMÉTRABLES : ils changent à chaque loi de finances, et un
// simulateur qui les fige devient faux sans prévenir.
//
// 100 % déterministe.

import type { SimulateurDef, CalcValues, CalcDiagnostic } from "../types";
import { eur, pct, num, str } from "../types";
import { PS_TAUX_MAINTENU } from "../fiscal";

export type DispositifImmo = "malraux" | "monument" | "denormandie" | "bailleur_prive";

/** Plafonnement global des niches fiscales (art. 200-0 A CGI). */
export const PLAFOND_NICHES = 10_000;
/** Plafond de travaux Malraux, sur quatre années consécutives. */
export const MALRAUX_PLAFOND_TRAVAUX = 400_000;
/** Base de dépenses retenue par Denormandie. */
export const DENORMANDIE_PLAFOND = 300_000;
/** Part du prix d'acquisition amortissable, statut du bailleur privé. */
export const BAILLEUR_BASE_AMORTISSABLE = 0.8;

export interface AvantageFiscal {
  /** Avantage total sur toute la durée du dispositif. */
  total: number;
  /** Avantage de la première année. */
  annuel: number;
  /** Nombre d'années sur lesquelles il se répartit. */
  annees: number;
  /** L'avantage s'impute-t-il sur l'impôt (réduction) ou sur l'assiette ? */
  nature: "reduction" | "deduction";
  /** Entre-t-il dans le plafonnement global des niches ? */
  plafonne: boolean;
  /** Assiette retenue, une fois les plafonds propres au dispositif appliqués. */
  assiette: number;
}

/**
 * Avantage fiscal d'un dispositif, avant confrontation au plafond des niches.
 *
 * `tmi` ne sert qu'aux DÉDUCTIONS : une réduction d'impôt vaut son montant
 * nominal, indépendamment de la tranche. C'est la distinction que ce module
 * existe pour tenir.
 */
export function avantageDispositif(params: {
  dispositif: DispositifImmo;
  /** Prix d'acquisition, ou montant des travaux selon le dispositif. */
  montant: number;
  tmi: number;
  /** Taux de réduction ou d'amortissement, en fraction. */
  taux: number;
  /** Durée d'engagement ou d'étalement, en années. */
  annees: number;
  /** Plafond annuel d'amortissement du statut du bailleur privé. */
  plafondAnnuel?: number;
}): AvantageFiscal {
  const { dispositif, montant, tmi, taux, annees } = params;
  const n = Math.max(1, Math.round(annees));

  if (dispositif === "malraux") {
    // Réduction d'impôt sur les travaux, plafonnés à 400 000 € sur quatre ans.
    const assiette = Math.min(Math.max(0, montant), MALRAUX_PLAFOND_TRAVAUX);
    const total = assiette * taux;
    return { total, annuel: total / n, annees: n, nature: "reduction", plafonne: false, assiette };
  }

  if (dispositif === "monument") {
    // Déduction du revenu GLOBAL, sans plafond : elle ne vaut que la tranche
    // marginale, mais elle peut absorber un impôt qu'aucune réduction plafonnée
    // n'atteindrait.
    const assiette = Math.max(0, montant);
    const total = assiette * taux * tmi;
    return { total, annuel: total / n, annees: n, nature: "deduction", plafonne: false, assiette };
  }

  if (dispositif === "denormandie") {
    // Réduction d'impôt étalée sur la durée d'engagement, base plafonnée.
    const assiette = Math.min(Math.max(0, montant), DENORMANDIE_PLAFOND);
    const total = assiette * taux;
    return { total, annuel: total / n, annees: n, nature: "reduction", plafonne: true, assiette };
  }

  // Statut du bailleur privé : amortissement déduit des revenus fonciers, sur
  // 80 % du prix, avec un plafond ANNUEL de déduction.
  const assiette = Math.max(0, montant) * BAILLEUR_BASE_AMORTISSABLE;
  const amortissementBrut = assiette * taux;
  const amortissement = params.plafondAnnuel != null
    ? Math.min(amortissementBrut, params.plafondAnnuel)
    : amortissementBrut;
  // Déduit du revenu foncier : il économise la tranche marginale ET les
  // prélèvements sociaux, restés à 17,2 % sur les revenus fonciers.
  const annuel = amortissement * (tmi + PS_TAUX_MAINTENU);
  return { total: annuel * n, annuel, annees: n, nature: "deduction", plafonne: false, assiette };
}

const NOMS: Record<DispositifImmo, string> = {
  malraux: "Malraux",
  monument: "Monument historique",
  denormandie: "Denormandie",
  bailleur_prive: "Statut du bailleur privé",
};

function compute(v: CalcValues) {
  const dispositif = (str(v, "dispositif") || "malraux") as DispositifImmo;
  const montant = num(v, "montant");
  const tmi = num(v, "tmi") / 100;
  const tauxSaisi = num(v, "taux") / 100;
  const annees = num(v, "annees");
  const plafondAnnuel = num(v, "plafond_annuel");
  const autresNiches = num(v, "autres_niches");

  const a = avantageDispositif({
    dispositif, montant, tmi, taux: tauxSaisi, annees,
    plafondAnnuel: dispositif === "bailleur_prive" && plafondAnnuel > 0 ? plafondAnnuel : undefined,
  });

  // Plafonnement global des niches : il ne mord que sur les dispositifs
  // concernés, et se calcule sur l'avantage ANNUEL, autres niches comprises.
  const margeNiches = Math.max(0, PLAFOND_NICHES - autresNiches);
  const perduParPlafond = a.plafonne ? Math.max(0, a.annuel - margeNiches) : 0;
  const avantageAnnuelRetenu = a.annuel - perduParPlafond;
  const avantageTotalRetenu = avantageAnnuelRetenu * a.annees;

  const effortNet = montant - avantageTotalRetenu;
  const rendementFiscal = montant > 0 ? (avantageTotalRetenu / montant) * 100 : 0;

  const diagnostics: CalcDiagnostic[] = [
    {
      label: `${eur(avantageTotalRetenu)} d'avantage fiscal, soit ${pct(rendementFiscal)} du montant engagé.`,
      detail: `${eur(avantageAnnuelRetenu)} par an pendant ${a.annees} ans. ${eur(montant)} investis reviennent à ${eur(effortNet)} une fois l'avantage encaissé.`,
      tone: "ok",
    },
  ];

  if (a.nature === "deduction") {
    diagnostics.push({
      label: `C'est une DÉDUCTION : elle ne vaut que votre tranche de ${pct(tmi * 100)}.`,
      detail: dispositif === "monument"
        ? `Les ${eur(a.assiette)} de travaux s'imputent sur le revenu global, mais n'économisent que l'impôt qu'ils évitent : ${eur(a.total)}. À ${pct(tmi * 100)}, chaque euro déduit en rapporte ${pct(tmi * 100)} : le dispositif ne prend tout son sens qu'aux tranches les plus hautes.`
        : `L'amortissement de ${eur(a.annuel / (tmi + PS_TAUX_MAINTENU))} par an se déduit des revenus fonciers : il économise la tranche marginale ET les prélèvements sociaux de ${pct(PS_TAUX_MAINTENU * 100)}, soit ${pct((tmi + PS_TAUX_MAINTENU) * 100)} au total. Encore faut-il avoir des revenus fonciers à effacer.`,
      tone: tmi >= 0.41 ? "ok" : "warn",
    });
    if (tmi < 0.3) {
      diagnostics.push({
        label: "À cette tranche, une déduction rapporte peu.",
        detail: `Une réduction d'impôt de même assiette rapporterait bien davantage : elle vaut son montant nominal, quelle que soit la tranche. C'est l'arbitrage à poser avant de choisir le dispositif, pas après avoir signé.`,
        tone: "bad",
      });
    }
  } else {
    diagnostics.push({
      label: "C'est une RÉDUCTION : elle vaut son montant, quelle que soit la tranche.",
      detail: `${eur(a.total)} s'imputent directement sur l'impôt dû. Revers de la médaille : elle est PERDUE si l'impôt de l'année ne suffit pas à l'absorber, et elle ne se reporte pas. Il faut donc vérifier que le foyer paie au moins ${eur(a.annuel)} d'impôt chaque année.`,
      tone: "warn",
    });
  }

  if (a.plafonne) {
    if (perduParPlafond > 0) {
      diagnostics.push({
        label: `${eur(perduParPlafond)} d'avantage perdus chaque année par le plafonnement.`,
        detail: `Le plafond global des niches est de ${eur(PLAFOND_NICHES)} par an${autresNiches > 0 ? `, dont ${eur(autresNiches)} déjà consommés par d'autres dispositifs` : ""} : seuls ${eur(avantageAnnuelRetenu)} sont réellement imputables. Sur ${a.annees} ans, la perte atteint ${eur(perduParPlafond * a.annees)}. Un dispositif hors plafond aurait absorbé la totalité.`,
        tone: "bad",
      });
    } else {
      diagnostics.push({
        label: `L'avantage tient dans le plafond des niches.`,
        detail: `${eur(a.annuel)} par an contre ${eur(margeNiches)} de marge disponible. Attention à ne pas cumuler d'autres réductions plafonnées la même année : elles se partagent la même enveloppe de ${eur(PLAFOND_NICHES)}.`,
        tone: "ok",
      });
    }
  } else {
    diagnostics.push({
      label: "Ce dispositif échappe au plafonnement des niches.",
      detail: `L'avantage s'impute en totalité, hors de l'enveloppe de ${eur(PLAFOND_NICHES)} par an. C'est ce qui rend ${NOMS[dispositif]} capable d'absorber un impôt élevé, là où un dispositif plafonné bute à ${eur(PLAFOND_NICHES)}.`,
      tone: "ok",
    });
  }

  if (dispositif === "malraux" && montant > MALRAUX_PLAFOND_TRAVAUX) {
    diagnostics.push({
      label: `${eur(montant - MALRAUX_PLAFOND_TRAVAUX)} de travaux hors assiette.`,
      detail: `Le plafond est de ${eur(MALRAUX_PLAFOND_TRAVAUX)} sur quatre années consécutives. Au-delà, les travaux n'ouvrent aucune réduction : étaler le chantier sur deux périodes de quatre ans ouvre un second plafond.`,
      tone: "bad",
    });
  }

  if (dispositif === "denormandie" && montant > DENORMANDIE_PLAFOND) {
    diagnostics.push({
      label: `Base plafonnée à ${eur(DENORMANDIE_PLAFOND)}.`,
      detail: `${eur(montant - DENORMANDIE_PLAFOND)} du prix n'ouvrent aucune réduction. Le dispositif suppose par ailleurs des travaux d'au moins 25 % du coût total de l'opération, dans une commune éligible.`,
      tone: "warn",
    });
  }

  if (dispositif === "bailleur_prive") {
    diagnostics.push({
      label: "L'amortissement se reprend à la revente.",
      detail: "Comme en location meublée, les amortissements déduits viennent minorer le prix d'acquisition retenu pour la plus-value. L'avantage annuel se paie en partie à la sortie : il faut l'intégrer dès l'arbitrage d'entrée, pas le découvrir à la vente.",
      tone: "bad",
    });
    diagnostics.push({
      label: "Le loyer est plafonné, et le locataire sous conditions.",
      detail: "Le taux d'amortissement dépend de la catégorie retenue (intermédiaire, social, très social) : plus il est élevé, plus le loyer est contraint et plus les ressources du locataire sont encadrées. Le rendement locatif baisse à mesure que l'avantage fiscal monte.",
      tone: "warn",
    });
  }

  if (dispositif === "monument") {
    diagnostics.push({
      label: "L'engagement est de quinze ans, et les travaux sont contrôlés.",
      detail: "La conservation du bien est exigée quinze ans, les travaux sont soumis à l'autorisation de l'architecte des Bâtiments de France, et leur coût réel dépasse souvent l'estimation initiale. C'est un dispositif de passionné avant d'être un outil fiscal.",
      tone: "bad",
    });
  }

  return {
    kpis: [
      { label: "Avantage fiscal total", value: eur(avantageTotalRetenu), tone: "ok" as const },
      { label: "Avantage annuel", value: eur(avantageAnnuelRetenu) },
      { label: "Effort net", value: eur(effortNet) },
      { label: "Rendement fiscal", value: pct(rendementFiscal) },
      { label: "Mécanisme", value: a.nature === "reduction" ? "Réduction d'impôt" : "Déduction du revenu" },
      {
        label: "Plafond des niches",
        value: a.plafonne ? (perduParPlafond > 0 ? "Dépassé" : "Respecté") : "Non concerné",
        tone: perduParPlafond > 0 ? ("bad" as const) : ("ok" as const),
      },
    ],
    diagnostics,
    charts: [
      {
        type: "waterfall" as const,
        title: "Du montant engagé à l'effort net",
        start: { label: "Montant engagé", value: montant },
        items: [{ label: "Avantage fiscal", value: -avantageTotalRetenu }],
        endLabel: "Effort net",
      },
      ...(a.plafonne
        ? [{
            type: "progress" as const,
            title: `Avantage annuel face au plafond des niches`,
            max: PLAFOND_NICHES,
            maxLabel: "Plafond des niches",
            items: [
              ...(autresNiches > 0 ? [{ label: "Autres niches déjà engagées", value: autresNiches }] : []),
              { label: "Avantage de ce dispositif", value: a.annuel },
            ],
          }]
        : []),
    ],
    tables: [
      {
        title: `${NOMS[dispositif]} : du montant engagé à l'avantage`,
        columns: ["Poste", "Montant"],
        rows: [
          ["Montant engagé", eur(montant)],
          ["Assiette retenue après plafond propre au dispositif", eur(a.assiette)],
          [a.nature === "reduction" ? `Réduction d'impôt (${pct(tauxSaisi * 100)})` : `Économie d'impôt à ${pct(tmi * 100)}`, eur(a.total)],
          ...(perduParPlafond > 0 ? [["Perdu par le plafonnement des niches", `− ${eur(perduParPlafond * a.annees)}`]] : []),
        ],
        total: ["Avantage réellement acquis", eur(avantageTotalRetenu)],
      },
      {
        title: "Les quatre dispositifs, en un regard",
        columns: ["Dispositif", "Mécanisme", "Plafond des niches"],
        rows: [
          ["Malraux", "Réduction d'impôt de 22 % ou 30 % des travaux", "Hors plafond"],
          ["Monument historique", "Déduction des travaux du revenu global", "Hors plafond"],
          ["Denormandie", "Réduction d'impôt de 12 à 21 % du prix", "Dans le plafond"],
          ["Statut du bailleur privé", "Amortissement déduit des revenus fonciers", "Hors plafond"],
        ],
        total: ["Retenu", NOMS[dispositif], a.plafonne ? "Dans le plafond" : "Hors plafond"],
      },
    ],
    notes: [
      `${NOMS[dispositif]} : ${a.nature === "reduction" ? `réduction d'impôt de ${pct(tauxSaisi * 100)}` : `déduction au taux de ${pct(tauxSaisi * 100)}`}, étalée sur ${a.annees} ans.`,
      a.nature === "reduction"
        ? "Une réduction d'impôt vaut son montant nominal, mais elle est perdue si l'impôt de l'année ne l'absorbe pas : elle ne se reporte pas."
        : `Une déduction ne vaut que la tranche marginale${dispositif === "bailleur_prive" ? `, majorée des prélèvements sociaux de ${pct(PS_TAUX_MAINTENU * 100)} pour un revenu foncier` : ""} : son intérêt croît avec la tranche.`,
      "Taux paramétrable : il change à chaque loi de finances et selon la zone, la catégorie de logement ou la durée d'engagement retenue.",
      "Conditions non vérifiables par le calcul : zonage, éligibilité de la commune, plafonds de loyer et de ressources du locataire, autorisations d'urbanisme, quote-part de travaux.",
      "Le rendement locatif de l'opération n'est pas simulé ici : un avantage fiscal ne compense pas un bien mal acheté, et les dispositifs les plus généreux imposent les loyers les plus contraints.",
    ],
    refs: ["Art. 199 tervicies CGI (Malraux)", "Art. 156 CGI (Monument historique)", "Art. 199 novovicies CGI (Denormandie)", "Art. 200-0 A CGI (plafonnement)"],
  };
}

const def: SimulateurDef = {
  id: "defisc-immobiliere",
  title: "Défiscalisation immobilière",
  description:
    "Malraux, Monument historique, Denormandie ou statut du bailleur privé : avantage fiscal réel, distinction entre réduction d'impôt et déduction du revenu, et confrontation au plafonnement des niches.",
  category: "immobilier",
  aliases: [
    "défiscalisation immobilière",
    "Malraux",
    "Monument historique",
    "Denormandie",
    "statut du bailleur privé",
    "Jeanbrun",
    "réduire ses impôts avec l'immobilier",
    "loi de défiscalisation",
    "investissement dans l'ancien",
  ],
  related: ["deficit-foncier", "lmnp", "defisc-fcpi-fip", "impot-revenu"],
  fields: [
    {
      key: "dispositif",
      label: "Dispositif",
      type: "enum",
      default: "malraux",
      options: [
        { value: "malraux", label: "Malraux (réduction sur travaux)" },
        { value: "monument", label: "Monument historique (déduction du revenu global)" },
        { value: "denormandie", label: "Denormandie (réduction sur le prix)" },
        { value: "bailleur_prive", label: "Statut du bailleur privé (amortissement)" },
      ],
    },
    {
      key: "montant",
      label: "Montant engagé",
      type: "eur",
      default: 300_000,
      min: 0,
      help: "Montant des travaux pour Malraux et Monument historique, prix d'acquisition pour Denormandie et le statut du bailleur privé.",
    },
    {
      key: "taux",
      label: "Taux applicable",
      type: "pct",
      default: 30,
      min: 0,
      max: 100,
      help: "Malraux : 22 % ou 30 % selon la zone. Monument historique : 100 % des travaux déduits. Denormandie : 12, 18 ou 21 % selon la durée. Bailleur privé : 3,5 à 5,5 % d'amortissement annuel.",
    },
    {
      key: "annees",
      label: "Durée d'étalement (années)",
      type: "int",
      default: 4,
      min: 1,
      max: 30,
      help: "Durée sur laquelle l'avantage se répartit : 6, 9 ou 12 ans pour Denormandie, la durée d'amortissement pour le bailleur privé.",
    },
    {
      key: "plafond_annuel",
      label: "Plafond annuel d'amortissement",
      type: "eur",
      default: 8_000,
      min: 0,
      required: false,
      help: "8 000 € en intermédiaire, 10 000 € en social, 12 000 € en très social. Laisser à 0 pour ne pas plafonner.",
      showIf: (v) => v.dispositif === "bailleur_prive",
    },
    {
      key: "tmi",
      semantic: "tmi_pct",
      label: "Tranche marginale (TMI)",
      type: "pct",
      default: 41,
      min: 0,
      max: 100,
      help: "Décisive pour les dispositifs en déduction, sans effet sur ceux en réduction d'impôt.",
    },
    {
      key: "autres_niches",
      label: "Autres réductions déjà engagées",
      type: "eur",
      default: 0,
      min: 0,
      required: false,
      help: "Réductions plafonnées déjà consommées cette année : elles partagent l'enveloppe de 10 000 €.",
    },
  ],
  compute,
};

export default def;
