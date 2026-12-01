// Comparateur d'enveloppes : à performance et effort d'épargne identiques, ce
// que le client TOUCHE NET après la fiscalité de sortie selon l'enveloppe
// (assurance-vie > 8 ans, PEA > 5 ans, compte-titres, livret A). Outil de
// pédagogie d'orientation en découverte. Le PER, dont la fiscalité d'entrée
// change la base, a son simulateur dédié. 100 % déterministe.

import type { SimulateurDef, CalcValues, CalcDiagnostic } from "../types";
import { eur, pct, num, bool } from "../types";
import {
  PFU_IR, PFU_TOTAL, PS_TAUX_MAINTENU, PS_TAUX_MOBILIER,
  AV_TAUX_IR_APRES_8ANS, AV_ABATTEMENT_RACHAT_SEUL, AV_ABATTEMENT_RACHAT_COUPLE,
  fractionTauxReduitAv,
} from "../fiscal";
import { projeter } from "./epargne-capitalisation";

/** Plafond de versements cumulés du PEA (hors gains). */
const PLAFOND_PEA = 150_000;
/** Plafond de dépôt du Livret A (hors intérêts capitalisés). */
const PLAFOND_LIVRET_A = 22_950;

export interface EnveloppeNet {
  enveloppe: string;
  brut: number;
  impot: number;
  net: number;
  /** false si les versements simulés dépassent le plafond réglementaire de
   *  l'enveloppe : le chiffre reste affiché (comparaison pédagogique), mais
   *  l'enveloppe n'est jamais retenue comme « meilleure » — un CGP ne peut
   *  pas matériellement y loger cette somme. */
  eligible: boolean;
}

/**
 * Net après fiscalité de sortie pour chaque enveloppe, à performance égale.
 *
 * Régime préférentiel appliqué SEULEMENT si l'horizon le permet (AV : 8 ans,
 * abattement + IR réduit à 7,5 % sous 150 000 € de primes versées, 12,8 %
 * au-delà ; PEA : 5 ans, PS seuls). Un retrait avant l'échéance retombe sur
 * le PFU plein — c'est la fiscalité réelle d'une sortie anticipée, pas un cas
 * exotique : un horizon de simulation court y expose directement.
 */
export function comparerEnveloppes(params: {
  capitalInitial: number;
  versementMensuel: number;
  horizon: number;
  rendement: number; // fraction, brut (AV/PEA/CTO)
  tauxLivret: number; // fraction
  couple: boolean;
}): EnveloppeNet[] {
  const { capitalInitial, versementMensuel, horizon, rendement, tauxLivret, couple } = params;

  const risque = projeter(capitalInitial, versementMensuel, horizon, rendement, 0, 0);
  const brut = risque.capitalFinal;
  // Une performance négative ne doit générer ni impôt (pas de gain à taxer)
  // ni crédit d'impôt (ce comparateur ne modélise pas l'imputation de moins-
  // values sur d'autres revenus) : le net ne peut jamais dépasser le brut.
  const gains = Math.max(0, risque.interets);

  const livret = projeter(capitalInitial, versementMensuel, horizon, tauxLivret, 0, 0);

  const totalVerse = capitalInitial + versementMensuel * 12 * horizon;

  // Assurance-vie : au-delà de 150 000 € de primes, le taux réduit ne bascule
  // pas — il SE PARTAGE au prorata (cf. `fractionTauxReduitAv`). L'abattement
  // s'impute d'abord sur la fraction à 7,5 %, comme dans le simulateur de
  // rachat : les deux écrans doivent donner le même chiffre sur le même dossier.
  const av8ans = horizon >= 8;
  const abattementAv = av8ans ? (couple ? AV_ABATTEMENT_RACHAT_COUPLE : AV_ABATTEMENT_RACHAT_SEUL) : 0;
  const fractionReduite = av8ans ? fractionTauxReduitAv(totalVerse) : 0;
  const gainReduitAv = gains * fractionReduite;
  const gainPleinAv = gains - gainReduitAv;
  const abattReduitAv = Math.min(abattementAv, gainReduitAv);
  const abattPleinAv = Math.min(abattementAv - abattReduitAv, gainPleinAv);
  // 🛑 L'assurance-vie est nommément EXCLUE de la hausse de CSG de 2026 : ses
  // produits restent à 17,2 % quand le PEA et le compte-titres passent à
  // 18,6 %. Ces 1,4 point d'écart sont désormais un argument de comparaison à
  // part entière, et ce comparateur ne pouvait pas continuer à appliquer le
  // même taux aux quatre enveloppes.
  const impotAv =
    (gainReduitAv - abattReduitAv) * AV_TAUX_IR_APRES_8ANS +
    (gainPleinAv - abattPleinAv) * PFU_IR +
    gains * PS_TAUX_MAINTENU;

  const pea5ans = horizon >= 5;
  // Avant 5 ans, un retrait clôture le PEA : le gain retombe sur le régime de
  // droit commun (PFU), comme un compte-titres — approximation assumée
  // (notes ci-dessous), la fiscalité exacte d'un retrait anticipé ayant varié
  // selon la date des versements pour les plans ouverts avant 2018.
  const impotPea = pea5ans ? gains * PS_TAUX_MOBILIER : gains * PFU_TOTAL;

  const impotCto = gains * PFU_TOTAL;

  return [
    {
      enveloppe: av8ans ? "Assurance-vie (> 8 ans)" : "Assurance-vie (< 8 ans)",
      brut, impot: impotAv, net: brut - impotAv, eligible: true,
    },
    {
      enveloppe: pea5ans ? "PEA (> 5 ans)" : "PEA (< 5 ans, clôturé)",
      brut, impot: impotPea, net: brut - impotPea, eligible: totalVerse <= PLAFOND_PEA,
    },
    { enveloppe: "Compte-titres", brut, impot: impotCto, net: brut - impotCto, eligible: true },
    {
      enveloppe: "Livret A",
      brut: livret.capitalFinal, impot: 0, net: livret.capitalFinal,
      eligible: totalVerse <= PLAFOND_LIVRET_A,
    },
  ];
}

function compute(v: CalcValues) {
  const capitalInitial = num(v, "capital_initial");
  const versementMensuel = num(v, "versement_mensuel");
  const horizon = num(v, "horizon");
  const rendement = num(v, "rendement") / 100;
  const tauxLivret = num(v, "taux_livret") / 100;
  const couple = bool(v, "couple");

  const rows = comparerEnveloppes({ capitalInitial, versementMensuel, horizon, rendement, tauxLivret, couple });
  // Le classement ne porte QUE sur les enveloppes où les versements simulés
  // tiennent sous le plafond réglementaire — sans quoi le CGP verrait « PEA »
  // désigné meilleure enveloppe pour une somme qu'il ne peut pas y loger.
  const eligibles = rows.filter((r) => r.eligible);
  const meilleur = eligibles.reduce((a, b) => (b.net > a.net ? b : a));

  const cto = rows.find((r) => r.enveloppe === "Compte-titres");
  const pire = eligibles.reduce((a, b) => (b.net < a.net ? b : a));
  const ecartCto = meilleur.net - (cto?.net ?? 0);
  const ecartMax = meilleur.net - pire.net;
  const totalVerse = capitalInitial + versementMensuel * 12 * horizon;
  const gainsMeilleur = meilleur.brut - totalVerse;
  const tauxImpotMeilleur = gainsMeilleur > 0 ? (meilleur.impot / gainsMeilleur) * 100 : 0;

  const diagnostics: CalcDiagnostic[] = [
    {
      label: `${meilleur.enveloppe} l'emporte de ${eur(ecartMax)}.`,
      detail: `${eur(meilleur.net)} nets contre ${eur(pire.net)} pour ${pire.enveloppe}, à effort d'épargne et performance identiques. L'écart ne vient que de la fiscalité de sortie.`,
      tone: "ok",
    },
  ];

  if (ecartCto > 0) {
    diagnostics.push({
      label: `${eur(ecartCto)} de plus que le compte-titres.`,
      detail: `Le PFU de 31,4 % sur un compte-titres coûte ${eur((cto?.impot ?? 0) - meilleur.impot)} de plus qu'ici. C'est l'argument chiffré pour loger l'épargne dans une enveloppe dédiée.`,
      tone: "ok",
    });
  }

  if (gainsMeilleur > 0) {
    diagnostics.push({
      label: `${pct(tauxImpotMeilleur)} des gains partent en impôt.`,
      detail: `${eur(gainsMeilleur)} de plus-value produits, ${eur(meilleur.impot)} prélevés à la sortie. Les frais de gestion, non modélisés ici, s'ajoutent à ce coût et pèsent souvent davantage.`,
      tone: tauxImpotMeilleur > 25 ? "warn" : "ok",
    });
  }

  const livret = rows.find((r) => r.enveloppe === "Livret A");
  if (livret?.eligible && meilleur.net > livret.net) {
    diagnostics.push({
      label: `Le livret A laisse ${eur(meilleur.net - livret.net)} sur la table.`,
      detail: `Sa sécurité et sa liquidité se paient : ${eur(livret.net)} contre ${eur(meilleur.net)}. Il garde son rôle d'épargne de précaution, pas de placement long.`,
      tone: "warn",
    });
  }

  // Enveloppes écartées du classement faute de pouvoir matériellement
  // recevoir les versements simulés — un avertissement PAR enveloppe
  // concernée, jamais un simple aparté qui laisserait le chiffre affiché
  // passer pour atteignable.
  for (const r of rows) {
    if (r.eligible) continue;
    const plafond = r.enveloppe.startsWith("PEA") ? PLAFOND_PEA : PLAFOND_LIVRET_A;
    diagnostics.push({
      label: `${r.enveloppe} : plafond de versement dépassé, exclu du classement.`,
      detail: `${eur(totalVerse)} de versements cumulés pour un plafond de ${eur(plafond)}. Le chiffre affiché dans le tableau ci-dessous suppose que tout y tiendrait, ce qui est irréaliste au-delà du plafond ; le surplus devrait être logé ailleurs.`,
      // `warn` et non `bad` : un plafond réglementaire dépassé est une limite
      // structurelle de l'enveloppe, pas une faute de saisie ni un risque de
      // perte. Le livret A (22 950 €) passe sous ce seuil dès qu'on simule une
      // épargne sérieuse — en faire un signal rouge sur presque chaque
      // simulation userait le rouge des vrais dangers.
      tone: "warn",
    });
  }

  return {
    kpis: [
      {
        label: "Meilleure enveloppe",
        value: meilleur.enveloppe,
        tone: "ok" as const,
      },
      {
        label: "Net à terme",
        value: eur(meilleur.net),
      },
      {
        label: "Écart avec le compte-titres",
        value: eur(ecartCto),
        tone: ecartCto > 0 ? ("ok" as const) : undefined,
      },
      {
        label: "Total versé",
        value: eur(totalVerse),
      },
      {
        label: "Plus-value produite",
        value: eur(gainsMeilleur),
        tone: "ok" as const,
      },
      {
        label: "Fiscalité de sortie",
        value: pct(tauxImpotMeilleur),
        tone: tauxImpotMeilleur > 25 ? ("warn" as const) : ("ok" as const),
      },
    ],
    diagnostics,
    charts: [
      {
        type: "bar" as const,
        title: "Capital net après fiscalité de sortie",
        items: rows.map((r) => ({ label: r.enveloppe, value: r.net })),
      },
      {
        type: "progress" as const,
        title: "Impôt prélevé à la sortie, par enveloppe",
        items: rows.map((r) => ({ label: r.enveloppe, value: r.impot })),
      },
    ],
    tables: [
      {
        title: "Détail par enveloppe",
        columns: ["Enveloppe", "Capital brut", "Impôt à la sortie", "Net perçu", "Écart"],
        rows: rows.map((r) => [
          r.eligible ? r.enveloppe : `${r.enveloppe} (plafond dépassé)`,
          eur(r.brut),
          eur(r.impot),
          eur(r.net),
          // Pas de cadratin dans l'UI (design.md) : la meilleure ligne se nomme,
          // elle ne se signale pas par un tiret. Une ligne inéligible n'entre
          // jamais en concurrence avec la meilleure — elle le dit plutôt que
          // d'afficher un écart qui suggérerait une vraie alternative.
          !r.eligible
            ? "Non atteignable"
            : r.net === meilleur.net
              ? "Référence"
              : `− ${eur(meilleur.net - r.net)}`,
        ]),
        total: ["Meilleure option (dans la limite des plafonds)", "", "", eur(meilleur.net), meilleur.enveloppe],
      },
    ],
    notes: [
      `À performance égale (${pct(rendement * 100)}/an) et effort d'épargne identique ; le livret A est projeté à son propre taux (${pct(tauxLivret * 100)}).`,
      "Assurance-vie : abattement annuel + IR à 7,5 % (12,8 % sur la fraction excédant 150 000 € de primes) + PS 17,2 %, si le contrat dépasse 8 ans, sinon PFU plein. PEA : PS 18,6 % seuls, si le plan dépasse 5 ans, sinon PFU plein (approximation, la fiscalité exacte d'un retrait anticipé ayant varié selon la date des versements). Compte-titres : PFU 31,4 % dans tous les cas.",
      "Prélèvements sociaux relevés à 18,6 % au 1ᵉʳ janvier 2026 pour le PEA et le compte-titres ; l'assurance-vie en est exclue et reste à 17,2 %. Cet écart de 1,4 point s'ajoute à l'avantage d'ancienneté du contrat.",
      "Plafonds de versement à respecter : PEA 150 000 €, livret A 22 950 €. Au-delà, l'enveloppe est exclue du classement (chiffre affiché à titre indicatif seulement). Frais de gestion (plus élevés en assurance-vie) non modélisés ici.",
      "Le PER, dont la déduction à l'entrée change la donne, dispose de son propre simulateur.",
    ],
    refs: ["Art. 125-0 A, 150-0 A, 157 CGI"],
  };
}

const def: SimulateurDef = {
  id: "comparateur-enveloppes",
  title: "Comparateur d'enveloppes",
  description:
    "À performance et effort d'épargne identiques, le capital net après fiscalité de sortie selon l'enveloppe : assurance-vie, PEA, compte-titres, livret A.",
  category: "epargne",
  aliases: ["assurance vie ou PEA", "quelle enveloppe choisir", "dans quelle enveloppe", 
    "comparateur d'enveloppes",
    "AV ou PEA",
    "PEA ou compte-titres",
    "quelle enveloppe",
    "assurance-vie vs PEA",
    "où placer",
    "fiscalité comparée enveloppes",
  ],
  related: ["per-economie-impot", "epargne-capitalisation"],
  fields: [
    { key: "capital_initial", label: "Capital initial", type: "eur", default: 100_000, min: 0, semantic: "capital_initial" },
    { key: "versement_mensuel", label: "Versement mensuel", type: "eur", default: 0, min: 0, required: false, semantic: "versement_mensuel" },
    { key: "horizon", label: "Horizon (années)", type: "int", default: 10, min: 1, max: 40, semantic: "horizon_annees" },
    {
      key: "rendement",
      semantic: "rendement_annuel_pct",
      label: "Rendement annuel espéré",
      type: "pct",
      default: 4,
      help: "Hypothèse commune aux enveloppes de risque (AV/PEA/CTO).",
    },
    {
      key: "taux_livret",
      label: "Taux du livret A",
      type: "pct",
      // 1,70 % depuis le 1ᵉʳ août 2026. Un défaut périmé donnerait au livret A une
      // avance qu'il n'a pas, alors que c'est justement l'enveloppe qu'il sert à
      // écarter.
      // Taux révisé tous les six mois — à revérifier chaque 1ᵉʳ février et août.
      default: 1.7,
      required: false,
      help: "Taux réglementé, exonéré d'impôt. 1,70 % depuis le 1ᵉʳ août 2026.",
    },
    {
      key: "couple",
      semantic: "couple",
      label: "Couple (marié / pacsé)",
      type: "bool",
      default: false,
      help: "Abattement d'assurance-vie porté à 9 200 €.",
    },
  ],
  compute,
};

export default def;
