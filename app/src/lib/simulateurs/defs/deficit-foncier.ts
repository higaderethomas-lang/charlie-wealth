// Déficit foncier (location nue, régime réel) : le déficit hors intérêts
// d'emprunt s'impute sur le revenu global dans la limite de 10 700 €/an (21 400 €
// pour une rénovation énergétique classe E/F/G → ≤ D). Les intérêts et l'excédent
// ne s'imputent que sur les revenus fonciers des 10 années suivantes. Économie
// d'impôt = imputation × TMI (le revenu global n'est pas soumis aux PS). Déterministe.

import type { SimulateurDef, CalcValues, CalcDiagnostic, CalcChart } from "../types";
import { eur, pct, num, bool } from "../types";
import { PS_TAUX_MAINTENU } from "../fiscal";

const PLAFOND_DEFICIT = 10_700;
const PLAFOND_DEFICIT_ENERGETIQUE = 21_400;

export interface DeficitFoncierResult {
  resultatFoncier: number; // > 0 = bénéfice imposable, < 0 = déficit
  deficitInterets: number; // reportable sur revenus fonciers 10 ans
  imputableGlobal: number; // imputé sur le revenu global (plafonné)
  reportableFoncier: number; // excédent reporté sur revenus fonciers 10 ans
  economieImpot: number;
  impotSiBenefice: number;
}

export function deficitFoncier(params: {
  revenus: number;
  charges: number; // hors intérêts
  interets: number;
  travaux: number;
  tmi: number;
  renoEnergetique: boolean;
}): DeficitFoncierResult {
  const { revenus, charges, interets, travaux, tmi, renoEnergetique } = params;
  const resultatFoncier = revenus - charges - interets - travaux;

  if (resultatFoncier >= 0) {
    return {
      resultatFoncier,
      deficitInterets: 0,
      imputableGlobal: 0,
      reportableFoncier: 0,
      economieImpot: 0,
      impotSiBenefice: resultatFoncier * (tmi + PS_TAUX_MAINTENU),
    };
  }

  // Les intérêts s'imputent d'abord sur les revenus fonciers. Le déficit dû aux
  // intérêts (intérêts non couverts par les revenus) est reportable sur les
  // revenus fonciers uniquement.
  const deficitInterets = Math.max(0, interets - revenus);
  // Le reste du déficit (charges + travaux au-delà des revenus nets d'intérêts)
  // s'impute sur le revenu global, plafonné.
  const deficitAutres = Math.abs(resultatFoncier) - deficitInterets;
  const plafond = renoEnergetique ? PLAFOND_DEFICIT_ENERGETIQUE : PLAFOND_DEFICIT;
  const imputableGlobal = Math.min(deficitAutres, plafond);
  const reportableFoncier = deficitAutres - imputableGlobal;

  return {
    resultatFoncier,
    deficitInterets,
    imputableGlobal,
    reportableFoncier,
    economieImpot: imputableGlobal * tmi,
    impotSiBenefice: 0,
  };
}

// Montant signé au moins TYPOGRAPHIQUE (U+2212), comme les postes de charges du
// tableau, qui le posent à la main. `eur()` s'appuie sur `toLocaleString`, qui
// rend un trait d'union ASCII : le total « Déficit foncier -15 000 € » ne
// s'alignait pas avec les « − 15 000 € » des lignes juste au-dessus.
function eurSigne(n: number): string {
  const arrondi = Math.round(n);
  return arrondi < 0 ? `− ${eur(-arrondi)}` : eur(arrondi);
}

function compute(v: CalcValues) {
  const revenus = num(v, "revenus");
  const charges = num(v, "charges");
  const interets = num(v, "interets");
  const travaux = num(v, "travaux");
  const tmi = num(v, "tmi") / 100;
  const renoEnergetique = bool(v, "reno_energetique");

  const r = deficitFoncier({ revenus, charges, interets, travaux, tmi, renoEnergetique });
  const deficit = r.resultatFoncier < 0;

  const notes = [
    `Résultat foncier : ${eur(revenus)} − ${eur(charges + interets + travaux)} de charges = ${eurSigne(r.resultatFoncier)}.`,
    deficit
      ? `Déficit imputable sur le revenu global : ${eur(r.imputableGlobal)} (plafond ${eur(renoEnergetique ? PLAFOND_DEFICIT_ENERGETIQUE : PLAFOND_DEFICIT)}).`
      : "Résultat bénéficiaire : imposé à la TMI + prélèvements sociaux 17,2 %.",
    "L'économie d'impôt porte sur le revenu global (TMI seule ; les prélèvements sociaux ne s'y appliquent pas).",
    "Report : intérêts et excédent imputables sur les revenus fonciers des 10 années suivantes. Engagement de location 3 ans.",
  ];
  if (r.reportableFoncier > 0 || r.deficitInterets > 0)
    notes.push(`Reportable sur revenus fonciers : ${eur(r.reportableFoncier + r.deficitInterets)} (dont intérêts ${eur(r.deficitInterets)}).`);

  const plafond = renoEnergetique ? PLAFOND_DEFICIT_ENERGETIQUE : PLAFOND_DEFICIT;
  const chargesTotales = charges + interets + travaux;
  const reportTotal = r.reportableFoncier + r.deficitInterets;
  const diagnostics: CalcDiagnostic[] = [];

  if (deficit) {
    diagnostics.push({
      label: `${eur(r.imputableGlobal)} viennent effacer du revenu global.`,
      detail: `L'économie d'impôt atteint ${eur(r.economieImpot)}, au taux de la tranche marginale (${pct(tmi * 100)}). Les prélèvements sociaux ne s'appliquent pas à cette imputation.`,
      tone: "ok",
    });

    if (r.imputableGlobal >= plafond) {
      diagnostics.push({
        label: `Le plafond de ${eur(plafond)} est atteint.`,
        detail: renoEnergetique
          ? "Le plafond majoré pour rénovation énergétique est déjà saturé. Étaler les travaux sur deux exercices ouvrirait un second plafond."
          : `Des travaux de rénovation énergétique porteraient ce plafond à ${eur(PLAFOND_DEFICIT_ENERGETIQUE)}. Sinon, étaler les travaux sur deux exercices ouvre un second plafond.`,
        tone: "warn",
      });
    }

    if (reportTotal > 0) {
      diagnostics.push({
        label: `${eur(reportTotal)} reportables sur les revenus fonciers.`,
        detail: `Dont ${eur(r.deficitInterets)} au titre des intérêts d'emprunt, qui ne s'imputent jamais sur le revenu global. Le report court sur dix ans et suppose de conserver des revenus fonciers pour l'absorber.`,
        tone: "warn",
      });
    }

    diagnostics.push({
      label: "Engagement de location de trois ans.",
      detail: "L'imputation sur le revenu global est remise en cause si le bien cesse d'être loué avant le 31 décembre de la troisième année suivant l'imputation.",
      tone: "warn",
    });
  } else {
    diagnostics.push({
      label: `Résultat bénéficiaire de ${eur(r.resultatFoncier)}.`,
      detail: `Imposé à la tranche marginale (${pct(tmi * 100)}) et aux prélèvements sociaux, soit ${eur(r.impotSiBenefice)}. Des travaux déductibles réduiraient cette base, et au-delà des revenus, créeraient un déficit imputable.`,
      tone: "warn",
    });
    diagnostics.push({
      label: `Il manque ${eur(chargesTotales < revenus ? revenus - chargesTotales : 0)} de charges pour basculer en déficit.`,
      detail: `Les revenus s'élèvent à ${eur(revenus)} pour ${eur(chargesTotales)} de charges. Programmer des travaux déductibles au-delà de ce seuil ouvrirait l'imputation sur le revenu global.`,
      tone: "ok",
    });
  }

  const charts: CalcChart[] = [
    {
      type: "progress",
      title: "Composition des charges déductibles",
      items: [
        { label: "Travaux", value: travaux },
        { label: "Intérêts d'emprunt", value: interets },
        { label: "Autres charges", value: charges },
      ].filter((i) => i.value > 0),
    },
  ];
  if (deficit) {
    charts.push({
      type: "progress",
      title: `Imputation face au plafond de ${eur(plafond)}`,
      max: plafond,
      maxLabel: "Plafond d'imputation",
      items: [{ label: "Déficit imputé sur le revenu global", value: r.imputableGlobal }],
    });
  }

  return {
    kpis: deficit
      ? [
          {
            label: "Déficit imputable (revenu global)",
            value: eur(r.imputableGlobal),
          },
          {
            label: "Économie d'impôt",
            value: eur(r.economieImpot),
            tone: "ok" as const,
          },
          {
            label: "Reportable (revenus fonciers)",
            value: eur(reportTotal),
            tone: reportTotal > 0 ? ("warn" as const) : undefined,
},
          {
            label: "Déficit total",
            value: eur(Math.abs(r.resultatFoncier)),
          },
          {
            label: "Travaux déduits",
            value: eur(travaux),
          },
          {
            label: "Coût net des travaux",
            value: eur(Math.max(0, travaux - r.economieImpot)),
            tone: "ok" as const,
          },
        ]
      : [
          {
            label: "Résultat foncier imposable",
            value: eur(r.resultatFoncier),
          },
          {
            label: "Impôt (TMI + PS)",
            value: eur(r.impotSiBenefice),
            tone: "bad" as const,
          },
          {
            label: "Revenu net",
            value: eur(r.resultatFoncier - r.impotSiBenefice),
          },
        ],
    diagnostics,
    charts,
    tables: [
      {
        title: "Du revenu foncier au résultat",
        columns: ["Poste", "Montant"],
        rows: [
          ["Revenus fonciers", eur(revenus)],
          ["Travaux", `− ${eur(travaux)}`],
          ["Intérêts d'emprunt", `− ${eur(interets)}`],
          ["Autres charges", `− ${eur(charges)}`],
        ],
        total: [deficit ? "Déficit foncier" : "Résultat imposable", eurSigne(r.resultatFoncier)],
      },
    ],
    notes,
    refs: ["Art. 156 CGI", `Plafond ${eur(PLAFOND_DEFICIT)} (${eur(PLAFOND_DEFICIT_ENERGETIQUE)} rénovation énergétique)`],
  };
}

const def: SimulateurDef = {
  id: "deficit-foncier",
  title: "Déficit foncier",
  description:
    "Location nue au réel : déficit imputable sur le revenu global (plafond 10 700 €, 21 400 € en rénovation énergétique), économie d'impôt et report.",
  category: "immobilier",
  aliases: ["déficit imputable", "loué nu", "travaux déductibles", "bien loué nu", 
    "déficit foncier",
    "revenus fonciers",
    "location nue",
    "travaux locatif",
    "imputation revenu global",
    "réduire impôt foncier",
  ],
  related: ["lmnp", "impot-revenu"],
  fields: [
    { key: "revenus", label: "Revenus fonciers annuels", type: "eur", default: 15_000, min: 0 },
    {
      key: "charges", default: 0,
      label: "Charges déductibles (hors intérêts)",
      type: "eur",
      min: 0,
      help: "Taxe foncière, gestion, assurance, provisions…",
    },
    { key: "interets", label: "Intérêts d'emprunt", type: "eur", default: 0, required: false, min: 0 },
    { key: "travaux", default: 0, label: "Travaux déductibles", type: "eur", min: 0 },
    {
      key: "reno_energetique",
      label: "Travaux de rénovation énergétique (E/F/G → ≤ D)",
      type: "bool",
      default: false,
      help: "Relève le plafond d'imputation à 21 400 € (jusqu'au 31/12/2027).",
    },
    {
      key: "tmi",
      semantic: "tmi_pct",
      label: "Tranche marginale (TMI)",
      type: "pct",
      default: 30,
      min: 0,
      max: 100,
      help: "Voir le simulateur Impôt sur le revenu.",
    },
  ],
  compute,
};

export default def;
