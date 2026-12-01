// PER — économie d'impôt à l'entrée. L'argument fiscal le plus vendeur en fin
// d'année : le versement déductible réduit le revenu imposable, l'économie = la
// baisse réelle d'impôt (calculée par différence sur le barème, pas versement ×
// TMI — pour capter le franchissement de tranche). Plafond de déduction et
// barème dans fiscal.ts. 100 % déterministe.

import type { SimulateurDef, CalcValues, CalcDiagnostic } from "../types";
import { eur, pct, num, str } from "../types";
import {
  computeIR,
  nombreParts,
  plafondPer,
  reportPlafondPerAnnees,
  anneesImposition,
  millesimeBareme,
  noteBaremeProvisoire,
  optionsAnneeImposition,
  type Millesime,
  type SituationFamiliale,
  type StatutPro,
} from "../fiscal";

export interface PerResult {
  plafondDisponible: number;
  versementDeductible: number;
  partNonDeductible: number;
  economieImpot: number;
  effortNet: number;
  irAvant: number;
  irApres: number;
  tauxEffort: number; // effort net / versement
}

/** Économie d'impôt d'un versement PER, par différence d'IR avant/après déduction. */
export function calculPer(
  revenuNetImposable: number,
  parts: number,
  partsBase: number,
  versement: number,
  plafondDisponible: number,
  millesime: Millesime,
): PerResult {
  const versementDeductible = Math.min(versement, plafondDisponible);
  const partNonDeductible = Math.max(0, versement - plafondDisponible);
  const irAvant = computeIR(revenuNetImposable, parts, partsBase, millesime).impot;
  const irApres = computeIR(revenuNetImposable - versementDeductible, parts, partsBase, millesime).impot;
  const economieImpot = Math.max(0, irAvant - irApres);
  const effortNet = versement - economieImpot;
  return {
    plafondDisponible,
    versementDeductible,
    partNonDeductible,
    economieImpot,
    effortNet,
    irAvant,
    irApres,
    tauxEffort: versement > 0 ? effortNet / versement : 0,
  };
}

function compute(v: CalcValues) {
  const revenu = num(v, "revenu_net_imposable");
  const situation = (str(v, "situation") || "seul") as SituationFamiliale;
  const enfants = num(v, "enfants");
  const revenusPro = num(v, "revenus_pro") || revenu;
  const versement = num(v, "versement");
  const reporte = num(v, "plafond_reporte");
  // L'année d'imposition choisie fixe l'année du versement ; le barème est le
  // dernier voté si celui de cette année ne l'est pas encore (noteBaremeProvisoire).
  const anneeImposition = num(v, "millesime") || anneesImposition()[0];
  const millesime = millesimeBareme(anneeImposition);

  const statut = (str(v, "statut") || "salarie") as StatutPro;
  // 🛑 Le plafond se juge sur l'année du VERSEMENT, pas sur celle de la
  // déclaration : un millésime 2026 impose les revenus — et les versements — de
  // 2025. Le code passait 2026, ce qui assoyait le plafond sur un PASS trop
  // récent d'un an. Invisible sous 8 PASS, faux exactement au-dessus.
  const anneeVersement = anneeImposition - 1;
  const { parts, partsBase } = nombreParts(situation, enfants);
  const plafondAnnee = plafondPer(statut, anneeVersement, revenusPro);
  const plafond = plafondAnnee + reporte;
  const r = calculPer(revenu, parts, partsBase, versement, plafond, millesime);
  const dureeReport = reportPlafondPerAnnees(anneeVersement);

  const notes = [
    statut === "tns"
      ? `Plafond de déduction du versement ${anneeVersement} : ${eur(plafondAnnee)}, soit 10 % du bénéfice plafonné à 8 PASS, majorés de 15 % de la fraction comprise entre 1 et 8 PASS (art. 154 bis)${reporte > 0 ? `, plus ${eur(reporte)} de plafonds reportés` : ""}.`
      : `Plafond de déduction du versement ${anneeVersement} : ${eur(plafondAnnee)} (10 % des revenus professionnels de ${anneeVersement - 1}, plafonnés à 8 PASS)${reporte > 0 ? ` + ${eur(reporte)} de plafonds reportés` : ""}.`,
    "Économie calculée par différence d'impôt réelle (capte un éventuel changement de tranche), non par versement × TMI.",
    `Report des plafonds non utilisés sur ${dureeReport} ans${dureeReport === 5 ? " (porté de 3 à 5 ans par la loi de finances 2026, pour les plafonds nés à compter de 2026)" : ""} ; mutualisation possible entre conjoints (imposition commune).`,
    ...(statut === "tns"
      ? ["Un même versement se déduit soit du revenu catégoriel (154 bis), soit du revenu global (163 quatervicies), jamais des deux."]
      : []),
  ];
  const provisoire = noteBaremeProvisoire(anneeImposition);
  if (provisoire) notes.push(provisoire);
  if (r.partNonDeductible > 0)
    notes.push(
      `${eur(r.partNonDeductible)} dépassent le plafond : non déductibles cette année (capital exonéré à la sortie).`,
    );

  // Rendement fiscal immédiat : ce que l'État rembourse pour 100 € versés. C'est
  // l'argument central du PER, et il se lit mal dans un montant absolu.
  const rendementFiscal = versement > 0 ? (r.economieImpot / versement) * 100 : 0;
  const plafondRestant = Math.max(0, r.plafondDisponible - r.versementDeductible);
  const economiePotentielle = plafondRestant > 0
    ? calculPer(revenu, parts, partsBase, r.versementDeductible + plafondRestant, plafond, millesime).economieImpot - r.economieImpot
    : 0;

  const diagnostics: CalcDiagnostic[] = [];

  if (r.economieImpot > 0) {
    diagnostics.push({
      label: `L'État finance ${pct(rendementFiscal)} du versement.`,
      detail: `${eur(versement)} versés ne coûtent réellement que ${eur(r.effortNet)}, l'impôt prenant ${eur(r.economieImpot)} à sa charge. Le capital reste disponible pour la retraite, il n'est pas perdu.`,
      tone: "ok",
    });
  } else {
    diagnostics.push({
      label: "Aucune économie d'impôt.",
      detail: "Le foyer n'est pas imposable, ou le versement n'est pas déductible. Sur un PER, mieux vaut alors renoncer à la déduction à l'entrée pour obtenir une sortie en capital exonérée.",
      tone: "warn",
    });
  }

  if (plafondRestant > 0 && economiePotentielle > 0) {
    diagnostics.push({
      label: `${eur(plafondRestant)} de plafond encore disponibles.`,
      detail: `Les utiliser cette année apporterait ${eur(economiePotentielle)} d'économie supplémentaire. Le plafond non consommé se reporte ${dureeReport} ans, puis se perd.`,
      tone: "warn",
    });
  }

  if (statut === "tns") {
    diagnostics.push({
      label: `Le statut de dirigeant ouvre ${eur(plafondAnnee)} de déduction.`,
      detail: `La majoration de 15 % sur la fraction du bénéfice comprise entre 1 et 8 PASS (art. 154 bis) porte le plafond bien au-delà de celui d'un salarié au même revenu. C'est le premier écart que rate un simulateur généraliste, et il se chiffre en dizaines de milliers d'euros de base déductible.`,
      tone: "ok",
    });
  }

  if (r.partNonDeductible > 0) {
    diagnostics.push({
      label: `${eur(r.partNonDeductible)} dépassent le plafond.`,
      detail: "Cette fraction n'ouvre aucune déduction cette année, mais sort en capital exonéré d'impôt sur le revenu : la perte est différée, pas sèche.",
      tone: "warn",
    });
  }

  diagnostics.push({
    label: "L'avantage se rembourse à la sortie.",
    detail: `Un capital sorti en une fois est imposé au barème sur les versements déduits, les gains au PFU. Le gain net tient à l'écart de tranche : déduire à ${pct(rendementFiscal)} aujourd'hui pour être imposé plus bas à la retraite.`,
    tone: "ok",
  });

  return {
    kpis: [
      {
        label: "Économie d'impôt",
        value: eur(r.economieImpot),
        tone: "ok" as const,
      },
      {
        label: "Effort net réel",
        value: eur(r.effortNet),
      },
      {
        label: "Plafond disponible",
        value: eur(r.plafondDisponible),
},
      {
        label: "Part déductible",
        value: eur(r.versementDeductible),
        tone: r.partNonDeductible > 0 ? ("warn" as const) : ("ok" as const),
},
      {
        label: "Impôt avant versement",
        value: eur(r.irAvant),
      },
      {
        label: "Impôt après versement",
        value: eur(r.irApres),
        tone: "ok" as const,
      },
    ],
    diagnostics,
    charts: [
      {
        type: "donut" as const,
        title: "Qui paie le versement",
        items: [
          { label: "Effort net du client", value: r.effortNet },
          { label: "Économie d'impôt", value: r.economieImpot },
        ].filter((i) => i.value > 0),
      },
      {
        type: "progress" as const,
        title: `Consommation du plafond de déduction`,
        max: r.plafondDisponible > 0 ? r.plafondDisponible : undefined,
        maxLabel: "Plafond disponible",
        items: [{ label: "Versement déductible", value: r.versementDeductible }],
      },
    ],
    tables: [
      {
        title: "Effet du versement sur l'impôt",
        columns: ["Poste", "Montant"],
        rows: [
          ["Versement sur le PER", eur(versement)],
          ["Dont déductible", eur(r.versementDeductible)],
          ...(r.partNonDeductible > 0 ? [["Dont hors plafond", eur(r.partNonDeductible)]] : []),
          ["Impôt sans le versement", eur(r.irAvant)],
          ["Impôt avec le versement", eur(r.irApres)],
        ],
        total: ["Effort net réel", eur(r.effortNet)],
      },
    ],
    notes,
    refs: ["Art. 163 quatervicies CGI", `Barème ${millesime}`],
    // Revenus professionnels laissés vides : le calcul retient le revenu net
    // imposable. Le récapitulatif d'hypothèses du document doit dire la valeur
    // qui a servi au plafond de déduction, pas « 0 € ».
    valuesUsed: { revenus_pro: revenusPro },
  };
}

const def: SimulateurDef = {
  id: "per-economie-impot",
  title: "PER : économie d'impôt",
  description:
    "Économie d'impôt d'un versement sur un PER : plafond de déduction disponible, baisse d'impôt réelle et effort net après avantage fiscal.",
  category: "fiscalite",
  aliases: ["versement sur le plan épargne retraite", "versement retraite", "épargne retraite", "impôt en moins", "verser sur son PER", 
    "PER",
    "plan épargne retraite",
    "économie d'impôt PER",
    "déduction PER",
    "plafond PER",
    "versement PER",
    "défiscaliser retraite",
  ],
  related: ["retraite-deficit", "impot-revenu"],
  fields: [
    {
      key: "revenu_net_imposable",
      semantic: "revenu_imposable",
      label: "Revenu net imposable du foyer",
      type: "eur",
      default: 50_000,
      min: 0,
      help: "Après abattement de 10 % (ou frais réels).",
    },
    {
      key: "versement",
      semantic: "versement_per",
      label: "Versement PER envisagé",
      type: "eur",
      default: 5000,
      min: 0,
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
    { key: "enfants", semantic: "enfants_a_charge", label: "Enfants à charge", type: "int", default: 0, min: 0, max: 12 },
    {
      key: "statut",
      label: "Statut professionnel",
      type: "enum",
      default: "salarie",
      options: [
        { value: "salarie", label: "Salarié / assimilé" },
        { value: "tns", label: "Travailleur non salarié (TNS)" },
      ],
      help: "Le TNS relève de l'art. 154 bis : plafond majoré de 15 % de la fraction entre 1 et 8 PASS.",
    },
    {
      key: "revenus_pro",
      label: "Revenus professionnels",
      type: "eur",
      default: 0,
      required: false,
      help: "Base du plafond de déduction : revenus N-1 pour un salarié, bénéfice de l'année pour un TNS. Par défaut, égale au revenu imposable.",
    },
    {
      key: "plafond_reporte",
      label: "Plafonds reportés des années précédentes",
      type: "eur",
      default: 0,
      required: false,
      help: "Plafonds non utilisés, reportables 5 ans depuis la loi de finances 2026 (3 ans pour ceux nés avant).",
    },
    {
      key: "millesime",
      label: "Année d'imposition",
      type: "enum",
      // Par défaut, l'année d'un versement fait aujourd'hui.
      default: String(anneesImposition()[0]),
      required: false,
      options: optionsAnneeImposition(),
    },
  ],
  compute,
};

export default def;
