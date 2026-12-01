// Prêt in fine ou amortissable, sur un investissement locatif.
//
// Le montage préféré des dossiers à tranche marginale élevée, et celui qui se
// vend avec les arguments les plus approximatifs. Deux vérités s'y opposent :
//   • l'in fine coûte PLUS d'intérêts. Le capital ne s'amortit jamais, la base
//     d'intérêts reste pleine du premier au dernier mois, et le taux lui-même
//     est majoré d'environ un demi-point ;
//   • mais ces intérêts sont DÉDUCTIBLES des revenus fonciers, à taux constant
//     du début à la fin, là où l'amortissable voit sa déduction s'éteindre à
//     mesure qu'il rembourse.
//
// 🛑 LA COMPARAISON N'A DE SENS QU'À FLUX DE TRÉSORERIE ÉGALISÉS. Les deux
// branches ne sortent pas la même somme de la poche chaque année : sans replacer
// l'écart, celle qui coûte le moins cher à court terme gagne par construction.
// Le simulateur place donc la différence annuelle au même rendement que le
// contrat nanti, et compare des PATRIMOINES à l'échéance.
//
// 100 % déterministe.

import type { SimulateurDef, CalcValues, CalcDiagnostic } from "../types";
import { eur, pct, num } from "../types";
import { PS_TAUX_MAINTENU } from "../fiscal";
import { mensualite, tableauAmortissement } from "./credit-immobilier";

export interface BrancheCredit {
  nom: string;
  /** Intérêts payés sur toute la durée. */
  interets: number;
  /** Économie d'impôt cumulée procurée par leur déduction. */
  economieImpot: number;
  /** Sortie de poche cumulée, hors placement de l'écart. */
  effortCumule: number;
  /** Patrimoine financier à l'échéance, hors valeur du bien. */
  patrimoineFinancier: number;
  /** Effort de trésorerie de la première année. */
  effortAn1: number;
}

/** Valeur future d'un versement annuel constant, capitalisé au taux `r`. */
function capitaliserFlux(flux: number[], r: number): number {
  const n = flux.length;
  return flux.reduce((acc, f, i) => acc + f * Math.pow(1 + r, n - 1 - i), 0);
}

/**
 * Versement ANNUEL nécessaire pour reconstituer `capital` en `annees`, au taux
 * `r`. C'est ce que la banque exige d'alimenter sur le contrat nanti.
 */
export function versementNantissement(capital: number, annees: number, r: number): number {
  if (annees <= 0) return capital;
  if (Math.abs(r) < 1e-9) return capital / annees;
  return (capital * r) / (Math.pow(1 + r, annees) - 1);
}

export function comparerCredits(params: {
  capital: number;
  tauxAmortissable: number;
  tauxInFine: number;
  annees: number;
  loyers: number;
  charges: number;
  tmi: number;
  rendementNantissement: number;
}): { amortissable: BrancheCredit; inFine: BrancheCredit } {
  const {
    capital, tauxAmortissable, tauxInFine, annees, loyers, charges, tmi, rendementNantissement,
  } = params;
  const n = Math.max(1, Math.round(annees));
  // Revenus fonciers : le taux de prélèvements sociaux est resté à 17,2 % en
  // 2026, la location nue étant exclue de la hausse de CSG.
  const tauxImpot = tmi + PS_TAUX_MAINTENU;

  // ── Amortissable ──────────────────────────────────────────────────────────
  const m = mensualite(capital, tauxAmortissable, n * 12);
  const echeances = tableauAmortissement(capital, tauxAmortissable, n * 12);
  const effortsA: number[] = [];
  let interetsA = 0;
  let economieA = 0;
  for (let a = 0; a < n; a++) {
    const interetsAn = echeances.slice(a * 12, (a + 1) * 12).reduce((s, e) => s + e.interets, 0);
    const impot = Math.max(0, loyers - charges - interetsAn) * tauxImpot;
    interetsA += interetsAn;
    economieA += Math.min(interetsAn, Math.max(0, loyers - charges)) * tauxImpot;
    // Sortie de poche : la mensualité, moins ce que le bien rapporte net.
    effortsA.push(m * 12 - (loyers - charges - impot));
  }

  // ── In fine ───────────────────────────────────────────────────────────────
  // Intérêts constants sur toute la durée, capital soldé au terme par le
  // contrat nanti, alimenté chaque année.
  const interetsAnF = capital * tauxInFine;
  const versementNanti = versementNantissement(capital, n, rendementNantissement);
  const effortsF: number[] = [];
  let economieF = 0;
  for (let a = 0; a < n; a++) {
    const impot = Math.max(0, loyers - charges - interetsAnF) * tauxImpot;
    economieF += Math.min(interetsAnF, Math.max(0, loyers - charges)) * tauxImpot;
    effortsF.push(interetsAnF + versementNanti - (loyers - charges - impot));
  }
  const interetsF = interetsAnF * n;

  // ── Égalisation des flux ──────────────────────────────────────────────────
  // Chaque branche place l'écart annuel qu'elle NE sort PAS, au rendement du
  // contrat. Sans cela, la branche la moins coûteuse à court terme l'emporte
  // sans que sa richesse finale ait été comparée.
  const ecartsA = effortsA.map((e, i) => Math.max(0, effortsF[i] - e));
  const ecartsF = effortsF.map((e, i) => Math.max(0, effortsA[i] - e));
  const placeA = capitaliserFlux(ecartsA, rendementNantissement);
  const placeF = capitaliserFlux(ecartsF, rendementNantissement);

  // Le contrat nanti rembourse le capital au terme ; son éventuel excédent
  // reste au client.
  const contratFinal = capitaliserFlux(Array(n).fill(versementNanti), rendementNantissement);
  const soldeContrat = contratFinal - capital;

  return {
    amortissable: {
      nom: "Amortissable",
      interets: interetsA,
      economieImpot: economieA,
      effortCumule: effortsA.reduce((s, e) => s + e, 0),
      patrimoineFinancier: placeA,
      effortAn1: effortsA[0] ?? 0,
    },
    inFine: {
      nom: "In fine",
      interets: interetsF,
      economieImpot: economieF,
      effortCumule: effortsF.reduce((s, e) => s + e, 0),
      patrimoineFinancier: placeF + soldeContrat,
      effortAn1: effortsF[0] ?? 0,
    },
  };
}

function compute(v: CalcValues) {
  const capital = num(v, "capital");
  const tauxAmortissable = num(v, "taux_amortissable") / 100;
  const tauxInFine = num(v, "taux_in_fine") / 100;
  const annees = num(v, "duree");
  const loyers = num(v, "loyers");
  const charges = num(v, "charges");
  const tmi = num(v, "tmi") / 100;
  const rendementNantissement = num(v, "rendement_nantissement") / 100;

  const { amortissable, inFine } = comparerCredits({
    capital, tauxAmortissable, tauxInFine, annees, loyers, charges, tmi, rendementNantissement,
  });

  const meilleur = inFine.patrimoineFinancier >= amortissable.patrimoineFinancier ? inFine : amortissable;
  const autre = meilleur === inFine ? amortissable : inFine;
  const ecart = meilleur.patrimoineFinancier - autre.patrimoineFinancier;
  const surcoutInterets = inFine.interets - amortissable.interets;
  const gainDeduction = inFine.economieImpot - amortissable.economieImpot;
  const versementNanti = versementNantissement(capital, Math.max(1, Math.round(annees)), rendementNantissement);
  const tauxImpot = tmi + PS_TAUX_MAINTENU;

  const diagnostics: CalcDiagnostic[] = [
    {
      label: `${meilleur.nom} laisse ${eur(ecart)} de patrimoine en plus.`,
      detail: `À l'échéance, le bien est acquis dans les deux cas : c'est le patrimoine FINANCIER qui les départage, ${eur(meilleur.patrimoineFinancier)} contre ${eur(autre.patrimoineFinancier)}. Les écarts de trésorerie annuels sont replacés à ${pct(rendementNantissement * 100)} dans les deux branches, sans quoi la comparaison serait faussée.`,
      tone: "ok",
    },
    {
      label: `L'in fine coûte ${eur(surcoutInterets)} d'intérêts de plus.`,
      detail: `${eur(inFine.interets)} contre ${eur(amortissable.interets)} : le capital ne s'amortit jamais, la base d'intérêts reste pleine jusqu'au terme, et le taux est majoré de ${pct((tauxInFine - tauxAmortissable) * 100)}. C'est le chiffre que le vendeur du montage passe vite.`,
      tone: "bad",
    },
  ];

  if (gainDeduction > 0) {
    diagnostics.push({
      label: `Mais la déduction rapporte ${eur(gainDeduction)} de plus.`,
      detail: `Les intérêts restent constants à ${eur(capital * tauxInFine)} par an et s'imputent à taux plein sur les revenus fonciers, imposés à ${pct(tauxImpot * 100)}. L'amortissable, lui, voit sa déduction s'éteindre à mesure qu'il rembourse : elle est déjà réduite de moitié à mi-parcours. Le surcoût d'intérêts est donc récupéré à ${pct(surcoutInterets > 0 ? (gainDeduction / surcoutInterets) * 100 : 0)}.`,
      tone: "ok",
    });
  }

  if (tmi < 0.3) {
    diagnostics.push({
      label: `À ${pct(tmi * 100)} de tranche, l'in fine perd son moteur.`,
      detail: "Tout le montage repose sur la valeur de la déduction. En dessous de la tranche à 30 %, les intérêts supplémentaires ne sont plus assez compensés, et l'amortissable redevient le choix par défaut.",
      tone: "warn",
    });
  }

  diagnostics.push({
    label: `Le nantissement immobilise ${eur(versementNanti)} par an.`,
    detail: `La banque exige un contrat nanti reconstituant les ${eur(capital)} à l'échéance, souvent à hauteur de 100 à 130 % du capital. Ces sommes sont bloquées : elles ne financent aucun autre projet pendant ${annees} ans, et le rendement de ${pct(rendementNantissement * 100)} n'est pas garanti.`,
    tone: "warn",
  });

  diagnostics.push({
    label: "Le capital reste dû en entier jusqu'au dernier jour.",
    detail: `Une revente anticipée, une vacance locative durable ou un contrat nanti en moins-value laissent ${eur(capital)} à rembourser d'un coup. L'amortissable, lui, réduit la dette chaque mois. C'est un risque de structure, pas un paramètre de rendement.`,
    tone: "bad",
  });

  const n = Math.max(1, Math.round(annees));
  const xLabels = Array.from({ length: n + 1 }, (_, a) => String(a));
  const echeances = tableauAmortissement(capital, tauxAmortissable, n * 12);

  return {
    kpis: [
      { label: "À privilégier", value: meilleur.nom, tone: "ok" as const },
      { label: "Écart de patrimoine", value: eur(ecart) },
      { label: "Surcoût d'intérêts de l'in fine", value: eur(surcoutInterets), tone: "bad" as const },
      { label: "Gain de déduction de l'in fine", value: eur(gainDeduction), tone: "ok" as const },
      { label: "Effort annuel, in fine", value: eur(inFine.effortAn1) },
      { label: "Effort annuel, amortissable", value: eur(amortissable.effortAn1) },
    ],
    diagnostics,
    charts: [
      {
        type: "line" as const,
        title: "Capital restant dû : une dette qui ne bouge pas",
        xLabels,
        series: [
          {
            name: "Amortissable",
            points: Array.from({ length: n + 1 }, (_, a) =>
              a === 0 ? capital : (echeances[a * 12 - 1]?.restantDu ?? 0)),
          },
          { name: "In fine", points: Array.from({ length: n + 1 }, () => capital), reference: true },
        ],
      },
      {
        type: "bar" as const,
        title: "Patrimoine financier à l'échéance",
        items: [
          { label: "Amortissable", value: amortissable.patrimoineFinancier },
          { label: "In fine", value: inFine.patrimoineFinancier },
        ],
      },
    ],
    tables: [
      {
        title: "Les deux financements sur toute la durée",
        columns: ["Poste", "Amortissable", "In fine"],
        rows: [
          ["Intérêts payés", eur(amortissable.interets), eur(inFine.interets)],
          ["Économie d'impôt cumulée", eur(amortissable.economieImpot), eur(inFine.economieImpot)],
          ["Effort de trésorerie cumulé", eur(amortissable.effortCumule), eur(inFine.effortCumule)],
          ["Effort de la première année", eur(amortissable.effortAn1), eur(inFine.effortAn1)],
          ["Capital dû au terme", eur(0), eur(capital)],
        ],
        total: [
          "Patrimoine financier à l'échéance",
          eur(amortissable.patrimoineFinancier),
          eur(inFine.patrimoineFinancier),
        ],
      },
    ],
    notes: [
      `Comparaison à FLUX ÉGALISÉS : l'écart de trésorerie annuel entre les deux branches est replacé à ${pct(rendementNantissement * 100)}, le rendement du contrat nanti. Le bien étant acquis dans les deux cas, seuls les patrimoines financiers se comparent.`,
      `Intérêts déductibles des revenus fonciers au taux de ${pct(tauxImpot * 100)} (tranche marginale et prélèvements sociaux à ${pct(PS_TAUX_MAINTENU * 100)}, maintenus sur les revenus fonciers en 2026).`,
      `Contrat nanti alimenté de ${eur(versementNanti)} par an pour reconstituer ${eur(capital)} au terme. Les banques exigent souvent 100 à 130 % du capital : au-delà de 100 %, l'effort est plus élevé que celui retenu ici.`,
      "Le déficit foncier reportable, l'assurance emprunteur et les frais de dossier ne sont pas modélisés. L'assurance d'un in fine, assise sur un capital qui ne décroît jamais, coûte structurellement plus cher.",
      "Rendement du contrat nanti non garanti : une moins-value au terme laisse un capital à rembourser sans la ressource prévue pour le faire.",
    ],
    refs: ["Art. 31 CGI", "Art. 2355 s. code civil (nantissement)"],
  };
}

const def: SimulateurDef = {
  id: "pret-in-fine",
  title: "Prêt in fine ou amortissable",
  description:
    "Compare un financement locatif in fine et amortissable à flux de trésorerie égalisés : surcoût d'intérêts, gain de déduction fiscale, effort annuel et patrimoine financier à l'échéance.",
  category: "immobilier",
  aliases: [
    "prêt in fine",
    "crédit in fine",
    "in fine ou amortissable",
    "nantissement",
    "financer un locatif",
    "effet de levier locatif",
    "crédit locatif",
  ],
  related: ["credit-immobilier", "deficit-foncier", "scpi", "rembourser-ou-placer"],
  fields: [
    { key: "capital", semantic: "montant_emprunte", label: "Capital emprunté", type: "eur", default: 300_000, min: 0 },
    { key: "taux_amortissable", semantic: "taux_credit_pct", label: "Taux du prêt amortissable", type: "pct", default: 3.3 },
    {
      key: "taux_in_fine",
      label: "Taux du prêt in fine",
      type: "pct",
      default: 3.8,
      help: "Majoré d'environ un demi-point par rapport à un amortissable, le capital n'étant jamais remboursé.",
    },
    { key: "duree", semantic: "duree_credit_annees", label: "Durée (années)", type: "int", default: 15, min: 1, max: 25 },
    { key: "loyers", label: "Loyers annuels encaissés", type: "eur", default: 15_000, min: 0 },
    {
      key: "charges",
      label: "Charges annuelles déductibles",
      type: "eur",
      default: 3_000,
      min: 0,
      required: false,
      help: "Hors intérêts d'emprunt : taxe foncière, gestion, assurance, provisions.",
    },
    {
      key: "tmi",
      semantic: "tmi_pct",
      label: "Tranche marginale (TMI)",
      type: "pct",
      default: 41,
      min: 0,
      max: 100,
      help: "C'est elle qui fait ou défait l'intérêt du montage.",
    },
    {
      key: "rendement_nantissement",
      label: "Rendement du contrat nanti",
      type: "pct",
      default: 3,
      help: "Sert à reconstituer le capital, et à replacer l'écart de trésorerie dans les deux branches.",
    },
  ],
  compute,
};

export default def;
