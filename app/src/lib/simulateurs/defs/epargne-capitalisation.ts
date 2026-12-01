// Épargne & capitalisation : projection d'un capital avec versements programmés
// et intérêts composés. Le simulateur « langage commun » du conseil — il
// matérialise la puissance du temps et de l'effort d'épargne. 100 % déterministe.
//
// Capitalisation mensuelle sur un rendement annuel NET de frais. Taux mensuel
// effectif : (1 + r)^(1/12) − 1, cohérent avec un « rendement annuel ». La
// fiscalité n'est PAS appliquée ici (dépend de l'enveloppe) — c'est le rôle des
// simulateurs AV/PER dédiés.

import type { SimulateurDef, CalcValues, CalcDiagnostic, CalcChart } from "../types";
import { eur, pct, num } from "../types";
import { scenarios } from "../scenarios";

interface Projection {
  /** Capital brut (versements + intérêts) en fin de chaque année, année 0 incluse. */
  capitalParAn: number[];
  /** Versements cumulés (initial + programmés) en fin de chaque année. */
  versementsParAn: number[];
  capitalFinal: number;
  totalVerse: number;
  interets: number;
  /** Capital final en euros constants (pouvoir d'achat), déflaté de l'inflation. */
  capitalReel: number;
}

/** Projette la capitalisation mois par mois, agrégée par année. */
export function projeter(
  capitalInitial: number,
  versementMensuel: number,
  dureeAnnees: number,
  rendementAnnuel: number, // fraction
  fraisAnnuels: number, // fraction
  inflation: number, // fraction
): Projection {
  const annees = Math.max(0, Math.round(dureeAnnees));
  const rNet = rendementAnnuel - fraisAnnuels;
  const rMensuel = Math.pow(1 + rNet, 1 / 12) - 1;

  const capitalParAn: number[] = [capitalInitial];
  const versementsParAn: number[] = [capitalInitial];
  let capital = capitalInitial;
  let verse = capitalInitial;

  for (let an = 1; an <= annees; an++) {
    for (let m = 0; m < 12; m++) {
      capital = capital * (1 + rMensuel) + versementMensuel;
      verse += versementMensuel;
    }
    capitalParAn.push(capital);
    versementsParAn.push(verse);
  }

  const deflateur = Math.pow(1 + inflation, annees);
  return {
    capitalParAn,
    versementsParAn,
    capitalFinal: capital,
    totalVerse: verse,
    interets: capital - verse,
    capitalReel: inflation > 0 ? capital / deflateur : capital,
  };
}

function compute(v: CalcValues) {
  const capitalInitial = num(v, "capital_initial");
  const versementMensuel = num(v, "versement_mensuel");
  const dureeAnnees = num(v, "duree");
  const rendement = num(v, "rendement") / 100;
  const frais = num(v, "frais") / 100;
  const inflation = num(v, "inflation") / 100;

  const volatilite = num(v, "volatilite") / 100;

  const p = projeter(capitalInitial, versementMensuel, dureeAnnees, rendement, frais, inflation);
  const annees = p.capitalParAn.length - 1;

  // Trois trajectoires nommées, dérivées de la volatilité saisie. Aucun tirage
  // aléatoire : le même dossier rend deux fois le même document, et le
  // conseiller peut défendre chaque chiffre.
  const jeux = scenarios(rendement, volatilite, annees);
  const projections = jeux.map((s) => ({
    ...s,
    projection: projeter(capitalInitial, versementMensuel, dureeAnnees, s.rendement, frais, inflation),
  }));
  const bas = projections[0];
  const haut = projections[2];
  const avecFourchette = volatilite > 0 && annees > 0 && haut.projection.capitalFinal > bas.projection.capitalFinal;
  // Abscisses nues : l'unité est dite une fois, dans le titre du graphique.
  const xLabels = p.capitalParAn.map((_, i) => String(i));


  const notes = [
    `Capitalisation mensuelle à ${pct(rendement * 100)} de rendement annuel${frais > 0 ? `, net de ${pct(frais * 100)} de frais` : ""}.`,
    "Projection hors fiscalité : l'imposition dépend de l'enveloppe (assurance-vie, PER, PEA, compte-titres).",
  ];
  if (inflation > 0) {
    notes.push(
      `Valeur réelle calculée avec une inflation de ${pct(inflation * 100)}/an.`,
    );
  }
  if (avecFourchette) {
    notes.push(
      `Scénarios de marché : chacun applique un rendement annuel CONSTANT sur toute la période, soit ${pct(bas.rendement * 100)} pour le défavorable, ${pct(haut.rendement * 100)} pour le favorable. Ce sont les déciles qu'une volatilité de ${pct(volatilite * 100)} justifie sur ${annees} ans, pas les quantiles exacts de la valeur finale d'un plan à versements programmés.`,
      "Aucun tirage aléatoire : le même dossier produit toujours le même document, et chaque chiffre se redémontre devant le client.",
    );
  }

  // Ce que le CGP veut pouvoir dire : quelle part du capital final le client a
  // versée, et quelle part le temps a produite.
  const partInterets = p.capitalFinal > 0 ? (p.interets / p.capitalFinal) * 100 : 0;
  const multiple = p.totalVerse > 0 ? p.capitalFinal / p.totalVerse : 0;
  const perteInflation = inflation > 0 ? p.capitalFinal - p.capitalReel : 0;
  // Coût des frais : la même projection sans frais, pour chiffrer ce qu'ils prennent.
  const sansFrais = projeter(capitalInitial, versementMensuel, dureeAnnees, rendement, 0, inflation);
  const coutFrais = sansFrais.capitalFinal - p.capitalFinal;

  const diagnostics: CalcDiagnostic[] = [];

  if (p.interets > 0) {
    diagnostics.push({
      label:
        partInterets > 50
          ? "Les intérêts dépassent les versements."
          : "Les intérêts composés travaillent.",
      detail: `${eur(p.interets)} produits pour ${eur(p.totalVerse)} versés, soit ${pct(partInterets)} du capital final. Chaque euro versé en devient ${multiple.toLocaleString("fr-FR", { maximumFractionDigits: 2 })}.`,
      tone: "ok",
    });
  }

  if (coutFrais > 0) {
    diagnostics.push({
      label: `Les frais coûtent ${eur(coutFrais)} sur la période.`,
      detail: `${pct(frais * 100)} par an prélevés sur l'encours amputent le capital final de ${pct((coutFrais / sansFrais.capitalFinal) * 100)}. C'est le premier levier de négociation d'enveloppe.`,
      tone: coutFrais / sansFrais.capitalFinal > 0.15 ? "warn" : "ok",
    });
  }

  if (perteInflation > 0) {
    diagnostics.push({
      label: `L'inflation retire ${eur(perteInflation)} de pouvoir d'achat.`,
      detail: `Les ${eur(p.capitalFinal)} projetés vaudront ${eur(p.capitalReel)} d'aujourd'hui. C'est ce montant réel qu'il faut confronter au projet du client.`,
      tone: "warn",
    });
  }

  if (avecFourchette) {
    const ecart = haut.projection.capitalFinal - bas.projection.capitalFinal;
    diagnostics.push({
      label: `Le capital final tient entre ${eur(bas.projection.capitalFinal)} et ${eur(haut.projection.capitalFinal)}.`,
      detail: `À ${pct(volatilite * 100)} de volatilité, huit scénarios de marché sur dix aboutissent dans cette fourchette, large de ${eur(ecart)}. Le chiffre central n'est pas une promesse : c'est le milieu d'un intervalle que le client doit voir avant de s'engager.`,
      tone: bas.projection.capitalFinal < p.totalVerse ? "bad" : "warn",
    });
    if (bas.projection.capitalFinal < p.totalVerse) {
      diagnostics.push({
        label: "Le scénario défavorable ne rend pas les versements.",
        detail: `${eur(bas.projection.capitalFinal)} récupérés pour ${eur(p.totalVerse)} versés. Sur cet horizon et à ce niveau de risque, une perte en capital reste possible : c'est le point à faire signer, pas à faire lire.`,
        tone: "bad",
      });
    }
    if (annees >= 15) {
      diagnostics.push({
        label: "Le temps resserre la fourchette.",
        detail: `La dispersion du rendement annualisé décroît comme la racine du nombre d'années : sur ${annees} ans, elle est déjà divisée par ${Math.round(Math.sqrt(annees) * 10) / 10} par rapport à une seule année. C'est l'argument chiffré pour tenir un horizon long.`,
        tone: "ok",
      });
    }
  }

  if (versementMensuel > 0 && annees > 0) {
    diagnostics.push({
      label: "L'effort d'épargne est régulier.",
      detail: `${eur(versementMensuel)} par mois pendant ${annees} ans, soit ${eur(versementMensuel * 12)} par an. Un versement programmé lisse les points d'entrée et évite d'avoir à choisir le moment.`,
      tone: "ok",
    });
  }

  // Repères de durée : le capital atteint à mi-parcours montre à quel point la
  // capitalisation se joue sur les dernières années.
  const jalons = [5, 10, 15, 20, 25, 30].filter((a) => a < annees);

  return {
    kpis: [
      {
        label: "Capital projeté",
        value: eur(p.capitalFinal),
      },
      {
        label: "Total versé",
        value: eur(p.totalVerse),
},
      {
        label: "Intérêts cumulés",
        value: eur(p.interets),
        tone: "ok" as const,
      },
      {
        label: "Multiplicateur",
        value: `× ${multiple.toLocaleString("fr-FR", { maximumFractionDigits: 2 })}`,
      },
      ...(inflation > 0
        ? [{
            label: "Valeur réelle (aujourd'hui)",
            value: eur(p.capitalReel),
            tone: "warn" as const,
          }]
        : []),
      ...(coutFrais > 0
        ? [{
            label: "Coût des frais",
            value: eur(coutFrais),
            tone: "warn" as const,
          }]
        : []),
      ...(avecFourchette
        ? [
            {
              label: "Scénario défavorable",
              value: eur(bas.projection.capitalFinal),
              tone: bas.projection.capitalFinal < p.totalVerse ? ("bad" as const) : ("warn" as const),
            },
            {
              label: "Scénario favorable",
              value: eur(haut.projection.capitalFinal),
              tone: "ok" as const,
            },
          ]
        : []),
    ],
    diagnostics,
    charts: [
      // Aire EMPILÉE plutôt que deux courbes : la bande des intérêts se lit à
      // son épaisseur, année par année, là où il fallait mesurer à l'œil
      // l'écart entre « capital projeté » et « versements cumulés ». C'est la
      // démonstration des intérêts composés, et c'est le sujet du simulateur.
      //
      // Les séries portent leur CONTRIBUTION propre, jamais un cumul : la pile
      // les additionne, et une série déjà cumulée doublerait la hauteur.
      {
        type: "area" as const,
        title: `Projection du capital sur ${annees} ans`,
        xLabels,
        series: [
          { name: "Versements cumulés", points: p.versementsParAn },
          {
            name: "Intérêts produits",
            points: p.capitalParAn.map((c, i) => Math.max(0, c - p.versementsParAn[i])),
          },
          ...(inflation > 0
            ? [{
                // Ce que le capital vaudra vraiment : le repère qui manquait,
                // et le seul chiffre qui se confronte au projet du client.
                name: "Valeur en euros d'aujourd'hui",
                points: p.capitalParAn.map((c, i) => c / Math.pow(1 + inflation, i)),
                reference: true,
              }]
            : []),
        ],
      },
      // La fourchette de marché, quand une volatilité est posée. Le scénario
      // central reste la seule trajectoire pleine ; les deux bornes sont des
      // REPÈRES en pointillé, pour qu'aucune ne se lise comme une prévision.
      ...(avecFourchette
        ? [{
            type: "line" as const,
            title: `Fourchette de marché à ${pct(volatilite * 100)} de volatilité`,
            xLabels,
            series: [
              { name: "Scénario central", points: p.capitalParAn },
              { name: "Défavorable", points: bas.projection.capitalParAn, reference: true },
              { name: "Favorable", points: haut.projection.capitalParAn, reference: true },
            ],
          } satisfies CalcChart]
        : []),
      {
        type: "donut" as const,
        title: "Origine du capital final",
        items: [
          { label: "Versements", value: p.totalVerse },
          { label: "Intérêts", value: Math.max(0, p.interets) },
        ].filter((i) => i.value > 0),
      },
    ],
    tables: [
      ...(avecFourchette
        ? [{
            title: "Les trois scénarios de marché",
            columns: ["Scénario", "Rendement annuel retenu", "Capital final", "Écart au central"],
            rows: projections.map((s) => [
              s.nom,
              pct(s.rendement * 100),
              eur(s.projection.capitalFinal),
              s.nom === "Central"
                ? "Référence"
                : `${s.projection.capitalFinal >= p.capitalFinal ? "+ " : "− "}${eur(Math.abs(s.projection.capitalFinal - p.capitalFinal))}`,
            ]),
            total: ["Amplitude de la fourchette", "", eur(haut.projection.capitalFinal - bas.projection.capitalFinal), ""],
          }]
        : []),
      ...(jalons.length > 0
        ? [{
            title: "Capital atteint aux jalons",
            columns: ["Échéance", "Versé", "Capital", "Dont intérêts"],
            rows: jalons.map((a) => [
              `${a} ans`,
              eur(p.versementsParAn[a]),
              eur(p.capitalParAn[a]),
              eur(p.capitalParAn[a] - p.versementsParAn[a]),
            ]),
            total: [`${annees} ans`, eur(p.totalVerse), eur(p.capitalFinal), eur(p.interets)],
          }]
        : []),
    ],
    notes,
  };
}

const def: SimulateurDef = {
  id: "epargne-capitalisation",
  title: "Épargne et capitalisation",
  description:
    "Projette un capital avec versements programmés et intérêts composés : capital atteint, effort d'épargne, part des intérêts, valeur réelle après inflation.",
  category: "epargne",
  aliases: ["combien rapporte", "combien épargner", "épargner par mois", "quel capital", "capital dans", "versement mensuel", "placés à", 
    "épargne",
    "capitalisation",
    "intérêts composés",
    "versements programmés",
    "combien dans 20 ans",
    "placement mensuel",
    "effort d'épargne",
    "projection de capital",
  ],
  related: ["comparateur-enveloppes", "retraite-deficit"],
  fields: [
    { key: "capital_initial", label: "Capital initial", type: "eur", default: 100_000, min: 0, semantic: "capital_initial" },
    {
      key: "versement_mensuel", default: 0,
      semantic: "versement_mensuel",
      label: "Versement mensuel",
      type: "eur",
      min: 0,
      help: "0 si versement unique.",
    },
    { key: "duree", label: "Durée (années)", type: "int", default: 10, min: 1, max: 60, semantic: "horizon_annees" },
    {
      key: "rendement",
      semantic: "rendement_annuel_pct",
      label: "Rendement annuel espéré",
      type: "pct",
      default: 4,
      help: "Avant frais.",
    },
    {
      key: "frais",
      semantic: "frais_annuels_pct",
      label: "Frais annuels",
      type: "pct",
      default: 0,
      required: false,
      help: "Déduits du rendement.",
    },
    {
      key: "inflation",
      label: "Inflation",
      type: "pct",
      default: 2,
      required: false,
    },
    {
      key: "volatilite",
      label: "Volatilité annuelle",
      type: "pct",
      default: 0,
      min: 0,
      max: 60,
      required: false,
      help: "Ouvre une fourchette de scénarios autour du rendement espéré. Ordres de grandeur : 4 % prudent, 9 % équilibré, 15 % dynamique. À 0, projection à rendement unique.",
    },
  ],
  compute,
};

export default def;
