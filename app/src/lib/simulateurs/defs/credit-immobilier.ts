// Crédit immobilier : mensualité (annuité constante), coût total, et capacité
// d'emprunt sous la règle HCSF (taux d'endettement 35 %). Point d'entrée fréquent
// d'un projet patrimonial. 100 % déterministe, math financière pure.

import type { SimulateurDef, CalcValues, CalcDiagnostic } from "../types";
import { eur, pct, num, str } from "../types";

/** Taux d'endettement maximal HCSF (paramétrable, susceptible d'évoluer). */
const TAUX_ENDETTEMENT_HCSF = 0.35;

/** Mensualité d'un prêt à annuité constante. `tauxAnnuel` en fraction. */
export function mensualite(capital: number, tauxAnnuel: number, dureeMois: number): number {
  if (dureeMois <= 0) return 0;
  const i = tauxAnnuel / 12;
  if (i <= 0) return capital / dureeMois;
  return (capital * i) / (1 - Math.pow(1 + i, -dureeMois));
}

/** Une échéance du tableau d'amortissement. */
export interface Echeance {
  /** Rang de l'échéance, 1 pour la première. */
  mois: number;
  interets: number;
  capital: number;
  /** Capital restant dû APRÈS l'échéance. */
  restantDu: number;
}

/**
 * Tableau d'amortissement d'un prêt à annuité constante, échéance par échéance.
 *
 * La forme qu'un emprunteur attend et que le document ne savait pas produire :
 * il n'y avait ni courbe de capital restant dû, ni répartition intérêts/capital
 * dans le temps — seulement des totaux. Or c'est en voyant que les premières
 * années remboursent surtout des intérêts qu'un client comprend ce que coûte un
 * remboursement anticipé tardif.
 */
export function tableauAmortissement(
  capital: number,
  tauxAnnuel: number,
  dureeMois: number,
): Echeance[] {
  if (dureeMois <= 0 || capital <= 0) return [];
  const i = tauxAnnuel / 12;
  const m = mensualite(capital, tauxAnnuel, dureeMois);
  const lignes: Echeance[] = [];
  let restant = capital;
  for (let mois = 1; mois <= dureeMois; mois++) {
    const interets = restant * i;
    // Dernière échéance : elle solde le capital, sans laisser traîner les
    // centimes d'arrondi que la formule d'annuité produit inévitablement.
    const part = mois === dureeMois ? restant : Math.min(m - interets, restant);
    restant = Math.max(0, restant - part);
    lignes.push({ mois, interets, capital: part, restantDu: restant });
  }
  return lignes;
}

/** Intérêts payés sur les douze premières échéances — les plus élevés du prêt. */
export function interetsPremiereAnnee(
  capital: number,
  tauxAnnuel: number,
  dureeMois: number,
): number {
  return tableauAmortissement(capital, tauxAnnuel, dureeMois)
    .slice(0, 12)
    .reduce((s, e) => s + e.interets, 0);
}

/** Capital empruntable pour une mensualité, un taux et une durée donnés. */
export function capitalEmpruntable(mensualiteMax: number, tauxAnnuel: number, dureeMois: number): number {
  if (dureeMois <= 0 || mensualiteMax <= 0) return 0;
  const i = tauxAnnuel / 12;
  if (i <= 0) return mensualiteMax * dureeMois;
  return (mensualiteMax * (1 - Math.pow(1 + i, -dureeMois))) / i;
}

/**
 * Capital empruntable pour une mensualité MAXIMALE assurance comprise. La règle
 * HCSF plafonne l'effort total (crédit + assurance), pas la seule part crédit :
 * ignorer l'assurance ici surestimerait la capacité d'emprunt, puisque la
 * mensualité réelle une fois le prêt souscrit dépasserait le plafond de 35 %.
 * Mensualité et assurance sont toutes deux proportionnelles au capital, d'où
 * une résolution directe (pas d'itération nécessaire).
 */
export function capitalEmpruntableAvecAssurance(
  mensualiteMax: number,
  tauxAnnuel: number,
  dureeMois: number,
  tauxAssuranceAnnuel: number,
): number {
  if (dureeMois <= 0 || mensualiteMax <= 0) return 0;
  const i = tauxAnnuel / 12;
  const coeffPret = i <= 0 ? 1 / dureeMois : i / (1 - Math.pow(1 + i, -dureeMois));
  const coeffAssurance = tauxAssuranceAnnuel / 12;
  return mensualiteMax / (coeffPret + coeffAssurance);
}

function computeEmprunt(v: CalcValues) {
  const capital = num(v, "capital");
  const taux = num(v, "taux") / 100;
  const dureeAns = num(v, "duree");
  const tauxAssurance = num(v, "taux_assurance") / 100;
  const dureeMois = dureeAns * 12;

  const m = mensualite(capital, taux, dureeMois);
  const assuranceMensuelle = (capital * tauxAssurance) / 12; // assurance sur capital initial
  const mTotale = m + assuranceMensuelle;
  const coutInterets = m * dureeMois - capital;
  const coutAssurance = assuranceMensuelle * dureeMois;
  const coutTotal = coutInterets + coutAssurance;

  // Poids réel du crédit : pour 100 € empruntés, combien on rembourse. Plus
  // parlant qu'un coût absolu, qui se compare mal d'un dossier à l'autre.
  const coutPour100 = capital > 0 ? (coutTotal / capital) * 100 : 0;
  const partAssurance = coutTotal > 0 ? (coutAssurance / coutTotal) * 100 : 0;
  // Ce qu'une durée plus courte changerait : le levier de négociation le plus
  // efficace, et le moins spontanément envisagé par l'emprunteur.
  const dureeCourte = Math.max(5, dureeAns - 5);
  const mCourte = mensualite(capital, taux, dureeCourte * 12);
  const coutCourt = mCourte * dureeCourte * 12 - capital + (capital * tauxAssurance) / 12 * dureeCourte * 12;
  const economieDureeCourte = coutTotal - coutCourt;

  // Amortissement réel : ce que le client veut voir avant de signer. La part
  // d'intérêts de la première année rapportée à celle de la dernière chiffre
  // l'inertie du prêt, et le point de bascule (l'échéance où le capital
  // remboursé passe devant les intérêts) est le seul repère qui parle vraiment
  // d'un remboursement anticipé.
  const echeances = tableauAmortissement(capital, taux, dureeMois);
  const interetsAn1 = echeances.slice(0, 12).reduce((s, e) => s + e.interets, 0);
  const bascule = echeances.find((e) => e.capital > e.interets)?.mois ?? null;
  const capitalRembourseAMiParcours = capital - (echeances[Math.floor(dureeMois / 2) - 1]?.restantDu ?? capital);

  const diagnostics: CalcDiagnostic[] = [
    {
      label: `Le crédit coûte ${pct(coutPour100)} du capital emprunté.`,
      detail: `${eur(coutTotal)} d'intérêts et d'assurance pour ${eur(capital)} empruntés sur ${dureeAns} ans. Le bien devra prendre au moins cette valeur pour que l'opération soit neutre.`,
      tone: coutPour100 > 40 ? "warn" : "ok",
    },
  ];

  if (economieDureeCourte > 0 && dureeCourte < dureeAns) {
    diagnostics.push({
      label: `Emprunter sur ${dureeCourte} ans économiserait ${eur(economieDureeCourte)}.`,
      detail: `La mensualité passerait de ${eur(m)} à ${eur(mCourte)} hors assurance, soit ${eur(mCourte - m)} de plus par mois. La durée pèse davantage que le taux sur le coût total.`,
      tone: "ok",
    });
  }

  if (coutAssurance > 0) {
    diagnostics.push({
      label: `L'assurance représente ${pct(partAssurance)} du coût du crédit.`,
      detail: `${eur(coutAssurance)} sur toute la durée. La déléguer à un assureur externe est un droit et se négocie indépendamment du prêt.`,
      tone: partAssurance > 30 ? "warn" : "ok",
    });
  }

  if (bascule != null && dureeMois > 12) {
    // `bascule` est un RANG D'ÉCHÉANCE, en mois. Le rapporter en années par un
    // arrondi annonçait « au bout de 0 ans » sous six mois — c'est le cas des
    // valeurs par défaut, où le capital passe devant dès la 4ᵉ échéance — et
    // « 1 ans » au singulier manquant. Sous un an, on nomme l'année ; au-delà,
    // le pluriel suit le nombre.
    const premiereAnnee = bascule <= 12;
    const anneesBascule = Math.round(bascule / 12);
    diagnostics.push({
      label: premiereAnnee
        ? "Le capital passe devant les intérêts dès la première année."
        : `Le capital ne passe devant les intérêts qu'au bout de ${anneesBascule} an${anneesBascule > 1 ? "s" : ""}.`,
      detail: `La première année ne rembourse que ${eur(m * 12 - interetsAn1)} de capital pour ${eur(interetsAn1)} d'intérêts. À mi-parcours, ${eur(capitalRembourseAMiParcours)} sont remboursés sur ${eur(capital)} : un remboursement anticipé tardif ne fait plus économiser grand-chose.`,
      tone: premiereAnnee ? "ok" : "warn",
    });
  }

  return {
    kpis: [
      {
        label: "Mensualité (assurance comprise)",
        value: eur(mTotale),
      },
      {
        label: "Coût du crédit",
        value: eur(coutTotal),
        tone: coutPour100 > 40 ? ("warn" as const) : undefined,
      },
      {
        label: "Montant total remboursé",
        value: eur(capital + coutTotal),
      },
      {
        label: "Intérêts",
        value: eur(coutInterets),
      },
      {
        label: "Assurance",
        value: eur(coutAssurance),
        tone: partAssurance > 30 ? ("warn" as const) : undefined,
      },
      {
        label: "Effort total",
        value: `${eur(mTotale)}/mois`,
      },
    ],
    diagnostics,
    charts: [
      // La courbe du capital restant dû, avec le cumul d'intérêts en regard :
      // c'est la forme attendue d'un crédit, et elle manquait. Un point par
      // année (l'échéance de fin d'année), l'échéance 0 portant le capital
      // emprunté — sans elle, la courbe démarre à onze mois de remboursement.
      {
        type: "line" as const,
        title: `Capital restant dû sur ${dureeAns} ans`,
        xLabels: Array.from({ length: dureeAns + 1 }, (_, a) => String(a)),
        series: [
          {
            name: "Capital restant dû",
            points: Array.from({ length: dureeAns + 1 }, (_, a) =>
              a === 0 ? capital : (echeances[a * 12 - 1]?.restantDu ?? 0)),
          },
          {
            name: "Intérêts cumulés",
            points: Array.from({ length: dureeAns + 1 }, (_, a) =>
              echeances.slice(0, a * 12).reduce((s, e) => s + e.interets, 0)),
          },
        ],
      },
      {
        type: "donut" as const,
        title: "Répartition du remboursement",
        items: [
          { label: "Capital", value: capital },
          { label: "Intérêts", value: coutInterets },
          { label: "Assurance", value: coutAssurance },
        ].filter((i) => i.value > 0),
      },
      {
        type: "progress" as const,
        title: "Ce que coûte le crédit, poste par poste",
        items: [
          { label: "Intérêts", value: coutInterets },
          { label: "Assurance", value: coutAssurance },
        ].filter((i) => i.value > 0),
      },
    ],
    tables: [
      {
        title: "Effet de la durée sur le coût",
        columns: ["Durée", "Mensualité (hors assurance)", "Coût du crédit"],
        rows: [10, 15, 20, 25]
          .filter((d) => d !== dureeAns)
          .map((d) => {
            const md = mensualite(capital, taux, d * 12);
            const cd = md * d * 12 - capital + ((capital * tauxAssurance) / 12) * d * 12;
            return [`${d} ans`, eur(md), eur(cd)];
          }),
        total: [`${dureeAns} ans (retenu)`, eur(m), eur(coutTotal)],
      },
    ],
    notes: [
      `Mensualité hors assurance : ${eur(m)} ; assurance : ${eur(assuranceMensuelle)}/mois.`,
      "Assurance calculée sur le capital initial (hypothèse ; certains contrats l'assoient sur le capital restant dû).",
    ],
    refs: ["Annuité constante"],
  };
}

function computeCapacite(v: CalcValues) {
  const revenus = num(v, "revenus_mensuels");
  const chargesCredits = num(v, "charges_credits");
  const taux = num(v, "taux") / 100;
  const tauxAssurance = num(v, "taux_assurance") / 100;
  const dureeAns = num(v, "duree");
  const apport = num(v, "apport");
  const dureeMois = dureeAns * 12;

  // Mensualité maximale AU SENS HCSF : elle inclut l'assurance emprunteur, pas
  // seulement le crédit. La capacité d'emprunt doit donc réserver une part de
  // cet effort à l'assurance avant de dimensionner le capital.
  const mensualiteMax = Math.max(0, revenus * TAUX_ENDETTEMENT_HCSF - chargesCredits);
  const capacite = capitalEmpruntableAvecAssurance(mensualiteMax, taux, dureeMois, tauxAssurance);
  const assuranceMensuelle = (capacite * tauxAssurance) / 12;
  const budgetTotal = capacite + apport;

  // Frais d'acquisition : ils sortent de la poche, pas du prêt. Les ignorer fait
  // surestimer le budget réel de plusieurs dizaines de milliers d'euros.
  const TAUX_NOTAIRE_ANCIEN = 0.075;
  const budgetBienAncien = budgetTotal / (1 + TAUX_NOTAIRE_ANCIEN);
  const fraisNotaire = budgetTotal - budgetBienAncien;
  const resteAVivre = revenus - mensualiteMax - chargesCredits;
  const partApport = budgetTotal > 0 ? (apport / budgetTotal) * 100 : 0;

  const diagnostics: CalcDiagnostic[] = [
    {
      label: `Budget de ${eur(budgetTotal)}, dont ${eur(apport)} d'apport.`,
      detail: `La règle HCSF plafonne l'effort, assurance comprise, à ${pct(TAUX_ENDETTEMENT_HCSF * 100)} des revenus, soit ${eur(mensualiteMax)} par mois${chargesCredits > 0 ? ` une fois déduits ${eur(chargesCredits)} de crédits en cours` : ""}. Sur ce budget, l'assurance emprunteur absorbe ${eur(assuranceMensuelle)}/mois, le reste finance le crédit.`,
      tone: "ok",
    },
    {
      label: `Les frais de notaire absorberaient ${eur(fraisNotaire)}.`,
      detail: `Dans l'ancien, ils représentent environ ${pct(TAUX_NOTAIRE_ANCIEN * 100)} du prix. Le bien finançable tombe donc à ${eur(budgetBienAncien)}, sauf à les payer sur l'apport.`,
      tone: "warn",
    },
  ];

  if (partApport < 10) {
    diagnostics.push({
      label: "Apport faible.",
      detail: `${pct(partApport)} du budget. Les banques attendent généralement de quoi couvrir au moins les frais d'acquisition, soit ${eur(fraisNotaire)} ici.`,
      tone: "warn",
    });
  }

  if (resteAVivre > 0) {
    diagnostics.push({
      label: `${eur(resteAVivre)} de reste à vivre mensuel.`,
      detail: "Au plafond d'endettement. Les banques apprécient ce montant selon la composition du foyer, au-delà du seul taux d'endettement.",
      tone: resteAVivre < 1_000 ? "warn" : "ok",
    });
  }

  if (chargesCredits > 0) {
    diagnostics.push({
      label: `${eur(chargesCredits)} de crédits en cours amputent la capacité.`,
      detail: `Sans eux, la mensualité disponible passerait à ${eur(revenus * TAUX_ENDETTEMENT_HCSF)}, soit ${eur(capitalEmpruntableAvecAssurance(revenus * TAUX_ENDETTEMENT_HCSF, taux, dureeMois, tauxAssurance) - capacite)} de capacité d'emprunt supplémentaire. Solder un petit crédit avant de déposer le dossier peut changer l'accord.`,
      tone: "warn",
    });
  }

  return {
    kpis: [
      {
        label: "Capacité d'emprunt",
        value: eur(capacite),
      },
      {
        label: "Budget total (avec apport)",
        value: eur(budgetTotal),
      },
      {
        label: "Mensualité maximale",
        value: eur(mensualiteMax),
      },
      {
        label: "Bien finançable dans l'ancien",
        value: eur(budgetBienAncien),
        tone: "warn" as const,
      },
      {
        label: "Reste à vivre",
        value: `${eur(resteAVivre)}/mois`,
        tone: resteAVivre < 1_000 ? ("warn" as const) : ("ok" as const),
      },
      {
        label: "Coût du crédit",
        value: eur(Math.max(0, mensualiteMax * dureeMois - capacite)),
      },
    ],
    diagnostics,
    charts: [
      {
        type: "bar" as const,
        title: "Financement du projet",
        items: [
          { label: "Emprunt", value: capacite },
          { label: "Apport", value: apport },
        ].filter((i) => i.value > 0),
      },
      {
        type: "progress" as const,
        title: "Où va le budget",
        items: [
          { label: "Prix du bien", value: budgetBienAncien },
          { label: "Frais d'acquisition", value: fraisNotaire },
        ].filter((i) => i.value > 0),
      },
    ],
    tables: [
      {
        title: "Capacité selon la durée d'emprunt",
        columns: ["Durée", "Capacité d'emprunt", "Budget total"],
        rows: [15, 20, 25]
          .filter((d) => d !== dureeAns)
          .map((d) => {
            const c = capitalEmpruntableAvecAssurance(mensualiteMax, taux, d * 12, tauxAssurance);
            return [`${d} ans`, eur(c), eur(c + apport)];
          }),
        total: [`${dureeAns} ans (retenu)`, eur(capacite), eur(budgetTotal)],
      },
    ],
    notes: [
      `Taux d'endettement retenu : ${pct(TAUX_ENDETTEMENT_HCSF * 100)} des revenus, assurance comprise (règle HCSF), soit ${eur(mensualiteMax)}/mois disponibles.`,
      `Assurance emprunteur incluse dans ce plafond, au taux de ${pct(tauxAssurance * 100)} du capital : elle réduit d'autant la part finançant le crédit lui-même.`,
      `Frais de notaire estimés à ${pct(TAUX_NOTAIRE_ANCIEN * 100)} dans l'ancien ; comptez 2 à 3 % dans le neuf.`,
      "Le reste à vivre s'apprécie selon la composition du foyer : c'est un critère bancaire distinct du taux d'endettement.",
    ],
    refs: ["Règle HCSF (endettement 35 %)"],
  };
}

function compute(v: CalcValues) {
  return str(v, "mode") === "capacite" ? computeCapacite(v) : computeEmprunt(v);
}

const def: SimulateurDef = {
  id: "credit-immobilier",
  title: "Crédit immobilier",
  description:
    "Mensualité et coût total d'un prêt immobilier, ou capacité d'emprunt d'un client sous la règle d'endettement HCSF (35 %).",
  category: "immobilier",
  aliases: [
    "crédit immobilier",
    "prêt immobilier",
    "mensualité",
    "capacité d'emprunt",
    "combien emprunter",
    "taux d'endettement",
    "coût du crédit",
    "simulateur de prêt",
    // « Que donne un crédit de 250 000 € sur 20 ans » ne disait « immobilier »
    // nulle part : le seul mot « crédit » ne marquait qu'un point, sous le seuil
    // d'ouverture d'office, et la demande retombait sur le catalogue. C'est le
    // seul simulateur de prêt du registre : le mot nu ne désigne que lui.
    "crédit",
    "prêt",
    "emprunt",
  ],
  related: ["plus-value-immobiliere"],
  fields: [
    {
      key: "mode",
      label: "Que calculer ?",
      type: "enum",
      default: "emprunt",
      options: [
        { value: "emprunt", label: "Mensualité d'un montant" },
        { value: "capacite", label: "Capacité d'emprunt" },
      ],
    },
    { key: "taux", semantic: "taux_credit_pct", label: "Taux d'intérêt annuel", type: "pct", default: 3.5, help: "Hors assurance." },
    { key: "duree", semantic: "duree_credit_annees", label: "Durée (années)", type: "int", default: 20, min: 1, max: 27, help: "25 ans max (HCSF)." },
    // Mode « mensualité »
    {
      key: "capital",
      semantic: "montant_emprunte",
      label: "Montant emprunté",
      type: "eur",
      default: 250_000,
      min: 0,
      showIf: (v) => (v.mode ?? "emprunt") === "emprunt",
    },
    {
      key: "taux_assurance",
      label: "Taux d'assurance emprunteur",
      type: "pct",
      default: 0.3,
      required: false,
      help: "Taux annuel sur le capital emprunté. Compte aussi dans le plafond HCSF de 35 % en mode « capacité d'emprunt ».",
    },
    // Mode « capacité »
    {
      key: "revenus_mensuels",
      label: "Revenus nets mensuels du foyer",
      type: "eur",
      min: 0,
      showIf: (v) => v.mode === "capacite",
    },
    {
      key: "charges_credits",
      label: "Mensualités de crédits en cours",
      type: "eur",
      default: 0,
      required: false,
      showIf: (v) => v.mode === "capacite",
    },
    {
      key: "apport", default: 0,
      label: "Apport personnel",
      type: "eur",
      required: false,
      showIf: (v) => v.mode === "capacite",
    },
  ],
  compute,
};

export default def;
