// Rachat de trimestres de retraite (art. L351-14-1 CSS) : années d'études
// supérieures ou années incomplètes.
//
// Une opération qui se décide sur un POINT MORT, pas sur un discours. Le
// simulateur donne les trois chiffres qui manquent au devis de la caisse :
//   • le coût NET, après déduction du revenu imposable — l'État finance une
//     part du rachat à hauteur de la tranche marginale ;
//   • le gain ANNUEL de pension, lui-même net d'impôt et de prélèvements ;
//   • l'ÂGE auquel le rachat est remboursé, seul critère de décision.
//
// 🛑 L'OPTION CHOISIE CHANGE TOUT. « Taux seul » ne corrige que la décote :
// elle ne fait pas monter le coefficient de proratisation, et ne rapporte donc
// rien à celui qui a déjà sa durée d'assurance. « Taux et durée », plus chère,
// agit sur les deux. Vendre l'une pour l'autre est l'erreur la plus coûteuse du
// dossier retraite.
//
// 🛑 Le rachat se déduit du revenu PROFESSIONNEL, pas du revenu global : un
// retraité sans activité n'a plus rien à déduire, et rachète au prix fort. Le
// bon moment est celui où la tranche marginale est la plus haute.
//
// 100 % déterministe.

import type { SimulateurDef, CalcValues, CalcDiagnostic } from "../types";
import { eur, pct, num, str } from "../types";
import { PS_RENTE_RETRAITE } from "../fiscal";

/** Durée d'assurance requise pour le taux plein, générations 1965 et suivantes. */
export const TRIMESTRES_TAUX_PLEIN = 172;
/** Taux de liquidation maximal du régime général. */
export const TAUX_PLEIN = 0.5;
/** Minoration du taux par trimestre manquant, en POINTS de taux. */
export const DECOTE_PAR_TRIMESTRE = 0.00625;
/** Nombre de trimestres au-delà duquel la décote cesse de croître. */
export const DECOTE_MAX_TRIMESTRES = 20;

export type OptionRachat = "taux" | "taux_duree";

export interface PensionResult {
  /** Trimestres manquants retenus pour la décote. */
  manquants: number;
  /** Taux de liquidation appliqué (50 % moins la décote). */
  taux: number;
  /** Coefficient de proratisation : durée validée sur durée requise. */
  proratisation: number;
  pensionAnnuelle: number;
}

/**
 * Pension annuelle du régime général.
 *
 * `pension = SAM × taux × proratisation`, où le taux part de 50 % et perd
 * 0,625 point par trimestre manquant (dans la limite de vingt), et où la
 * proratisation rapporte la durée validée aux 172 trimestres requis.
 *
 * Les deux mécanismes sont DISTINCTS, et c'est ce qui donne son sens au choix
 * de l'option : le premier se corrige par « taux seul », le second exige
 * « taux et durée ».
 */
export function pensionRegimeGeneral(sam: number, trimestresValides: number): PensionResult {
  const valides = Math.max(0, trimestresValides);
  const manquants = Math.min(
    Math.max(0, TRIMESTRES_TAUX_PLEIN - valides),
    DECOTE_MAX_TRIMESTRES,
  );
  const taux = TAUX_PLEIN - manquants * DECOTE_PAR_TRIMESTRE;
  const proratisation = Math.min(1, valides / TRIMESTRES_TAUX_PLEIN);
  return { manquants, taux, proratisation, pensionAnnuelle: sam * taux * proratisation };
}

/**
 * Pension après rachat.
 *
 * En option « taux seul », les trimestres rachetés comptent pour le TAUX mais
 * pas pour la durée d'assurance : la proratisation reste celle d'avant. C'est
 * exactement ce qui rend cette option inutile à qui a déjà sa durée.
 */
export function pensionApresRachat(
  sam: number,
  trimestresValides: number,
  trimestresRachetes: number,
  option: OptionRachat,
): PensionResult {
  const rachetes = Math.max(0, trimestresRachetes);
  const avant = pensionRegimeGeneral(sam, trimestresValides);
  const apres = pensionRegimeGeneral(sam, trimestresValides + rachetes);
  if (option === "taux_duree") return apres;
  // Taux corrigé, proratisation figée à son niveau d'avant rachat.
  return {
    manquants: apres.manquants,
    taux: apres.taux,
    proratisation: avant.proratisation,
    pensionAnnuelle: sam * apres.taux * avant.proratisation,
  };
}

function compute(v: CalcValues) {
  const sam = num(v, "sam");
  const trimestresValides = num(v, "trimestres_valides");
  const trimestresRachetes = num(v, "trimestres_rachetes");
  const option = (str(v, "option") || "taux_duree") as OptionRachat;
  const coutUnitaire = num(v, "cout_unitaire");
  const tmiActive = num(v, "tmi") / 100;
  const tmiRetraite = num(v, "tmi_retraite") / 100;
  const ageRachat = num(v, "age_rachat");
  const ageDepart = num(v, "age_depart");

  const avant = pensionRegimeGeneral(sam, trimestresValides);
  const apres = pensionApresRachat(sam, trimestresValides, trimestresRachetes, option);
  const gainAnnuelBrut = apres.pensionAnnuelle - avant.pensionAnnuelle;

  // La pension est imposable : abattement de 10 %, puis barème, plus les
  // prélèvements sociaux des revenus de remplacement.
  const gainAnnuelNet = gainAnnuelBrut * (1 - 0.9 * tmiRetraite - PS_RENTE_RETRAITE);

  const coutBrut = coutUnitaire * trimestresRachetes;
  // Le rachat se déduit du revenu : l'État en finance la tranche marginale.
  const economieImpot = coutBrut * tmiActive;
  const coutNet = coutBrut - economieImpot;

  const pointMort = gainAnnuelNet > 0 ? coutNet / gainAnnuelNet : Infinity;
  const agePointMort = ageDepart + pointMort;
  const anneesAvantDepart = Math.max(0, ageDepart - ageRachat);

  // Ce que l'option « taux seul » rapporterait sur le même dossier : la
  // comparaison qui manque au devis de la caisse.
  const autreOption: OptionRachat = option === "taux_duree" ? "taux" : "taux_duree";
  const apresAutre = pensionApresRachat(sam, trimestresValides, trimestresRachetes, autreOption);
  const gainAutre = apresAutre.pensionAnnuelle - avant.pensionAnnuelle;

  const diagnostics: CalcDiagnostic[] = [];

  if (gainAnnuelBrut <= 0) {
    diagnostics.push({
      label: "Le rachat n'apporte rien sur ce dossier.",
      detail: option === "taux"
        ? `L'option « taux seul » ne corrige que la décote. Avec ${trimestresValides} trimestres validés, il n'y a pas de décote à effacer, ou elle est déjà nulle : le rachat serait perdu. L'option « taux et durée » rapporterait ${eur(gainAutre)} par an.`
        : `La durée d'assurance est déjà atteinte, ou le salaire annuel moyen est nul. Vérifier le relevé de carrière avant d'engager la dépense.`,
      tone: "bad",
    });
  } else {
    diagnostics.push({
      label: `${eur(gainAnnuelNet)} nets de pension en plus, chaque année.`,
      detail: `${eur(gainAnnuelBrut)} bruts, ramenés à ${eur(gainAnnuelNet)} après l'impôt sur le revenu à ${pct(tmiRetraite * 100)} (abattement de 10 % déduit) et ${pct(PS_RENTE_RETRAITE * 100)} de prélèvements sociaux. C'est ce montant-là, jamais le brut, qu'il faut confronter au coût.`,
      tone: "ok",
    });
    diagnostics.push({
      label: `Le rachat est remboursé à ${Math.round(agePointMort)} ans.`,
      detail: `${eur(coutNet)} de coût net pour ${eur(gainAnnuelNet)} par an : il faut ${Math.round(pointMort * 10) / 10} ans de retraite pour rentrer dans ses frais. Au-delà, chaque année est un gain net, et il est viager.`,
      tone: agePointMort <= 80 ? "ok" : "warn",
    });
  }

  if (economieImpot > 0) {
    diagnostics.push({
      label: `L'État finance ${pct(tmiActive * 100)} du rachat.`,
      detail: `${eur(coutBrut)} versés ne coûtent réellement que ${eur(coutNet)}, la déduction du revenu professionnel prenant ${eur(economieImpot)} à sa charge. Racheter l'année d'une prime exceptionnelle, ou avant une baisse de revenus, augmente mécaniquement cette part.`,
      tone: "ok",
    });
  } else {
    diagnostics.push({
      label: "Aucune économie d'impôt sur ce rachat.",
      detail: "Le rachat se déduit du revenu PROFESSIONNEL, pas du revenu global : sans activité imposable, la déduction est perdue et le rachat se paie au prix fort. C'est l'argument pour racheter avant la liquidation, pas après.",
      tone: "bad",
    });
  }

  if (option === "taux" && gainAutre > gainAnnuelBrut) {
    diagnostics.push({
      label: `L'option « taux et durée » rapporterait ${eur(gainAutre - gainAnnuelBrut)} de plus par an.`,
      detail: "Elle est plus chère à l'achat, mais agit à la fois sur le taux et sur le coefficient de proratisation. Sur un dossier où la durée d'assurance manque, l'écart de prix se rattrape vite : demander les deux devis à la caisse est le réflexe.",
      tone: "warn",
    });
  } else if (option === "taux_duree" && gainAutre > 0 && gainAutre < gainAnnuelBrut) {
    diagnostics.push({
      label: "L'option retenue est la plus complète.",
      detail: `« Taux seul » ne rapporterait que ${eur(gainAutre)} par an contre ${eur(gainAnnuelBrut)} ici, faute d'agir sur la durée d'assurance. L'écart de prix entre les deux options se compare à cet écart de rendement, pas au prix affiché.`,
      tone: "ok",
    });
  }

  if (avant.manquants > 0) {
    diagnostics.push({
      label: `${avant.manquants} trimestres manquants amputent le taux de ${pct(avant.manquants * DECOTE_PAR_TRIMESTRE * 100)}.`,
      detail: `Le taux de liquidation tombe à ${pct(avant.taux * 100)} au lieu de ${pct(TAUX_PLEIN * 100)}. La décote cesse de croître au-delà de ${DECOTE_MAX_TRIMESTRES} trimestres manquants : racheter davantage n'agit alors plus que sur la durée d'assurance.`,
      tone: "warn",
    });
  }

  if (anneesAvantDepart > 5) {
    diagnostics.push({
      label: `Le départ est dans ${anneesAvantDepart} ans : le prix va monter.`,
      detail: "Le barème du rachat croît avec l'âge et avec les revenus. Racheter tôt coûte moins cher par trimestre, mais immobilise la somme plus longtemps ; racheter tard coûte plus cher, avec une déduction souvent plus forte. Les deux effets se compensent en partie : c'est un arbitrage de trésorerie.",
      tone: "ok",
    });
  }

  diagnostics.push({
    label: "Un départ au taux plein automatique annule l'intérêt du rachat.",
    detail: "À 67 ans, la décote disparaît sans rachat. Un rachat « taux seul » destiné à partir plus tôt ne vaut donc que s'il est effectivement suivi d'un départ anticipé : sinon la dépense est perdue. C'est la première question à poser au client.",
    tone: "bad",
  });

  return {
    kpis: [
      { label: "Gain net de pension", value: `${eur(gainAnnuelNet)}/an`, tone: "ok" as const },
      { label: "Coût net du rachat", value: eur(coutNet) },
      {
        label: "Remboursé à",
        value: Number.isFinite(agePointMort) ? `${Math.round(agePointMort)} ans` : "n.c.",
        tone: Number.isFinite(agePointMort) && agePointMort <= 80 ? ("ok" as const) : ("warn" as const),
      },
      { label: "Coût brut", value: eur(coutBrut) },
      { label: "Économie d'impôt", value: eur(economieImpot), tone: "ok" as const },
      { label: "Taux de liquidation", value: `${pct(avant.taux * 100)} → ${pct(apres.taux * 100)}` },
    ],
    diagnostics,
    charts: [
      {
        type: "bar" as const,
        title: "Pension annuelle brute, avant et après rachat",
        items: [
          { label: "Sans rachat", value: avant.pensionAnnuelle },
          { label: "Avec rachat", value: apres.pensionAnnuelle },
        ],
      },
      {
        type: "waterfall" as const,
        title: "Du prix affiché au coût réel",
        start: { label: "Coût brut", value: coutBrut },
        items: [{ label: `Déduction du revenu (${pct(tmiActive * 100)})`, value: -economieImpot }],
        endLabel: "Coût net",
      },
    ],
    tables: [
      {
        title: "Effet du rachat sur la pension",
        columns: ["Poste", "Sans rachat", "Avec rachat"],
        rows: [
          ["Trimestres retenus", String(trimestresValides), String(trimestresValides + (option === "taux_duree" ? trimestresRachetes : 0))],
          ["Trimestres manquants", String(avant.manquants), String(apres.manquants)],
          ["Taux de liquidation", pct(avant.taux * 100), pct(apres.taux * 100)],
          ["Coefficient de proratisation", pct(avant.proratisation * 100), pct(apres.proratisation * 100)],
          ["Pension annuelle brute", eur(avant.pensionAnnuelle), eur(apres.pensionAnnuelle)],
        ],
        total: ["Gain annuel brut", "", eur(gainAnnuelBrut)],
      },
      {
        title: "Les deux options comparées",
        columns: ["Option", "Effet", "Gain annuel brut"],
        rows: [
          [
            "Taux seul",
            "Corrige la décote, pas la durée d'assurance",
            eur(option === "taux" ? gainAnnuelBrut : gainAutre),
          ],
          [
            "Taux et durée",
            "Corrige la décote ET le coefficient de proratisation",
            eur(option === "taux_duree" ? gainAnnuelBrut : gainAutre),
          ],
        ],
        total: [option === "taux" ? "Taux seul retenu" : "Taux et durée retenu", "", eur(gainAnnuelBrut)],
      },
    ],
    notes: [
      `Régime général : pension = salaire annuel moyen × taux × coefficient de proratisation, avec ${TRIMESTRES_TAUX_PLEIN} trimestres requis pour le taux plein.`,
      `Décote de ${pct(DECOTE_PAR_TRIMESTRE * 100)} de taux par trimestre manquant, dans la limite de ${DECOTE_MAX_TRIMESTRES} trimestres.`,
      `Coût unitaire de ${eur(coutUnitaire)} : à reprendre du devis de la caisse, le barème dépendant de l'âge, des revenus et de l'option. En 2026, il s'étage d'environ 1 055 € à plus de 6 500 € par trimestre.`,
      "Rachat déductible du revenu PROFESSIONNEL de l'année du versement, non du revenu global.",
      "Estimation du seul régime de base. Les régimes complémentaires (Agirc-Arrco) ont leurs propres règles : le rachat de points y est distinct et n'est pas simulé ici.",
      "Pension supposée constante et non revalorisée ; le point mort réel est donc légèrement plus court que celui affiché.",
    ],
    refs: ["Art. L351-14-1 CSS", "Art. L351-1 CSS"],
  };
}

const def: SimulateurDef = {
  id: "rachat-trimestres",
  title: "Rachat de trimestres de retraite",
  description:
    "Rentabilité d'un rachat de trimestres : coût net après déduction, gain annuel de pension net d'impôt, âge de remboursement et comparaison des options « taux seul » et « taux et durée ».",
  category: "retraite",
  aliases: [
    "rachat de trimestres",
    "racheter des trimestres",
    "trimestres manquants",
    "années d'études",
    "décote retraite",
    "taux plein",
    "versement pour la retraite",
    "partir plus tôt",
  ],
  related: ["retraite-deficit", "per-economie-impot", "rente-viagere"],
  fields: [
    {
      key: "sam",
      label: "Salaire annuel moyen",
      type: "eur",
      default: 42_000,
      min: 0,
      help: "Moyenne des 25 meilleures années, plafonnée au plafond de la sécurité sociale.",
    },
    {
      key: "trimestres_valides",
      label: "Trimestres validés",
      type: "int",
      default: 156,
      min: 0,
      max: 200,
      help: "À lire sur le relevé de carrière. Le taux plein en demande 172.",
    },
    {
      key: "trimestres_rachetes",
      label: "Trimestres à racheter",
      type: "int",
      default: 8,
      min: 0,
      max: 12,
      help: "Douze au maximum, au titre des études supérieures ou des années incomplètes.",
    },
    {
      key: "option",
      label: "Option de rachat",
      type: "enum",
      default: "taux_duree",
      options: [
        { value: "taux_duree", label: "Taux et durée d'assurance" },
        { value: "taux", label: "Taux seul" },
      ],
      help: "« Taux seul » ne corrige que la décote et ne rapporte rien à qui a déjà sa durée d'assurance.",
    },
    {
      key: "cout_unitaire",
      label: "Coût par trimestre",
      type: "eur",
      default: 4_000,
      min: 0,
      help: "À reprendre du devis de la caisse : le barème dépend de l'âge, des revenus et de l'option.",
    },
    {
      key: "tmi",
      semantic: "tmi_pct",
      label: "Tranche marginale à la date du rachat",
      type: "pct",
      default: 30,
      min: 0,
      max: 100,
      help: "Commande l'économie d'impôt : le rachat se déduit du revenu professionnel.",
    },
    {
      key: "tmi_retraite",
      label: "Tranche marginale à la retraite",
      type: "pct",
      default: 11,
      min: 0,
      max: 100,
      required: false,
      help: "Souvent inférieure : c'est ce qui fait l'intérêt de déduire aujourd'hui pour être imposé plus bas demain.",
    },
    { key: "age_rachat", label: "Âge au rachat", type: "int", default: 58, min: 20, max: 75 },
    { key: "age_depart", label: "Âge de départ visé", type: "int", default: 64, min: 55, max: 75 },
  ],
  compute,
};

export default def;
