// Rembourser par anticipation ou placer ? L'arbitrage que tout client pose dès
// qu'une somme se libère (prime, héritage, cession), et auquel le réflexe
// répond « rembourser », sans le chiffrer.
//
// La comparaison se fait à PATRIMOINE NET, à l'échéance initiale du prêt, et
// sur des flux de trésorerie identiques :
//   • REMBOURSER : la somme éteint une partie du capital, le prêt se raccourcit,
//     puis les mensualités libérées sont placées jusqu'à l'échéance initiale ;
//   • PLACER : la somme est investie sur toute la durée restante, le prêt suit
//     son cours et les mensualités continuent d'être payées.
// Dans les deux branches, le client sort la même mensualité de sa poche chaque
// mois jusqu'à l'extinction du prêt : c'est ce qui rend les deux montants
// finaux comparables.
//
// 🛑 Le rendement à confronter au taux du crédit est le rendement NET DE
// FISCALITÉ. Comparer un crédit à 3,5 % à un placement « à 5 % » brut est le
// raccourci qui fait recommander de placer là où il fallait rembourser : à
// 31,4 % de PFU, ces 5 % n'en valent que 3,43.
//
// 100 % déterministe.

import type { SimulateurDef, CalcValues, CalcDiagnostic } from "../types";
import { eur, pct, num, str } from "../types";
import { PFU_TOTAL, PS_TAUX_MAINTENU, PS_TAUX_MOBILIER } from "../fiscal";
import { mensualite, tableauAmortissement } from "./credit-immobilier";

/** Enveloppe d'accueil de la somme placée, et sa fiscalité de sortie. */
export type EnveloppePlacement = "av" | "pea" | "cto" | "net";

/**
 * Taux de prélèvement à la sortie sur les GAINS, selon l'enveloppe.
 *
 * Le régime dual de 2026 se lit ici en clair : une assurance-vie de plus de
 * huit ans supporte 17,2 % de prélèvements sociaux quand un PEA en supporte
 * 18,6 %. L'écart change le sens de l'arbitrage sur les dossiers serrés.
 */
export function tauxSortie(enveloppe: EnveloppePlacement): number {
  switch (enveloppe) {
    case "av":
      return 0.075 + PS_TAUX_MAINTENU; // > 8 ans, hors abattement annuel
    case "pea":
      return PS_TAUX_MOBILIER; // > 5 ans, prélèvements sociaux seuls
    case "cto":
      return PFU_TOTAL; // 31,4 %
    case "net":
      return 0; // rendement déjà annoncé net
  }
}

export interface ArbitrageResult {
  /** Capital restant dû avant l'opération. */
  capitalRestant: number;
  /** Somme réellement affectée au remboursement (plafonnée au capital dû). */
  rembourse: number;
  /** Indemnité de remboursement anticipé effectivement due. */
  indemnite: number;
  /** Mois restants après remboursement (durée raccourcie). */
  moisApres: number;
  /** Intérêts évités par le remboursement, nets de l'indemnité. */
  economieInterets: number;
  /** Patrimoine à l'échéance initiale si l'on rembourse. */
  patrimoineRembourser: number;
  /** Patrimoine à l'échéance initiale si l'on place. */
  patrimoinePlacer: number;
  meilleur: "rembourser" | "placer";
  ecart: number;
}

/**
 * Indemnité de remboursement anticipé : le plus PETIT de six mois d'intérêts au
 * taux moyen du prêt et de 3 % du capital restant dû (art. R. 313-25 du code de
 * la consommation). C'est un plafond légal, pas un forfait : beaucoup de
 * simulateurs retiennent 3 % sec et surestiment le coût de l'opération.
 */
export function indemniteRemboursement(capitalRembourse: number, tauxAnnuel: number): number {
  return Math.min(capitalRembourse * tauxAnnuel * 0.5, capitalRembourse * 0.03);
}

export function arbitrer(params: {
  capitalRestant: number;
  tauxCredit: number;
  moisRestants: number;
  somme: number;
  rendementBrut: number;
  enveloppe: EnveloppePlacement;
  /** L'indemnité est-elle due ? (exonérée en cas de vente, mutation, décès.) */
  indemniteDue: boolean;
}): ArbitrageResult {
  const { capitalRestant, tauxCredit, moisRestants, somme, rendementBrut, enveloppe, indemniteDue } = params;

  const m = mensualite(capitalRestant, tauxCredit, moisRestants);
  const rembourse = Math.min(somme, capitalRestant);
  const indemnite = indemniteDue ? indemniteRemboursement(rembourse, tauxCredit) : 0;

  // Le rendement net : les gains seuls sont taxés, pas le capital. Sur un
  // horizon long, l'impôt de sortie s'applique une fois, à la fin — l'approximer
  // par un taux annuel net surestimerait son poids. On projette donc en BRUT et
  // l'on retranche l'impôt sur la plus-value au terme.
  const taux = tauxSortie(enveloppe);
  const anneesRestantes = moisRestants / 12;

  // ── Branche PLACER ────────────────────────────────────────────────────────
  // La somme travaille sur toute la durée restante ; le prêt suit son cours.
  const brutPlace = somme * Math.pow(1 + rendementBrut, anneesRestantes);
  const gainPlace = Math.max(0, brutPlace - somme);
  const patrimoinePlacer = brutPlace - gainPlace * taux;

  // ── Branche REMBOURSER ────────────────────────────────────────────────────
  // Le capital dû tombe ; à mensualité inchangée, le prêt s'éteint plus tôt.
  // On cherche le mois où le capital restant s'annule.
  const capitalApres = capitalRestant - rembourse;
  let moisApres = 0;
  if (capitalApres > 0) {
    const i = tauxCredit / 12;
    if (i <= 0) {
      moisApres = Math.ceil(capitalApres / m);
    } else if (m > capitalApres * i) {
      // n = −ln(1 − i·C/m) / ln(1+i)
      moisApres = Math.ceil(-Math.log(1 - (i * capitalApres) / m) / Math.log(1 + i));
    } else {
      // Mensualité insuffisante pour amortir : le prêt ne s'éteint pas.
      moisApres = moisRestants;
    }
  }
  const moisLiberes = Math.max(0, moisRestants - moisApres);

  // Les mensualités libérées sont placées, au même rendement et dans la même
  // enveloppe : sans ce replacement, la branche « rembourser » serait comparée
  // à jeu de trésorerie inégal et perdrait toujours.
  const iMensuel = Math.pow(1 + rendementBrut, 1 / 12) - 1;
  const brutReplace = iMensuel > 0 ? m * ((Math.pow(1 + iMensuel, moisLiberes) - 1) / iMensuel) : m * moisLiberes;
  const verseReplace = m * moisLiberes;
  const gainReplace = Math.max(0, brutReplace - verseReplace);
  const patrimoineRembourser = brutReplace - gainReplace * taux - indemnite;

  // Intérêts évités : ce que le prêt aurait coûté, moins ce qu'il coûte encore.
  const interetsAvant = tableauAmortissement(capitalRestant, tauxCredit, moisRestants)
    .reduce((s, e) => s + e.interets, 0);
  const interetsApres = capitalApres > 0
    ? tableauAmortissement(capitalApres, tauxCredit, moisApres).reduce((s, e) => s + e.interets, 0)
    : 0;
  const economieInterets = interetsAvant - interetsApres - indemnite;

  const ecart = Math.abs(patrimoineRembourser - patrimoinePlacer);
  return {
    capitalRestant,
    rembourse,
    indemnite,
    moisApres,
    economieInterets,
    patrimoineRembourser,
    patrimoinePlacer,
    meilleur: patrimoinePlacer > patrimoineRembourser ? "placer" : "rembourser",
    ecart,
  };
}

function compute(v: CalcValues) {
  const capitalRestant = num(v, "capital_restant");
  const tauxCredit = num(v, "taux_credit") / 100;
  const anneesRestantes = num(v, "annees_restantes");
  const somme = num(v, "somme");
  const rendementBrut = num(v, "rendement") / 100;
  const enveloppe = (str(v, "enveloppe") || "av") as EnveloppePlacement;
  const indemniteDue = str(v, "indemnite") !== "non";

  const moisRestants = Math.max(1, Math.round(anneesRestantes * 12));
  const r = arbitrer({ capitalRestant, tauxCredit, moisRestants, somme, rendementBrut, enveloppe, indemniteDue });

  const taux = tauxSortie(enveloppe);
  const m = mensualite(capitalRestant, tauxCredit, moisRestants);

  // 🛑 Le rendement net à confronter au crédit n'est PAS `brut × (1 − impôt)`.
  // L'impôt de sortie ne frappe qu'une fois, au terme, sur la plus-value
  // accumulée : le capital travaille brut pendant toute la durée. Retenir un
  // taux net annuel surestimerait le poids de la fiscalité et ferait
  // recommander de rembourser là où il fallait placer — 5 % au PFU sur quinze
  // ans valent 3,76 % annualisés nets, pas 3,43 %.
  //
  // Le bon indicateur est donc le rendement ÉQUIVALENT ANNUEL après impôt.
  const rendementEquivalent = (annees: number, brut: number): number => {
    if (annees <= 0 || somme <= 0) return 0;
    const valeurBrute = somme * Math.pow(1 + brut, annees);
    const net = valeurBrute - Math.max(0, valeurBrute - somme) * taux;
    return Math.pow(net / somme, 1 / annees) - 1;
  };
  const rendementApresImpot = rendementEquivalent(anneesRestantes, rendementBrut);

  // Seuil de bascule : le rendement BRUT à partir duquel placer l'emporte, par
  // dichotomie sur le rendement équivalent. Déterministe, et exact à 0,01 point
  // près — un seuil approché par une formule fermée serait faux dès que
  // l'enveloppe taxe la plus-value.
  const seuilBascule = (() => {
    let bas = 0;
    let haut = 0.5;
    for (let k = 0; k < 60; k++) {
      const milieu = (bas + haut) / 2;
      if (rendementEquivalent(anneesRestantes, milieu) < tauxCredit) bas = milieu;
      else haut = milieu;
    }
    return (bas + haut) / 2;
  })();

  const diagnostics: CalcDiagnostic[] = [
    {
      label: r.meilleur === "placer"
        ? `Placer rapporte ${eur(r.ecart)} de plus.`
        : `Rembourser rapporte ${eur(r.ecart)} de plus.`,
      detail: `À l'échéance du prêt, le patrimoine atteint ${eur(Math.max(r.patrimoineRembourser, r.patrimoinePlacer))} contre ${eur(Math.min(r.patrimoineRembourser, r.patrimoinePlacer))} dans l'autre branche. Les deux scénarios font sortir la même mensualité de ${eur(m)} chaque mois : seule l'affectation des ${eur(somme)} change.`,
      tone: "ok",
    },
    {
      label: `Le vrai match : ${pct(rendementApresImpot * 100)} net contre ${pct(tauxCredit * 100)} de crédit.`,
      detail: taux > 0
        ? `Les ${pct(rendementBrut * 100)} annoncés valent ${pct(rendementApresImpot * 100)} annualisés une fois ${pct(taux * 100)} d'impôt payés à la sortie. L'impôt ne frappe qu'au terme, sur la plus-value accumulée : le capital travaille brut entre-temps, et retenir ${pct(rendementBrut * (1 - taux) * 100)} surestimerait la ponction. Le seuil de bascule se situe à ${pct(seuilBascule * 100)} de rendement brut.`
        : `Le rendement est déjà annoncé net de fiscalité. Tant qu'il dépasse le taux du crédit, l'argent travaille mieux placé que remboursé.`,
      tone: rendementApresImpot > tauxCredit ? "ok" : "warn",
    },
  ];

  if (r.economieInterets > 0) {
    diagnostics.push({
      label: `Rembourser efface ${eur(r.economieInterets)} d'intérêts.`,
      detail: `Le prêt s'éteindrait ${Math.round((moisRestants - r.moisApres) / 12 * 10) / 10} ans plus tôt, au bout de ${Math.round(r.moisApres / 12 * 10) / 10} ans au lieu de ${anneesRestantes}${r.indemnite > 0 ? `, après ${eur(r.indemnite)} d'indemnité de remboursement anticipé` : ""}. C'est un gain CERTAIN, quand celui du placement ne l'est pas.`,
      tone: "ok",
    });
  }

  if (r.indemnite > 0) {
    diagnostics.push({
      label: `L'indemnité est plafonnée à ${eur(r.indemnite)}.`,
      detail: `La loi la limite au plus petit de six mois d'intérêts et de 3 % du capital remboursé. Elle disparaît en cas de vente du bien à la suite d'une mutation professionnelle, d'un décès ou d'une cessation forcée d'activité, et beaucoup de contrats la suppriment au-delà d'une certaine ancienneté : c'est la première clause à relire.`,
      tone: "warn",
    });
  }

  if (r.meilleur === "placer") {
    diagnostics.push({
      label: "L'écart se paie en risque, pas en certitude.",
      detail: `Le gain du placement suppose ${pct(rendementBrut * 100)} tenus chaque année pendant ${anneesRestantes} ans. Le crédit, lui, coûte ${pct(tauxCredit * 100)} avec certitude. En dessous de ${pct(seuilBascule * 100)} de rendement brut, l'arbitrage bascule et il vaut mieux rembourser.`,
      tone: "warn",
    });
  } else {
    diagnostics.push({
      label: "Ne pas vider l'épargne de précaution.",
      detail: `Un remboursement anticipé est irréversible : la banque ne rendra pas les ${eur(somme)} en cas de coup dur, et la mensualité reste due jusqu'à l'extinction. Conserver quelques mois de charges en liquidités prime sur l'optimisation.`,
      tone: "warn",
    });
  }

  return {
    kpis: [
      { label: "À privilégier", value: r.meilleur === "placer" ? "Placer" : "Rembourser", tone: "ok" as const },
      { label: "Écart de patrimoine", value: eur(r.ecart) },
      { label: "Patrimoine si l'on rembourse", value: eur(r.patrimoineRembourser), tone: r.meilleur === "rembourser" ? ("ok" as const) : undefined },
      { label: "Patrimoine si l'on place", value: eur(r.patrimoinePlacer), tone: r.meilleur === "placer" ? ("ok" as const) : undefined },
      { label: "Rendement net d'impôt", value: pct(rendementApresImpot * 100) },
      { label: "Intérêts évités", value: eur(Math.max(0, r.economieInterets)) },
    ],
    diagnostics,
    charts: [
      {
        type: "bar" as const,
        title: "Patrimoine à l'échéance du prêt",
        items: [
          { label: "Rembourser", value: r.patrimoineRembourser },
          { label: "Placer", value: r.patrimoinePlacer },
        ],
      },
      {
        type: "progress" as const,
        title: "Le taux qui décide",
        max: Math.max(rendementApresImpot, tauxCredit) * 100,
        maxLabel: "Seuil de bascule",
        items: [
          { label: "Rendement net d'impôt du placement", value: rendementApresImpot * 100 },
          { label: "Taux du crédit", value: tauxCredit * 100 },
        ],
      },
    ],
    tables: [
      {
        title: "Les deux scénarios, à flux de trésorerie identiques",
        columns: ["Scénario", "Affectation des fonds", "Durée du prêt", "Patrimoine à l'échéance"],
        rows: [
          [
            "Rembourser",
            `${eur(r.rembourse)} sur le capital${r.indemnite > 0 ? `, + ${eur(r.indemnite)} d'indemnité` : ""}`,
            `${Math.round((r.moisApres / 12) * 10) / 10} ans`,
            eur(r.patrimoineRembourser),
          ],
          [
            "Placer",
            `${eur(somme)} investis à ${pct(rendementBrut * 100)}`,
            `${anneesRestantes} ans`,
            eur(r.patrimoinePlacer),
          ],
        ],
        total: [r.meilleur === "placer" ? "Placer l'emporte" : "Rembourser l'emporte", "", "", eur(r.ecart)],
      },
    ],
    notes: [
      `Comparaison à patrimoine net, à l'échéance initiale du prêt (${anneesRestantes} ans). Dans les deux scénarios, la mensualité de ${eur(m)} continue d'être payée jusqu'à l'extinction du prêt ; celles libérées par un remboursement anticipé sont replacées au même rendement.`,
      `Fiscalité de sortie retenue : ${taux > 0 ? pct(taux * 100) : "aucune"} sur les seuls gains, appliquée au terme.`,
      "Indemnité de remboursement anticipé plafonnée par la loi au plus petit de six mois d'intérêts et de 3 % du capital remboursé (art. R. 313-25 du code de la consommation).",
      "Hors effet de levier fiscal d'un crédit locatif : sur un bien loué, les intérêts sont déductibles des revenus fonciers, ce qui abaisse le coût réel du crédit et pousse l'arbitrage vers le placement.",
      "Le gain d'un placement est une hypothèse ; celui d'un remboursement est acquis. À écart faible, la certitude vaut mieux que quelques points de base.",
    ],
    refs: ["Art. R. 313-25 code de la consommation"],
  };
}

const def: SimulateurDef = {
  id: "rembourser-ou-placer",
  title: "Rembourser son crédit ou placer ?",
  description:
    "Arbitrage entre un remboursement anticipé et un placement, à flux de trésorerie identiques : patrimoine à l'échéance, intérêts évités, indemnité et rendement net qui fait basculer la décision.",
  category: "immobilier",
  aliases: [
    "rembourser ou placer",
    "remboursement anticipé",
    "rembourser par anticipation",
    "solder son crédit",
    "faut-il rembourser son prêt",
    "placer ou rembourser",
    "IRA",
    "indemnité de remboursement anticipé",
    "que faire d'une prime",
    "que faire d'un héritage",
  ],
  related: ["credit-immobilier", "comparateur-enveloppes", "epargne-capitalisation"],
  fields: [
    { key: "capital_restant", label: "Capital restant dû", type: "eur", default: 180_000, min: 0 },
    { key: "taux_credit", semantic: "taux_credit_pct", label: "Taux du crédit", type: "pct", default: 3.5, help: "Hors assurance." },
    { key: "annees_restantes", label: "Années restantes", type: "int", default: 15, min: 1, max: 30 },
    { key: "somme", label: "Somme disponible", type: "eur", default: 50_000, min: 0, help: "Prime, héritage, cession : ce qu'il s'agit d'affecter." },
    {
      key: "rendement",
      semantic: "rendement_annuel_pct",
      label: "Rendement annuel espéré du placement",
      type: "pct",
      default: 5,
      help: "Brut, avant fiscalité de sortie.",
    },
    {
      key: "enveloppe",
      label: "Enveloppe de placement",
      type: "enum",
      default: "av",
      options: [
        { value: "av", label: "Assurance-vie de plus de 8 ans" },
        { value: "pea", label: "PEA de plus de 5 ans" },
        { value: "cto", label: "Compte-titres (PFU)" },
        { value: "net", label: "Rendement déjà net d'impôt" },
      ],
      help: "Commande la fiscalité de sortie appliquée aux gains.",
    },
    {
      key: "indemnite",
      label: "Indemnité de remboursement anticipé",
      type: "enum",
      default: "oui",
      required: false,
      options: [
        { value: "oui", label: "Due (cas général)" },
        { value: "non", label: "Non due (mutation, décès, clause du contrat)" },
      ],
    },
  ],
  compute,
};

export default def;
