// Actionnariat salarié : actions gratuites, stock-options, BSPCE.
//
// Le cadre dirigeant arrive avec un plan et une question simple — « combien
// m'en restera-t-il ? » — à laquelle trois régimes différents répondent
// différemment. Ce simulateur les met sur le même écran.
//
// 🛑 CHAQUE DISPOSITIF SE DÉCOMPOSE EN DEUX GAINS, imposés séparément :
//   • le GAIN D'ACQUISITION (ou de levée, ou d'exercice) : la valeur reçue au
//     jour où les titres deviennent siens. C'est lui qui porte tout l'écart
//     entre les régimes ;
//   • le GAIN DE CESSION : la variation de valeur ENTRE ce jour et la vente.
//     Lui suit toujours le régime des plus-values mobilières.
// Confondre les deux, ou n'en calculer qu'un, est l'erreur la plus fréquente —
// et celle qui fait annoncer un net supérieur de plusieurs dizaines de milliers
// d'euros à ce que le bénéficiaire touchera.
//
// 🛑 Le seuil de 300 000 € des actions gratuites n'est pas un plafond : c'est
// une BASCULE. Au-delà, le surplus quitte le régime des plus-values pour celui
// du salaire, perd l'abattement de 50 %, et gagne une contribution salariale de
// 10 %. Un plan qui frôle ce seuil se pilote, il ne se subit pas.
//
// 100 % déterministe.

import type { SimulateurDef, CalcValues, CalcDiagnostic } from "../types";
import { eur, pct, num, str, bool } from "../types";
import {
  PFU_IR,
  PS_TAUX_MOBILIER,
  PS_TAUX_ACTIVITE,
  computeIR,
  nombreParts,
  DEFAULT_MILLESIME,
  type Millesime,
  type SituationFamiliale,
} from "../fiscal";

export type Dispositif = "aga" | "stock_options" | "bspce";

/** Seuil de bascule du gain d'acquisition d'actions gratuites (art. 80 quaterdecies). */
export const AGA_SEUIL_BASCULE = 300_000;
/** Abattement sur la fraction du gain d'acquisition sous le seuil. */
export const AGA_ABATTEMENT = 0.5;
/** Contribution salariale sur la fraction requalifiée en salaire. */
export const CONTRIBUTION_SALARIALE = 0.1;
/** Taux forfaitaire du gain d'exercice de BSPCE, selon l'ancienneté. */
export const BSPCE_TAUX_TROIS_ANS = 0.128;
export const BSPCE_TAUX_COURT = 0.3;

export interface GainImpose {
  /** Base soumise à l'impôt sur le revenu, abattement déduit. */
  baseIr: number;
  ir: number;
  ps: number;
  /** Contribution salariale de 10 %, le cas échéant. */
  contribution: number;
  total: number;
}

/**
 * Imposition du GAIN D'ACQUISITION selon le dispositif.
 *
 * `irMarginal` calcule l'impôt sur le revenu par différence sur le barème :
 * c'est indispensable pour les régimes qui passent au barème, un gain
 * d'actionnariat faisant sauter une ou deux tranches à lui seul.
 */
export function imposerGainAcquisition(params: {
  gain: number;
  dispositif: Dispositif;
  irMarginal: (base: number) => number;
  /** BSPCE : trois ans d'activité dans la société au jour de la cession. */
  ancienneteTroisAns: boolean;
}): GainImpose {
  const { gain, dispositif, irMarginal, ancienneteTroisAns } = params;
  const g = Math.max(0, gain);

  if (dispositif === "bspce") {
    // Régime forfaitaire : 12,8 % avec trois ans d'ancienneté, 30 % sinon,
    // plus les prélèvements sociaux du capital.
    const taux = ancienneteTroisAns ? BSPCE_TAUX_TROIS_ANS : BSPCE_TAUX_COURT;
    const ir = g * taux;
    const ps = g * PS_TAUX_MOBILIER;
    return { baseIr: g, ir, ps, contribution: 0, total: ir + ps };
  }

  if (dispositif === "stock_options") {
    // Gain de levée post-2012 : imposé comme un salaire, sans abattement,
    // avec les prélèvements d'activité et la contribution salariale.
    const ir = irMarginal(g);
    const ps = g * PS_TAUX_ACTIVITE;
    const contribution = g * CONTRIBUTION_SALARIALE;
    return { baseIr: g, ir, ps, contribution, total: ir + ps + contribution };
  }

  // Actions gratuites : le seuil de 300 000 € SCINDE le gain en deux régimes.
  const sousSeuil = Math.min(g, AGA_SEUIL_BASCULE);
  const auDela = Math.max(0, g - AGA_SEUIL_BASCULE);

  // Sous le seuil : abattement de 50 % sur l'assiette d'IR, mais les
  // prélèvements sociaux portent sur le montant BRUT, avant abattement.
  const baseSousSeuil = sousSeuil * (1 - AGA_ABATTEMENT);
  // Au-delà : régime du salaire, sans abattement.
  const baseIr = baseSousSeuil + auDela;
  const ir = irMarginal(baseIr);
  const ps = sousSeuil * PS_TAUX_MOBILIER + auDela * PS_TAUX_ACTIVITE;
  const contribution = auDela * CONTRIBUTION_SALARIALE;

  return { baseIr, ir, ps, contribution, total: ir + ps + contribution };
}

/** Gain de CESSION : toujours le régime des plus-values mobilières. */
export function imposerGainCession(gain: number): GainImpose {
  const g = Math.max(0, gain);
  const ir = g * PFU_IR;
  const ps = g * PS_TAUX_MOBILIER;
  return { baseIr: g, ir, ps, contribution: 0, total: ir + ps };
}

function compute(v: CalcValues) {
  const dispositif = (str(v, "dispositif") || "aga") as Dispositif;
  const nombre = num(v, "nombre_titres");
  const prixAcquisition = num(v, "prix_acquisition");
  const valeurAttribution = num(v, "valeur_attribution");
  const prixCession = num(v, "prix_cession");
  const ancienneteTroisAns = bool(v, "anciennete_trois_ans");
  const autresRevenus = num(v, "autres_revenus");
  const situation = (str(v, "situation") || "seul") as SituationFamiliale;
  const enfants = num(v, "enfants");
  const millesime = (num(v, "millesime") || DEFAULT_MILLESIME) as Millesime;

  const { parts, partsBase } = nombreParts(situation, enfants);
  const irBase = computeIR(autresRevenus, parts, partsBase, millesime).impot;
  const irMarginal = (base: number) =>
    Math.max(0, computeIR(autresRevenus + base, parts, partsBase, millesime).impot - irBase);

  // Gain d'acquisition : la valeur reçue le jour où les titres deviennent siens,
  // moins ce qu'ils ont coûté. Pour des actions gratuites, ce coût est nul.
  const gainAcquisition = Math.max(0, (valeurAttribution - prixAcquisition) * nombre);
  // Gain de cession : la variation de valeur DEPUIS ce jour. Il peut être
  // négatif si le titre a baissé entre l'acquisition et la vente.
  const gainCession = (prixCession - valeurAttribution) * nombre;

  const acquisition = imposerGainAcquisition({
    gain: gainAcquisition, dispositif, irMarginal, ancienneteTroisAns,
  });
  const cession = imposerGainCession(gainCession);

  const produitBrut = prixCession * nombre - prixAcquisition * nombre;
  const impotTotal = acquisition.total + cession.total;
  const net = produitBrut - impotTotal;
  const tauxGlobal = produitBrut > 0 ? (impotTotal / produitBrut) * 100 : 0;

  const auDelaSeuil = dispositif === "aga" ? Math.max(0, gainAcquisition - AGA_SEUIL_BASCULE) : 0;
  const sousSeuil = dispositif === "aga" ? Math.min(gainAcquisition, AGA_SEUIL_BASCULE) : 0;

  const NOMS: Record<Dispositif, string> = {
    aga: "Actions gratuites",
    stock_options: "Stock-options",
    bspce: "BSPCE",
  };

  const diagnostics: CalcDiagnostic[] = [
    {
      label: `${eur(net)} nets sur ${eur(produitBrut)} de gain total.`,
      detail: `${eur(impotTotal)} d'impôt et de prélèvements, soit ${pct(tauxGlobal)}. Le gain se décompose en ${eur(gainAcquisition)} d'acquisition, taxés ${eur(acquisition.total)}, et ${eur(gainCession)} de cession, taxés ${eur(cession.total)} : deux régimes différents sur la même opération.`,
      tone: "ok",
    },
  ];

  if (dispositif === "aga") {
    if (auDelaSeuil > 0) {
      diagnostics.push({
        label: `${eur(auDelaSeuil)} basculent dans le régime du salaire.`,
        detail: `Au-delà de ${eur(AGA_SEUIL_BASCULE)}, le gain d'acquisition perd l'abattement de 50 %, passe aux prélèvements d'activité de ${pct(PS_TAUX_ACTIVITE * 100)} et supporte une contribution salariale de ${pct(CONTRIBUTION_SALARIALE * 100)}, soit ${eur(acquisition.contribution)} ici. Ce n'est pas un plafond, c'est une bascule : étaler les attributions sur deux années civiles ouvre un second seuil.`,
        tone: "bad",
      });
    } else {
      diagnostics.push({
        label: `Le gain reste sous le seuil de ${eur(AGA_SEUIL_BASCULE)}.`,
        detail: `L'abattement de 50 % s'applique à l'assiette d'impôt sur le revenu, ramenée à ${eur(sousSeuil * (1 - AGA_ABATTEMENT))}, et aucune contribution salariale n'est due. Il reste ${eur(AGA_SEUIL_BASCULE - gainAcquisition)} de marge avant la bascule : une attribution supplémentaire la même année s'y heurterait.`,
        tone: "ok",
      });
    }
    diagnostics.push({
      label: "L'abattement de 50 % ne vaut que pour l'impôt sur le revenu.",
      detail: `Les prélèvements sociaux de ${pct(PS_TAUX_MOBILIER * 100)} portent sur le gain BRUT, avant abattement : ${eur(sousSeuil * PS_TAUX_MOBILIER)} sur la fraction sous le seuil. C'est la ligne que le bénéficiaire découvre sur son avis.`,
      tone: "warn",
    });
  }

  if (dispositif === "stock_options") {
    diagnostics.push({
      label: "Le gain de levée est un salaire, pas une plus-value.",
      detail: `Il s'ajoute au revenu imposable et suit le barème, sans abattement : ${eur(acquisition.ir)} d'impôt sur le revenu, plus ${pct(PS_TAUX_ACTIVITE * 100)} de prélèvements d'activité et ${pct(CONTRIBUTION_SALARIALE * 100)} de contribution salariale. C'est le dispositif le plus lourd des trois, et le seul qui pousse la tranche marginale du foyer.`,
      tone: "bad",
    });
  }

  if (dispositif === "bspce") {
    diagnostics.push({
      label: ancienneteTroisAns
        ? `Trois ans d'ancienneté : le gain d'exercice reste à ${pct(BSPCE_TAUX_TROIS_ANS * 100)}.`
        : `Moins de trois ans d'ancienneté : le gain d'exercice passe à ${pct(BSPCE_TAUX_COURT * 100)}.`,
      detail: ancienneteTroisAns
        ? `C'est le régime le plus favorable de l'actionnariat salarié : un taux forfaitaire, sans barème et sans contribution salariale. L'ancienneté s'apprécie au jour de la CESSION, pas à celui de l'attribution.`
        : `L'écart avec le taux de ${pct(BSPCE_TAUX_TROIS_ANS * 100)} représente ${eur(gainAcquisition * (BSPCE_TAUX_COURT - BSPCE_TAUX_TROIS_ANS))} sur ce dossier. L'ancienneté s'apprécie au jour de la cession : différer la vente jusqu'au troisième anniversaire suffit à la gagner.`,
      tone: ancienneteTroisAns ? "ok" : "bad",
    });
  }

  if (gainCession < 0) {
    diagnostics.push({
      label: `Le titre a perdu ${eur(-gainCession)} depuis l'acquisition.`,
      detail: "La moins-value de cession s'impute sur les plus-values de même nature de l'année et des dix suivantes. Elle ne vient JAMAIS en déduction du gain d'acquisition, déjà imposé : le bénéficiaire peut donc payer l'impôt sur une valeur qu'il n'a plus.",
      tone: "bad",
    });
  }

  diagnostics.push({
    label: "Le gain d'acquisition est dû même sans vendre.",
    detail: "Pour les actions gratuites et les stock-options, l'impôt naît à l'acquisition ou à la levée, pas à la vente. Un bénéficiaire qui conserve ses titres doit trouver la trésorerie ailleurs : la cession d'une partie des titres, dès l'acquisition, est souvent le seul moyen de la financer.",
    tone: "warn",
  });

  return {
    kpis: [
      { label: "Net après impôt", value: eur(net), tone: "ok" as const },
      { label: "Impôt total", value: eur(impotTotal), tone: "bad" as const },
      { label: "Taux global", value: pct(tauxGlobal) },
      { label: "Impôt sur le gain d'acquisition", value: eur(acquisition.total) },
      { label: "Impôt sur le gain de cession", value: eur(cession.total) },
      { label: "Dispositif", value: NOMS[dispositif] },
    ],
    diagnostics,
    charts: [
      {
        type: "waterfall" as const,
        title: "Du gain brut au net encaissé",
        start: { label: "Gain total", value: produitBrut },
        items: [
          ...(acquisition.ir > 0 ? [{ label: "IR sur l'acquisition", value: -acquisition.ir }] : []),
          ...(acquisition.ps > 0 ? [{ label: "PS sur l'acquisition", value: -acquisition.ps }] : []),
          ...(acquisition.contribution > 0 ? [{ label: "Contribution salariale", value: -acquisition.contribution }] : []),
          ...(cession.total > 0 ? [{ label: "Impôt sur la cession", value: -cession.total }] : []),
        ],
        endLabel: "Net encaissé",
      },
      ...(dispositif === "aga" && gainAcquisition > 0
        ? [{
            type: "progress" as const,
            title: `Gain d'acquisition face au seuil de bascule`,
            max: AGA_SEUIL_BASCULE,
            maxLabel: "Seuil de bascule",
            items: [
              { label: "Fraction au régime des plus-values", value: sousSeuil },
              ...(auDelaSeuil > 0 ? [{ label: "Fraction au régime du salaire", value: auDelaSeuil }] : []),
            ],
          }]
        : []),
    ],
    tables: [
      {
        title: "Les deux gains, deux régimes",
        columns: ["Gain", "Montant", "Assiette d'IR", "Impôt sur le revenu", "Prélèvements et contribution", "Total"],
        rows: [
          [
            "Acquisition",
            eur(gainAcquisition),
            eur(acquisition.baseIr),
            eur(acquisition.ir),
            eur(acquisition.ps + acquisition.contribution),
            eur(acquisition.total),
          ],
          [
            "Cession",
            eur(gainCession),
            eur(Math.max(0, gainCession)),
            eur(cession.ir),
            eur(cession.ps),
            eur(cession.total),
          ],
        ],
        total: ["Total", eur(produitBrut), "", "", "", eur(impotTotal)],
      },
    ],
    notes: [
      `${NOMS[dispositif]} : ${nombre.toLocaleString("fr-FR")} titres, valeur à l'acquisition ${eur(valeurAttribution)}, prix de cession ${eur(prixCession)}${prixAcquisition > 0 ? `, prix d'exercice ${eur(prixAcquisition)}` : ""}.`,
      dispositif === "aga"
        ? `Gain d'acquisition : abattement de 50 % sur l'assiette d'IR jusqu'à ${eur(AGA_SEUIL_BASCULE)}, prélèvements sociaux de ${pct(PS_TAUX_MOBILIER * 100)} sur le gain brut. Au-delà, régime du salaire : barème sans abattement, prélèvements d'activité de ${pct(PS_TAUX_ACTIVITE * 100)} et contribution salariale de ${pct(CONTRIBUTION_SALARIALE * 100)}.`
        : dispositif === "stock_options"
          ? `Gain de levée imposé comme un salaire (attributions postérieures au 28/09/2012) : barème, prélèvements d'activité de ${pct(PS_TAUX_ACTIVITE * 100)}, contribution salariale de ${pct(CONTRIBUTION_SALARIALE * 100)}.`
          : `Gain d'exercice au taux forfaitaire de ${pct((ancienneteTroisAns ? BSPCE_TAUX_TROIS_ANS : BSPCE_TAUX_COURT) * 100)}, l'ancienneté s'appréciant au jour de la cession, plus ${pct(PS_TAUX_MOBILIER * 100)} de prélèvements sociaux.`,
      `Gain de cession imposé au prélèvement forfaitaire de ${pct((PFU_IR + PS_TAUX_MOBILIER) * 100)} ; l'option barème n'est pas simulée.`,
      "Le seuil de 300 000 € des actions gratuites s'apprécie par bénéficiaire et par année civile.",
      "Hors contribution exceptionnelle sur les hauts revenus, hors report d'imposition et hors plans antérieurs aux régimes actuels, dont les règles diffèrent.",
      "Depuis le 15 février 2025, les titres issus d'un management package relevant de l'article 163 bis H ne peuvent plus être logés dans un PEA.",
    ],
    refs: ["Art. 80 quaterdecies CGI", "Art. 163 bis G CGI", "Art. 200 A CGI", "Art. L137-13 code de la sécurité sociale"],
    produced: { capital_initial: Math.max(0, net) },
  };
}

const def: SimulateurDef = {
  id: "actionnariat-salarie",
  title: "Actions gratuites, stock-options, BSPCE",
  description:
    "Imposition d'un plan d'actionnariat salarié : gain d'acquisition et gain de cession chiffrés séparément, seuil de bascule des 300 000 € pour les actions gratuites, ancienneté de trois ans pour les BSPCE.",
  category: "fiscalite",
  aliases: [
    "actions gratuites",
    "AGA",
    "stock-options",
    "stock options",
    "BSPCE",
    "bons de souscription",
    "actionnariat salarié",
    "management package",
    "plan d'actions",
    "levée d'options",
    "gain d'acquisition",
  ],
  related: ["pv-mobiliere", "impot-revenu", "cession-entreprise", "comparateur-enveloppes"],
  fields: [
    {
      key: "dispositif",
      label: "Dispositif",
      type: "enum",
      default: "aga",
      options: [
        { value: "aga", label: "Actions gratuites (AGA)" },
        { value: "stock_options", label: "Stock-options" },
        { value: "bspce", label: "BSPCE" },
      ],
    },
    { key: "nombre_titres", label: "Nombre de titres", type: "int", default: 5_000, min: 0, max: 10_000_000 },
    {
      key: "prix_acquisition",
      label: "Prix d'exercice unitaire",
      type: "eur",
      default: 0,
      min: 0,
      required: false,
      help: "Ce que le bénéficiaire paie par titre. Nul pour des actions gratuites.",
    },
    {
      key: "valeur_attribution",
      label: "Valeur unitaire à l'acquisition",
      type: "eur",
      default: 40,
      min: 0,
      help: "Valeur du titre le jour où il devient la propriété du bénéficiaire : elle fixe le gain d'acquisition.",
    },
    {
      key: "prix_cession",
      label: "Prix de cession unitaire",
      type: "eur",
      default: 60,
      min: 0,
      help: "L'écart avec la valeur à l'acquisition forme le gain de cession, imposé séparément.",
    },
    {
      key: "anciennete_trois_ans",
      label: "Trois ans d'activité dans la société",
      type: "bool",
      default: true,
      help: "Appréciée au jour de la cession. En dessous, le gain d'exercice passe de 12,8 % à 30 %.",
      showIf: (v) => v.dispositif === "bspce",
    },
    {
      key: "autres_revenus",
      semantic: "revenu_imposable",
      label: "Autres revenus imposables du foyer",
      type: "eur",
      default: 60_000,
      min: 0,
      help: "Servent à situer la tranche atteinte par les gains soumis au barème.",
    },
    {
      key: "situation",
      label: "Situation",
      type: "enum",
      default: "couple",
      options: [
        { value: "seul", label: "Célibataire / divorcé / veuf" },
        { value: "couple", label: "Marié / pacsé (imposition commune)" },
      ],
    },
    { key: "enfants", semantic: "enfants_a_charge", label: "Enfants à charge", type: "int", default: 0, min: 0, max: 12, required: false },
    {
      key: "millesime",
      label: "Année d'imposition",
      type: "enum",
      default: String(DEFAULT_MILLESIME),
      required: false,
      options: [
        { value: "2026", label: "2026 (revenus 2025)" },
        { value: "2025", label: "2025 (revenus 2024)" },
      ],
    },
  ],
  compute,
};

export default def;
