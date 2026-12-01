// Investissement en NUE-PROPRIÉTÉ temporaire : immobilier ou parts de SCPI.
//
// Acheter avec une décote, ne percevoir aucun revenu pendant la durée du
// démembrement, et récupérer la pleine propriété à son extinction — sans droit,
// sans impôt, sans formalité.
//
// 🛑 LA CLÉ DE RÉPARTITION EST ÉCONOMIQUE, JAMAIS UN BARÈME FORFAITAIRE. Un
// démembrement temporaire consenti à titre onéreux se valorise par ses flux :
// l'usufruit vaut la somme actualisée des revenus qu'il procure, et la
// nue-propriété le solde. Un forfait appliqué à une opération d'investissement
// est l'erreur qui fait accepter une décote insuffisante.
//
// 🛑 L'impôt sur la fortune immobilière est hors périmètre : aucun calcul ni
// affichage ne s'y rapporte. L'opération se juge sur son rendement et sur
// l'impôt sur le revenu évité.
//
// Ce que le simulateur chiffre, et que la plaquette commerciale annonce
// rarement :
//   • le rendement ANNUALISÉ réel de l'opération, seule grandeur comparable à
//     un placement classique ;
//   • ce qu'un achat en pleine propriété aurait rapporté NET d'impôt sur la
//     même durée, seule comparaison honnête ;
//   • le fait que l'absence de revenu est un AVANTAGE fiscal mais une
//     contrainte de trésorerie.
//
// 100 % déterministe.

import type { SimulateurDef, CalcValues, CalcDiagnostic } from "../types";
import { eur, pct, num } from "../types";
import { PS_TAUX_MAINTENU } from "../fiscal";

export interface NueProprieteResult {
  /** Prix payé pour la nue-propriété. */
  prixNue: number;
  /** Décote obtenue, en fraction de la pleine propriété. */
  decote: number;
  /** Valeur de la pleine propriété au terme du démembrement. */
  valeurTerme: number;
  /** Rendement annualisé de l'opération, revalorisation comprise. */
  rendementAnnualise: number;
  /** Revenus nets qu'aurait procurés un achat en pleine propriété. */
  revenusPleinePropriete: number;
  /** Patrimoine final d'un achat en pleine propriété, revenus replacés. */
  patrimoinePleinePropriete: number;
  /** Économie d'impôt sur les revenus non perçus. */
  impotEvite: number;
}

/**
 * Clé de répartition ÉCONOMIQUE d'un démembrement temporaire.
 *
 * L'usufruit temporaire vaut la valeur actualisée des loyers qu'il procure
 * pendant `annees`, au taux `tauxActualisation`. La nue-propriété vaut le
 * solde. C'est la méthode retenue entre parties non liées.
 */
export function cleEconomique(params: {
  rendementLocatif: number;
  annees: number;
  tauxActualisation: number;
}): number {
  const { rendementLocatif, annees, tauxActualisation } = params;
  if (annees <= 0) return 0;
  const t = tauxActualisation;
  const facteur = Math.abs(t) < 1e-9
    ? annees
    : (1 - Math.pow(1 + t, -annees)) / t;
  // Part d'usufruit : les flux actualisés, plafonnés à la valeur du bien.
  return Math.min(0.95, rendementLocatif * facteur);
}

export function calculerNuePropriete(params: {
  valeurPleinePropriete: number;
  decote: number;
  annees: number;
  revalorisation: number;
  rendementLocatif: number;
  tmi: number;
  /** Rendement auquel les revenus d'une pleine propriété seraient replacés. */
  rendementReplacement: number;
}): NueProprieteResult {
  const {
    valeurPleinePropriete, decote, annees, revalorisation, rendementLocatif,
    tmi, rendementReplacement,
  } = params;

  const prixNue = valeurPleinePropriete * (1 - decote);
  const valeurTerme = valeurPleinePropriete * Math.pow(1 + revalorisation, annees);
  const rendementAnnualise = prixNue > 0 && annees > 0
    ? Math.pow(valeurTerme / prixNue, 1 / annees) - 1
    : 0;

  // Pleine propriété : les loyers tombent chaque année, imposés à la tranche
  // marginale et aux prélèvements sociaux fonciers, puis replacés.
  const loyerAnnuel = valeurPleinePropriete * rendementLocatif;
  const tauxImpot = tmi + PS_TAUX_MAINTENU;
  const loyerNet = loyerAnnuel * (1 - tauxImpot);

  const facteurCapitalisation = Math.abs(rendementReplacement) < 1e-9
    ? annees
    : (Math.pow(1 + rendementReplacement, annees) - 1) / rendementReplacement;
  const revenusReplaces = loyerNet * facteurCapitalisation;

  return {
    prixNue,
    decote,
    valeurTerme,
    rendementAnnualise,
    revenusPleinePropriete: loyerNet * annees,
    // Le bien vaut la même chose au terme dans les deux cas : seul le prix
    // d'entrée et les flux intermédiaires diffèrent.
    patrimoinePleinePropriete: valeurTerme + revenusReplaces,
    impotEvite: loyerAnnuel * tauxImpot * annees,
  };
}

function compute(v: CalcValues) {
  const valeurPP = num(v, "valeur_pleine_propriete");
  const decoteSaisie = num(v, "decote") / 100;
  const annees = num(v, "duree");
  const revalorisation = num(v, "revalorisation") / 100;
  const rendementLocatif = num(v, "rendement_locatif") / 100;
  const tmi = num(v, "tmi") / 100;
  const rendementReplacement = num(v, "rendement_replacement") / 100;

  const r = calculerNuePropriete({
    valeurPleinePropriete: valeurPP, decote: decoteSaisie, annees, revalorisation,
    rendementLocatif, tmi, rendementReplacement,
  });

  // Décote qu'une valorisation économique justifierait, pour situer celle qui
  // est proposée. Actualisation au rendement de replacement : c'est le coût
  // d'opportunité de l'investisseur.
  const decoteEconomique = cleEconomique({
    rendementLocatif, annees, tauxActualisation: rendementReplacement,
  });
  const ecartDecote = (decoteSaisie - decoteEconomique) * 100;

  // Comparaison à mise de départ ÉGALE : le nu-propriétaire ne dépense que le
  // prix décoté, le solde reste disponible et se place.
  const soldeDisponible = valeurPP - r.prixNue;
  const soldePlace = soldeDisponible * Math.pow(1 + rendementReplacement, annees);
  const patrimoineNue = r.valeurTerme + soldePlace;
  const ecartPatrimoine = patrimoineNue - r.patrimoinePleinePropriete;

  const diagnostics: CalcDiagnostic[] = [
    {
      label: `${pct(r.rendementAnnualise * 100)} de rendement annualisé, sans percevoir un euro.`,
      detail: `${eur(r.prixNue)} investis deviennent ${eur(r.valeurTerme)} de pleine propriété au bout de ${annees} ans. La performance ne vient que de la décote de ${pct(decoteSaisie * 100)} et de la revalorisation du bien : aucun revenu, donc aucune fiscalité pendant toute la durée.`,
      tone: "ok",
    },
    {
      label: `${eur(r.impotEvite)} d'impôt évités sur les revenus non perçus.`,
      detail: `Un achat en pleine propriété aurait produit ${eur(valeurPP * rendementLocatif)} de loyers par an, taxés à ${pct((tmi + PS_TAUX_MAINTENU) * 100)}. Le nu-propriétaire ne perçoit rien, donc ne déclare rien : c'est le premier intérêt du montage pour une tranche marginale élevée.`,
      tone: "ok",
    },
  ];

  if (Math.abs(ecartDecote) > 3) {
    diagnostics.push({
      label: ecartDecote > 0
        ? `La décote proposée dépasse de ${pct(Math.abs(ecartDecote))} sa valeur économique.`
        : `La décote proposée est inférieure de ${pct(Math.abs(ecartDecote))} à sa valeur économique.`,
      detail: `Une valorisation économique, actualisant ${annees} ans de loyers à ${pct(rendementReplacement * 100)}, justifierait une décote d'environ ${pct(decoteEconomique * 100)} contre ${pct(decoteSaisie * 100)} annoncés. ${ecartDecote > 0 ? "L'opération est donc plus favorable que la théorie ne l'exige." : "C'est le point à négocier : une décote insuffisante ampute directement le rendement."}`,
      tone: ecartDecote > 0 ? "ok" : "bad",
    });
  }

  diagnostics.push({
    label: ecartPatrimoine >= 0
      ? `À mise égale, la nue-propriété laisse ${eur(ecartPatrimoine)} de plus.`
      : `À mise égale, la pleine propriété laisse ${eur(-ecartPatrimoine)} de plus.`,
    detail: `Comparaison honnête : le nu-propriétaire ne dépense que ${eur(r.prixNue)} et place les ${eur(soldeDisponible)} restants à ${pct(rendementReplacement * 100)}. Au terme, il détient ${eur(patrimoineNue)} contre ${eur(r.patrimoinePleinePropriete)} pour un acheteur en pleine propriété qui aurait replacé ses loyers nets.`,
    tone: ecartPatrimoine >= 0 ? "ok" : "warn",
  });

  diagnostics.push({
    label: "Aucun revenu pendant toute la durée.",
    detail: `${annees} ans sans percevoir un euro : le montage ne convient qu'à un investisseur qui n'a pas besoin de revenus complémentaires avant l'extinction. En contrepartie, il ne supporte ni charge, ni travaux, ni risque locatif, qui incombent à l'usufruitier.`,
    tone: "warn",
  });

  diagnostics.push({
    label: "La pleine propriété se reconstitue au terme.",
    detail: "À l'extinction de l'usufruit temporaire, le nu-propriétaire devient plein propriétaire. En cas de revente ultérieure, la plus-value se calcule sur le prix payé pour la seule nue-propriété.",
    tone: "ok",
  });

  return {
    kpis: [
      { label: "Rendement annualisé", value: pct(r.rendementAnnualise * 100), tone: "ok" as const },
      { label: "Prix de la nue-propriété", value: eur(r.prixNue) },
      { label: "Valeur au terme", value: eur(r.valeurTerme) },
      { label: "Impôt évité", value: eur(r.impotEvite), tone: "ok" as const },
      { label: "Décote obtenue", value: pct(decoteSaisie * 100) },
    ],
    diagnostics,
    charts: [
      {
        type: "bar" as const,
        title: "Patrimoine au terme, à mise de départ égale",
        items: [
          { label: "Nue-propriété", value: patrimoineNue },
          { label: "Pleine propriété", value: r.patrimoinePleinePropriete },
        ],
      },
      {
        type: "waterfall" as const,
        title: "De la décote à la pleine propriété",
        start: { label: "Prix payé", value: r.prixNue },
        items: [
          { label: "Reconstitution de l'usufruit", value: valeurPP - r.prixNue },
          ...(r.valeurTerme > valeurPP
            ? [{ label: "Revalorisation du bien", value: r.valeurTerme - valeurPP }]
            : []),
        ],
        endLabel: "Valeur au terme",
      },
    ],
    tables: [
      {
        title: "Nue-propriété ou pleine propriété",
        columns: ["Poste", "Nue-propriété", "Pleine propriété"],
        rows: [
          ["Mise de départ", eur(r.prixNue), eur(valeurPP)],
          ["Solde disponible, placé", eur(soldeDisponible), eur(0)],
          ["Revenus perçus sur la période", eur(0), eur(r.revenusPleinePropriete)],
          ["Impôt sur les revenus", eur(0), eur(r.impotEvite)],
          ["Valeur du bien au terme", eur(r.valeurTerme), eur(r.valeurTerme)],
        ],
        total: ["Patrimoine au terme", eur(patrimoineNue), eur(r.patrimoinePleinePropriete)],
      },
    ],
    notes: [
      `Nue-propriété acquise avec une décote de ${pct(decoteSaisie * 100)} sur une valeur de ${eur(valeurPP)}, pour un démembrement de ${annees} ans.`,
      `Bien revalorisé de ${pct(revalorisation * 100)} par an : à ${pct(0)} de revalorisation, toute la performance vient de la seule décote.`,
      "Clé de répartition économique : l'usufruit vaut les loyers actualisés qu'il procure, la nue-propriété le solde.",
      `Comparaison à mise de départ égale : le solde non dépensé par le nu-propriétaire est replacé à ${pct(rendementReplacement * 100)}, comme le sont les loyers nets d'un plein propriétaire.`,
      "Le nu-propriétaire ne supporte ni charges courantes, ni risque locatif, ni travaux d'entretien.",
      "Plus-value ultérieure calculée sur le prix payé pour la nue-propriété : la décote se retrouve dans l'assiette taxable en cas de revente après reconstitution.",
    ],
    refs: ["Art. 617 code civil"],
  };
}

const def: SimulateurDef = {
  id: "nue-propriete",
  title: "Investir en nue-propriété",
  description:
    "Achat en nue-propriété temporaire, immobilier ou SCPI : rendement annualisé de la décote, impôt évité, et comparaison avec un achat en pleine propriété à mise de départ égale.",
  category: "immobilier",
  // Les alias portent tous l'idée d'ACHETER : « donner la nue-propriété » est
  // une transmission, sujet hors périmètre (simulateurs/horsCatalogue).
  aliases: [
    "acheter en nue-propriété",
    "investir en nue-propriété",
    "achat en nue-propriété",
    "SCPI nue-propriété",
    "SCPI démembrée",
    "décote nue-propriété",
    "usufruit temporaire cédé",
    "investir sans fiscalité",
  ],
  related: ["scpi", "deficit-foncier"],
  fields: [
    {
      key: "valeur_pleine_propriete",
      semantic: "valeur_bien_pp",
      label: "Valeur en pleine propriété",
      type: "eur",
      default: 300_000,
      min: 0,
    },
    {
      key: "decote",
      label: "Décote sur la nue-propriété",
      type: "pct",
      default: 35,
      min: 0,
      max: 90,
      help: "Environ 20 % sur 10 ans, 35 % sur 15 ans, 40 % sur 20 ans. C'est le premier point de négociation.",
    },
    {
      key: "duree",
      label: "Durée du démembrement (années)",
      type: "int",
      default: 15,
      min: 1,
      max: 30,
    },
    {
      key: "rendement_locatif",
      label: "Rendement locatif du bien",
      type: "pct",
      default: 4.5,
      min: 0,
      help: "Sert à valoriser l'usufruit cédé et à chiffrer ce qu'un achat en pleine propriété rapporterait.",
    },
    {
      key: "revalorisation",
      label: "Revalorisation annuelle du bien",
      type: "pct",
      default: 1,
      required: false,
      help: "À 0, toute la performance vient de la seule décote.",
    },
    {
      key: "tmi",
      semantic: "tmi_pct",
      label: "Tranche marginale (TMI)",
      type: "pct",
      default: 41,
      min: 0,
      max: 100,
      help: "Plus elle est haute, plus l'absence de revenus imposables a de valeur.",
    },
    {
      key: "rendement_replacement",
      semantic: "rendement_annuel_pct",
      label: "Rendement de replacement",
      type: "pct",
      default: 4,
      help: "Sert à comparer à mise de départ égale : le solde non dépensé et les loyers nets sont replacés à ce taux.",
    },
  ],
  compute,
};

export default def;
