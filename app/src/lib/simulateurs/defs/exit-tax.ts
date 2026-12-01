// Exit tax (art. 167 bis CGI) : l'imposition des plus-values LATENTES au
// transfert du domicile fiscal hors de France.
//
// 🛑 CE N'EST PAS UN IMPÔT SUR UNE VENTE. Rien n'est cédé, rien n'est encaissé :
// l'administration taxe un gain qui n'existe que sur le papier, au jour du
// départ. C'est ce qui la rend si mal comprise, et si mal anticipée.
//
// Trois choses décident du coût réel, et aucune ne figure sur la plaquette du
// pays d'accueil :
//   • le SEUIL d'assujettissement, qui se franchit plus vite qu'on ne croit —
//     800 000 € de titres, ou 50 % des bénéfices d'une seule société ;
//   • le SURSIS de paiement, automatique vers l'Union et les États coopératifs,
//     mais subordonné à des garanties ailleurs : c'est là que le départ devient
//     coûteux en trésorerie ;
//   • le DÉGRÈVEMENT, qui efface l'impôt si les titres sont conservés assez
//     longtemps — deux ans, ou cinq au-delà de 2 570 000 € de patrimoine.
//
// L'enjeu du conseil n'est donc presque jamais « combien », mais « quand
// partir » et « où ».
//
// 100 % déterministe.

import type { SimulateurDef, CalcValues, CalcDiagnostic } from "../types";
import { eur, pct, num, str, bool } from "../types";
import { PFU_IR, PS_TAUX_MOBILIER, computeCehr, type SituationFamiliale } from "../fiscal";

/** Seuil de valeur des titres déclenchant l'exit tax. */
export const EXIT_SEUIL_VALEUR = 800_000;
/** Participation dans une même société déclenchant l'exit tax, quelle que soit la valeur. */
export const EXIT_SEUIL_PARTICIPATION = 0.5;
/** Résidence fiscale en France exigée, sur les dix années précédant le départ. */
export const EXIT_ANNEES_RESIDENCE = 6;
/** Patrimoine au-delà duquel le dégrèvement passe de deux à cinq ans. */
export const EXIT_SEUIL_DEGREVEMENT = 2_570_000;
export const EXIT_DELAI_COURT = 2;
export const EXIT_DELAI_LONG = 5;

/** Destination du départ : elle commande le régime du sursis de paiement. */
export type Destination = "ue_eee" | "cooperatif" | "autre";

export interface ExitTaxResult {
  assujetti: boolean;
  plusValueLatente: number;
  ir: number;
  ps: number;
  cehr: number;
  total: number;
  /** Le sursis de paiement est-il acquis de plein droit ? */
  sursisAutomatique: boolean;
  /** Années de conservation au terme desquelles l'impôt est dégrevé. */
  delaiDegrevement: number;
}

/**
 * Exit tax due au titre d'un transfert de domicile.
 *
 * Le seuil se franchit par la VALEUR des titres ou par le niveau de
 * PARTICIPATION : un dirigeant détenant la moitié d'une société modeste y est
 * assujetti quand un épargnant très diversifié à 700 000 € ne l'est pas.
 */
export function calculerExitTax(params: {
  valeurTitres: number;
  prixAcquisition: number;
  participationMax: number;
  anneesResidence: number;
  destination: Destination;
  situation: SituationFamiliale;
  autresRevenus: number;
}): ExitTaxResult {
  const {
    valeurTitres, prixAcquisition, participationMax, anneesResidence,
    destination, situation, autresRevenus,
  } = params;

  const seuilFranchi =
    valeurTitres > EXIT_SEUIL_VALEUR || participationMax >= EXIT_SEUIL_PARTICIPATION;
  const assujetti = seuilFranchi && anneesResidence >= EXIT_ANNEES_RESIDENCE;

  const plusValueLatente = Math.max(0, valeurTitres - prixAcquisition);
  if (!assujetti) {
    return {
      assujetti: false,
      plusValueLatente,
      ir: 0, ps: 0, cehr: 0, total: 0,
      sursisAutomatique: destination !== "autre",
      delaiDegrevement: valeurTitres >= EXIT_SEUIL_DEGREVEMENT ? EXIT_DELAI_LONG : EXIT_DELAI_COURT,
    };
  }

  const ir = plusValueLatente * PFU_IR;
  const ps = plusValueLatente * PS_TAUX_MOBILIER;
  // La plus-value latente entre au revenu fiscal de référence : elle déclenche
  // presque toujours la contribution sur les hauts revenus.
  const cehr = computeCehr(autresRevenus + plusValueLatente, situation).contribution;

  return {
    assujetti: true,
    plusValueLatente,
    ir, ps, cehr,
    total: ir + ps + cehr,
    sursisAutomatique: destination !== "autre",
    delaiDegrevement: valeurTitres >= EXIT_SEUIL_DEGREVEMENT ? EXIT_DELAI_LONG : EXIT_DELAI_COURT,
  };
}

function compute(v: CalcValues) {
  const valeurTitres = num(v, "valeur_titres");
  const prixAcquisition = num(v, "prix_acquisition");
  const participationMax = num(v, "participation_max") / 100;
  const anneesResidence = num(v, "annees_residence");
  const destination = (str(v, "destination") || "ue_eee") as Destination;
  const situation = (str(v, "situation") || "seul") as SituationFamiliale;
  const autresRevenus = num(v, "autres_revenus");
  const conserve = bool(v, "conservation");

  const r = calculerExitTax({
    valeurTitres, prixAcquisition, participationMax, anneesResidence,
    destination, situation, autresRevenus,
  });

  const tauxGlobal = r.plusValueLatente > 0 ? (r.total / r.plusValueLatente) * 100 : 0;
  // Ce qui reste RÉELLEMENT dû si les titres sont conservés jusqu'au terme du
  // dégrèvement : c'est le scénario que vise tout départ bien préparé.
  const dueApresConservation = conserve ? 0 : r.total;

  const diagnostics: CalcDiagnostic[] = [];

  if (!r.assujetti) {
    const raison = anneesResidence < EXIT_ANNEES_RESIDENCE
      ? `la résidence fiscale en France n'a duré que ${anneesResidence} des dix dernières années, contre ${EXIT_ANNEES_RESIDENCE} exigées`
      : `les titres détenus (${eur(valeurTitres)}) restent sous le seuil de ${eur(EXIT_SEUIL_VALEUR)} et aucune participation n'atteint ${pct(EXIT_SEUIL_PARTICIPATION * 100)}`;
    diagnostics.push({
      label: "Le départ n'est pas soumis à l'exit tax.",
      detail: `Ici, ${raison}. Les deux conditions sont cumulatives : durée de résidence ET franchissement d'un seuil. Attention toutefois, le seuil s'apprécie au jour du départ, et une valorisation qui monte d'ici là peut y faire entrer le dossier.`,
      tone: "ok",
    });
  } else {
    diagnostics.push({
      label: `${eur(r.total)} d'exit tax sur une plus-value jamais encaissée.`,
      detail: `${eur(r.plusValueLatente)} de gain LATENT sont taxés à ${pct(tauxGlobal)} : ${eur(r.ir)} d'impôt sur le revenu, ${eur(r.ps)} de prélèvements sociaux${r.cehr > 0 ? ` et ${eur(r.cehr)} de contribution sur les hauts revenus` : ""}. Rien n'a été vendu : c'est le départ lui-même qui déclenche l'imposition.`,
      tone: "bad",
    });

    diagnostics.push({
      label: r.sursisAutomatique
        ? "Le sursis de paiement est acquis de plein droit."
        : "Le sursis suppose des garanties, et elles coûtent cher.",
      detail: r.sursisAutomatique
        ? `Vers l'Union européenne, l'Espace économique européen ou un État suffisamment coopératif, le paiement est suspendu automatiquement, sans garantie ni caution. L'impôt reste déclaré mais n'est pas décaissé : la trésorerie n'est pas touchée.`
        : `Vers cette destination, le sursis n'est accordé que sur demande et contre constitution de garanties (caution bancaire, nantissement de titres). Leur coût annuel, souvent négligé, s'ajoute au dossier ; sans sursis, les ${eur(r.total)} sont exigibles au départ.`,
      tone: r.sursisAutomatique ? "ok" : "bad",
    });

    diagnostics.push({
      label: `L'impôt s'efface après ${r.delaiDegrevement} ans de conservation.`,
      detail: `Le dégrèvement est acquis au bout de ${EXIT_DELAI_COURT} ans lorsque les titres valent moins de ${eur(EXIT_SEUIL_DEGREVEMENT)}, et de ${EXIT_DELAI_LONG} ans au-delà. Ce patrimoine étant valorisé ${eur(valeurTitres)}, le délai applicable est de ${r.delaiDegrevement} ans. Vendre un seul jour avant rend l'impôt définitivement dû : c'est le calendrier qui décide, pas le montant.`,
      tone: "warn",
    });

    if (conserve) {
      diagnostics.push({
        label: `En conservant les titres ${r.delaiDegrevement} ans, l'exit tax tombe à zéro.`,
        detail: `Les ${eur(r.total)} sont dégrevés. L'opération ne coûte alors que la déclaration, le suivi annuel obligatoire${r.sursisAutomatique ? "" : " et les garanties"}. C'est le scénario de référence d'un départ préparé : l'exit tax n'est un coût que pour celui qui vend trop tôt.`,
        tone: "ok",
      });
    } else {
      diagnostics.push({
        label: `Une cession avant ${r.delaiDegrevement} ans rend les ${eur(r.total)} définitivement dus.`,
        detail: `L'impôt en sursis devient exigible, sans que la cession n'efface quoi que ce soit. Un dirigeant qui part pour vendre sa société doit donc arbitrer entre l'exit tax et le maintien de sa résidence française jusqu'à l'opération.`,
        tone: "bad",
      });
    }

    if (participationMax >= EXIT_SEUIL_PARTICIPATION && valeurTitres <= EXIT_SEUIL_VALEUR) {
      diagnostics.push({
        label: "C'est la PARTICIPATION, pas la valeur, qui déclenche l'imposition.",
        detail: `Les titres valent ${eur(valeurTitres)}, sous le seuil de ${eur(EXIT_SEUIL_VALEUR)}, mais détenir ${pct(participationMax * 100)} d'une société suffit. Un dirigeant de PME modeste est assujetti là où un épargnant bien plus fortuné, mais diversifié, ne l'est pas.`,
        tone: "warn",
      });
    }
  }

  diagnostics.push({
    label: "Les obligations déclaratives survivent au départ.",
    detail: "Le formulaire 2074-ETD au titre du départ, puis un suivi annuel tant que le sursis court. Un oubli déclaratif peut faire tomber le sursis et rendre l'impôt immédiatement exigible : c'est la cause de rappel la plus fréquente, avant toute question de fond.",
    tone: "warn",
  });

  return {
    kpis: [
      {
        label: "Exit tax due",
        value: eur(r.total),
        tone: r.total > 0 ? ("bad" as const) : ("ok" as const),
      },
      { label: "Après conservation", value: eur(dueApresConservation), tone: "ok" as const },
      { label: "Plus-value latente", value: eur(r.plusValueLatente) },
      { label: "Assujettissement", value: r.assujetti ? "Oui" : "Non", tone: r.assujetti ? ("bad" as const) : ("ok" as const) },
      { label: "Sursis de paiement", value: r.sursisAutomatique ? "Automatique" : "Sur garanties", tone: r.sursisAutomatique ? ("ok" as const) : ("warn" as const) },
      { label: "Délai de dégrèvement", value: `${r.delaiDegrevement} ans` },
    ],
    diagnostics,
    charts: [
      ...(r.assujetti
        ? [
            {
              type: "waterfall" as const,
              title: "Décomposition de l'exit tax",
              start: { label: "Plus-value latente", value: r.plusValueLatente },
              items: [
                { label: "Impôt sur le revenu", value: -r.ir },
                { label: "Prélèvements sociaux", value: -r.ps },
                ...(r.cehr > 0 ? [{ label: "Contribution hauts revenus", value: -r.cehr }] : []),
              ],
              endLabel: "Reste théorique",
            },
            {
              type: "bar" as const,
              title: "Ce que coûte le départ, selon le calendrier",
              items: [
                { label: `Cession avant ${r.delaiDegrevement} ans`, value: r.total },
                { label: `Conservation ${r.delaiDegrevement} ans`, value: 0 },
              ],
            },
          ]
        : [
            {
              type: "progress" as const,
              title: `Valeur des titres face au seuil de ${eur(EXIT_SEUIL_VALEUR)}`,
              max: EXIT_SEUIL_VALEUR,
              maxLabel: "Seuil d'assujettissement",
              items: [{ label: "Titres détenus", value: valeurTitres }],
            },
          ]),
    ],
    tables: [
      {
        title: "Conditions d'assujettissement",
        columns: ["Condition", "Situation", "Remplie"],
        rows: [
          [
            `Résidence fiscale en France ${EXIT_ANNEES_RESIDENCE} ans sur 10`,
            `${anneesResidence} ans`,
            anneesResidence >= EXIT_ANNEES_RESIDENCE ? "Oui" : "Non",
          ],
          [
            `Titres supérieurs à ${eur(EXIT_SEUIL_VALEUR)}`,
            eur(valeurTitres),
            valeurTitres > EXIT_SEUIL_VALEUR ? "Oui" : "Non",
          ],
          [
            `Participation d'au moins ${pct(EXIT_SEUIL_PARTICIPATION * 100)}`,
            pct(participationMax * 100),
            participationMax >= EXIT_SEUIL_PARTICIPATION ? "Oui" : "Non",
          ],
        ],
        total: ["Assujetti à l'exit tax", r.assujetti ? "Oui" : "Non", ""],
      },
      ...(r.assujetti
        ? [{
            title: "Détail de l'imposition",
            columns: ["Composante", "Base", "Montant"],
            rows: [
              [`Impôt sur le revenu (${pct(PFU_IR * 100)})`, eur(r.plusValueLatente), eur(r.ir)],
              [`Prélèvements sociaux (${pct(PS_TAUX_MOBILIER * 100)})`, eur(r.plusValueLatente), eur(r.ps)],
              ...(r.cehr > 0 ? [["Contribution sur les hauts revenus", eur(autresRevenus + r.plusValueLatente), eur(r.cehr)]] : []),
            ],
            total: ["Exit tax théorique", "", eur(r.total)],
          }]
        : []),
    ],
    notes: [
      `Assujettissement cumulatif : résidence fiscale en France pendant ${EXIT_ANNEES_RESIDENCE} des dix années précédant le départ, ET titres supérieurs à ${eur(EXIT_SEUIL_VALEUR)} ou participation d'au moins ${pct(EXIT_SEUIL_PARTICIPATION * 100)} dans une société.`,
      `Imposition au prélèvement forfaitaire de ${pct((PFU_IR + PS_TAUX_MOBILIER) * 100)} sur la plus-value latente, l'option barème restant possible. La contribution sur les hauts revenus s'y ajoute, la plus-value entrant au revenu fiscal de référence.`,
      `Dégrèvement après ${EXIT_DELAI_COURT} ans de conservation, porté à ${EXIT_DELAI_LONG} ans lorsque les titres valent au moins ${eur(EXIT_SEUIL_DEGREVEMENT)}.`,
      "Sursis de paiement automatique vers l'Union européenne, l'Espace économique européen et les États liés à la France par une convention d'assistance au recouvrement ; sur demande et contre garanties ailleurs.",
      "Hors créances de complément de prix, hors plus-values déjà en report d'imposition et hors titres détenus dans un PEA, qui obéissent à des règles propres.",
      "Le coût des garanties, le suivi déclaratif annuel et la fiscalité du pays d'accueil ne sont pas modélisés : ils font souvent la décision autant que l'impôt français.",
    ],
    refs: ["Art. 167 bis CGI", "Art. 200 A CGI", "Art. 223 sexies CGI"],
  };
}

const def: SimulateurDef = {
  id: "exit-tax",
  title: "Exit tax : quitter la France",
  description:
    "Imposition des plus-values latentes au transfert du domicile fiscal (art. 167 bis) : conditions d'assujettissement, montant dû, régime du sursis de paiement et délai de dégrèvement.",
  category: "fiscalite",
  aliases: [
    "exit tax",
    "quitter la France",
    "transfert de domicile fiscal",
    "expatriation fiscale",
    "167 bis",
    "partir à l'étranger",
    "s'expatrier",
    "plus-value latente",
    "départ de France",
  ],
  related: ["cession-entreprise", "apport-cession", "pv-mobiliere", "impot-revenu"],
  fields: [
    {
      key: "valeur_titres",
      label: "Valeur des titres au jour du départ",
      type: "eur",
      default: 3_000_000,
      min: 0,
      help: "Toutes participations confondues. Le seuil d'assujettissement est de 800 000 €.",
    },
    {
      key: "prix_acquisition",
      label: "Prix d'acquisition des titres",
      type: "eur",
      default: 200_000,
      min: 0,
      help: "L'écart avec la valeur au départ forme la plus-value latente taxée.",
    },
    {
      key: "participation_max",
      label: "Participation la plus élevée détenue",
      type: "pct",
      default: 0,
      min: 0,
      max: 100,
      required: false,
      help: "Une participation d'au moins 50 % dans une société déclenche l'exit tax, quelle que soit la valeur des titres.",
    },
    {
      key: "annees_residence",
      label: "Années de résidence fiscale en France, sur les dix dernières",
      type: "int",
      default: 10,
      min: 0,
      max: 10,
      help: "Six années au moins sont exigées pour que l'exit tax s'applique.",
    },
    {
      key: "destination",
      label: "Destination du départ",
      type: "enum",
      default: "ue_eee",
      options: [
        { value: "ue_eee", label: "Union européenne ou Espace économique européen" },
        { value: "cooperatif", label: "État lié par une convention d'assistance au recouvrement" },
        { value: "autre", label: "Autre État" },
      ],
      help: "Commande le régime du sursis de paiement : automatique, ou subordonné à des garanties.",
    },
    {
      key: "conservation",
      label: "Titres conservés jusqu'au terme du dégrèvement",
      type: "bool",
      default: true,
      help: "Deux ans, ou cinq au-delà de 2 570 000 € de titres. Une cession antérieure rend l'impôt définitivement dû.",
    },
    {
      key: "situation",
      label: "Situation",
      type: "enum",
      default: "seul",
      options: [
        { value: "seul", label: "Célibataire / divorcé / veuf" },
        { value: "couple", label: "Marié / pacsé (imposition commune)" },
      ],
    },
    {
      key: "autres_revenus",
      label: "Autres revenus du foyer",
      type: "eur",
      default: 0,
      min: 0,
      required: false,
      help: "S'ajoutent à la plus-value latente pour apprécier la contribution sur les hauts revenus.",
    },
  ],
  compute,
};

export default def;
