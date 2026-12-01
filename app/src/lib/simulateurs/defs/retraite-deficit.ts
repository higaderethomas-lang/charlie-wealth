// Retraite — déficit de revenus. Le simulateur le plus « décisionnel » : il
// chiffre l'écart entre le revenu souhaité à la retraite et la pension estimée,
// le capital nécessaire pour le combler, et l'effort d'épargne requis. Déclencheur
// n°1 de souscription PER/AV. 100 % déterministe.

import type { SimulateurDef, CalcValues, CalcDiagnostic } from "../types";
import { eur, pct, num } from "../types";
import { projeter } from "./epargne-capitalisation";
import { scenarios } from "../scenarios";

/**
 * Capital nécessaire au départ pour servir `deficitAnnuel` pendant `dureeRetraite`
 * années — valeur actuelle d'une rente, le capital continuant à être placé au
 * `tauxDecumul` durant la retraite.
 *
 * `inflation` : un retraité qui prélève 2 100 € par mois en veut toujours autant
 * en pouvoir d'achat vingt ans plus tard. Le prélèvement doit donc croître avec
 * les prix, ce qui revient à actualiser au taux RÉEL (1+r)/(1+i) − 1. Le calcul
 * l'ignorait et retenait un prélèvement figé en euros courants : sur vingt-cinq
 * ans à 2 % d'inflation, le capital nécessaire était sous-estimé d'environ un
 * quart, et le plan d'épargne bâti dessus l'était d'autant.
 */
export function capitalNecessaire(
  deficitAnnuel: number,
  dureeRetraite: number,
  tauxDecumul: number,
  inflation = 0,
): number {
  if (deficitAnnuel <= 0 || dureeRetraite <= 0) return 0;
  const tauxReel = (1 + tauxDecumul) / (1 + inflation) - 1;
  // Taux réel nul ou négatif (le placement ne suit plus les prix) : le capital
  // doit couvrir la somme des prélèvements, sans effet d'actualisation.
  if (Math.abs(tauxReel) < 1e-9) return deficitAnnuel * dureeRetraite;
  return deficitAnnuel * ((1 - Math.pow(1 + tauxReel, -dureeRetraite)) / tauxReel);
}

/**
 * Versement mensuel requis pour atteindre `cible` en `dureeAnnees` à partir de
 * `capitalActuel`, capitalisé mensuellement au `rendement` annuel. 0 si la cible
 * est déjà atteinte par le seul capital existant.
 */
export function effortMensuelRequis(
  cible: number,
  capitalActuel: number,
  dureeAnnees: number,
  rendement: number,
): number {
  if (dureeAnnees <= 0) return 0;
  const im = Math.pow(1 + rendement, 1 / 12) - 1;
  const n = dureeAnnees * 12;
  const facteurCapital = Math.pow(1 + im, n);
  const dejaProjete = capitalActuel * facteurCapital;
  const reste = cible - dejaProjete;
  if (reste <= 0) return 0;
  if (im <= 0) return reste / n;
  return (reste * im) / (facteurCapital - 1);
}

/**
 * Rente mensuelle qu'un capital sert pendant `dureeRetraite` au `tauxDecumul`.
 *
 * Avec une `inflation`, c'est la PREMIÈRE mensualité d'une rente indexée : elle
 * est plus faible qu'une rente figée, mais elle garde sa valeur jusqu'au bout.
 * Elle se compare ainsi au déficit de la même année, ce que ne permettait pas
 * une rente constante confrontée à un besoin qui, lui, augmentait.
 */
export function renteMensuelle(
  capital: number,
  dureeRetraite: number,
  tauxDecumul: number,
  inflation = 0,
): number {
  if (capital <= 0 || dureeRetraite <= 0) return 0;
  const tauxReel = (1 + tauxDecumul) / (1 + inflation) - 1;
  if (Math.abs(tauxReel) < 1e-9) return capital / dureeRetraite / 12;
  return (capital * (tauxReel / (1 - Math.pow(1 + tauxReel, -dureeRetraite)))) / 12;
}

function compute(v: CalcValues) {
  const ageActuel = num(v, "age_actuel");
  const ageDepart = num(v, "age_depart");
  const revenuActuel = num(v, "revenu_actuel"); // mensuel net
  const pension = num(v, "pension_estimee"); // mensuel
  const objectif = num(v, "objectif_revenu") || revenuActuel; // mensuel souhaité
  const epargneActuelle = num(v, "epargne_actuelle");
  const effortActuel = num(v, "effort_epargne"); // mensuel
  const rendement = num(v, "rendement") / 100;
  const dureeRetraite = num(v, "duree_retraite");
  const tauxDecumul = num(v, "taux_decumul") / 100;
  const inflation = num(v, "inflation") / 100;

  const dureeEpargne = Math.max(0, ageDepart - ageActuel);
  const deficitMensuel = Math.max(0, objectif - pension);
  const deficitAnnuel = deficitMensuel * 12;

  // Le déficit est saisi en euros d'AUJOURD'HUI. Au départ, dans `dureeEpargne`
  // années, il faudra ce même pouvoir d'achat en euros de cette année-là. On
  // suppose objectif et pension revalorisés au même rythme : leur écart suit
  // donc l'inflation. Sans cette étape, le capital projeté (nominal, lui) était
  // comparé à un besoin exprimé dans une autre monnaie que la sienne.
  const deficitAuDepart = deficitAnnuel * Math.pow(1 + inflation, dureeEpargne);
  const deficitMensuelAuDepart = deficitMensuel * Math.pow(1 + inflation, dureeEpargne);

  const besoin = capitalNecessaire(deficitAuDepart, dureeRetraite, tauxDecumul, inflation);
  const proj = projeter(epargneActuelle, effortActuel, dureeEpargne, rendement, 0, 0);

  // Fourchette de marché sur la phase d'épargne, même méthode que le simulateur
  // de capitalisation : trois rendements constants issus des déciles d'une
  // log-normale, aucun tirage aléatoire. Un plan retraite bâti sur une seule
  // hypothèse de rendement laisse croire à une trajectoire certaine — sur
  // vingt ans, l'écart entre les bornes se compte en centaines de milliers.
  const volatilite = num(v, "volatilite") / 100;
  const jeux = scenarios(rendement, volatilite, dureeEpargne);
  const projBas = projeter(epargneActuelle, effortActuel, dureeEpargne, jeux[0].rendement, 0, 0);
  const projHaut = projeter(epargneActuelle, effortActuel, dureeEpargne, jeux[2].rendement, 0, 0);
  const avecFourchette =
    volatilite > 0 && dureeEpargne > 0 && projHaut.capitalFinal > projBas.capitalFinal;
  const capitalProjete = proj.capitalFinal;
  const ecart = besoin - capitalProjete;
  const effortRequis = effortMensuelRequis(besoin, epargneActuelle, dureeEpargne, rendement);
  const tauxRemplacement = revenuActuel > 0 ? pension / revenuActuel : 0;

  const xLabels = proj.capitalParAn.map((_, i) => `${ageActuel + i} ans`);

  const notes = [
    `Déficit mensuel visé, en euros d'aujourd'hui : ${eur(objectif)} souhaités moins ${eur(pension)} de pension, soit ${eur(deficitMensuel)}.`,
    `Taux de remplacement de la pension seule : ${pct(tauxRemplacement * 100)} du revenu actuel.`,
    inflation > 0
      ? `À ${pct(inflation * 100)} d'inflation, ce déficit représentera ${eur(deficitMensuelAuDepart)} par mois au moment du départ. Le capital nécessaire le sert pendant ${dureeRetraite} ans en maintenant le pouvoir d'achat, le solde restant placé à ${pct(tauxDecumul * 100)}, soit un rendement réel de ${pct(((1 + tauxDecumul) / (1 + inflation) - 1) * 100)}.`
      : `Capital nécessaire au départ pour servir ce déficit pendant ${dureeRetraite} ans (placé à ${pct(tauxDecumul * 100)} durant la retraite), sans indexation sur les prix.`,
    "Objectif et pension supposés revalorisés au même rythme ; leur écart suit donc l'inflation.",
    "Estimation hors fiscalité ; la pension estimée est à confirmer (relevé de carrière / info-retraite.fr).",
    ...(avecFourchette
      ? [`Scénarios de marché : rendements annuels constants de ${pct(jeux[0].rendement * 100)} et ${pct(jeux[2].rendement * 100)}, déciles d'une volatilité de ${pct(volatilite * 100)} sur ${dureeEpargne} ans. Aucun tirage aléatoire.`]
      : []),
  ];
  if (ecart <= 0)
    notes.push("Avec l'effort d'épargne actuel, l'objectif est déjà couvert à l'âge de départ visé.");

  // Ce que la pension couvre déjà, et ce que le capital projeté servirait
  // réellement : les deux chiffres que le client veut entendre.
  const renteProjetee = renteMensuelle(capitalProjete, dureeRetraite, tauxDecumul, inflation);
  // Tout se compare à la date du DÉPART : la pension y sera revalorisée comme
  // le reste, et la rente projetée est déjà exprimée dans cette monnaie.
  const pensionAuDepart = pension * Math.pow(1 + inflation, dureeEpargne);
  const objectifAuDepart = objectif * Math.pow(1 + inflation, dureeEpargne);
  const revenuTotalProjete = pensionAuDepart + renteProjetee;
  const couverture = deficitMensuelAuDepart > 0 ? Math.min(1, renteProjetee / deficitMensuelAuDepart) : 1;
  const effortSupplementaire = Math.max(0, effortRequis - effortActuel);

  const diagnostics: CalcDiagnostic[] = [];

  if (deficitMensuel <= 0) {
    diagnostics.push({
      label: "La pension couvre déjà l'objectif.",
      detail: `${eur(pension)} de pension estimée pour ${eur(objectif)} souhaités. L'épargne constituée viendra en supplément, pas en rattrapage.`,
      tone: "ok",
    });
  } else {
    diagnostics.push({
      label: `La pension ne couvre que ${pct(tauxRemplacement * 100)} du revenu actuel.`,
      detail: `Il manque ${eur(deficitMensuel)} par mois pour tenir l'objectif de ${eur(objectif)}. Sur ${dureeRetraite} ans de retraite, cela représente ${eur(besoin)} de capital à constituer.`,
      tone: tauxRemplacement < 0.5 ? "bad" : "warn",
    });
  }

  if (ecart > 0) {
    diagnostics.push({
      label: `Il manque ${eur(ecart)} au rythme actuel.`,
      detail: effortSupplementaire > 0
        ? `L'effort doit passer de ${eur(effortActuel)} à ${eur(effortRequis)} par mois, soit ${eur(effortSupplementaire)} de plus. Chaque année de report d'un départ en retraite réduit fortement cet écart.`
        : `L'écart se comble en ajustant le rendement visé ou la durée d'épargne (${dureeEpargne} ans restants).`,
      tone: "warn",
    });
  } else {
    diagnostics.push({
      label: "L'objectif est atteint au rythme actuel.",
      detail: `${eur(capitalProjete)} projetés pour ${eur(besoin)} nécessaires, soit ${eur(-ecart)} d'avance. L'effort d'épargne peut être redéployé vers un autre projet.`,
      tone: "ok",
    });
  }

  if (deficitMensuel > 0 && renteProjetee > 0) {
    diagnostics.push({
      label: `Le capital projeté servirait ${eur(renteProjetee)} par mois.`,
      detail: `Ajouté à la pension, le revenu atteindrait ${eur(revenuTotalProjete)}, soit ${pct(couverture * 100)} du déficit comblé.${inflation > 0 ? " Montants exprimés en euros de l'année du départ, la rente étant indexée pour conserver son pouvoir d'achat." : ""}`,
      tone: couverture >= 1 ? "ok" : "warn",
    });
  }

  if (avecFourchette) {
    const manqueBas = besoin - projBas.capitalFinal;
    diagnostics.push({
      label: `Selon les marchés, le capital atteindrait entre ${eur(projBas.capitalFinal)} et ${eur(projHaut.capitalFinal)}.`,
      detail: manqueBas > 0
        ? `À ${pct(volatilite * 100)} de volatilité, le scénario défavorable laisse ${eur(manqueBas)} de moins que les ${eur(besoin)} nécessaires. Un plan retraite qui ne tient que dans le scénario central n'est pas un plan : il faut soit relever l'effort, soit accepter un revenu plus faible dans le mauvais cas.`
        : `Même dans le scénario défavorable, les ${eur(besoin)} nécessaires sont atteints. Le plan résiste à un marché durablement médiocre, ce qui est le seul test qui compte.`,
      tone: manqueBas > 0 ? "bad" : "ok",
    });
  }

  if (inflation > 0 && dureeEpargne > 0 && deficitMensuel > 0) {
    diagnostics.push({
      label: `L'inflation creuse le besoin de ${eur(deficitMensuelAuDepart - deficitMensuel)} par mois.`,
      detail: `Les ${eur(deficitMensuel)} manquants aujourd'hui en vaudront ${eur(deficitMensuelAuDepart)} dans ${dureeEpargne} ans, à ${pct(inflation * 100)} par an. C'est ce montant-là, pas celui d'aujourd'hui, que le capital doit servir.`,
      tone: "warn",
    });
  }

  if (dureeEpargne > 0 && dureeEpargne < 10) {
    diagnostics.push({
      label: `Horizon court : ${dureeEpargne} ans avant le départ.`,
      detail: "Sur cette durée, la capitalisation joue peu et le risque de marché se supporte mal. L'effort d'épargne compte davantage que le rendement visé.",
      tone: "warn",
    });
  }

  return {
    kpis: [
      {
        label: "Déficit de revenus",
        value: `${eur(deficitMensuel)}/mois`,
        tone: deficitMensuel > 0 ? ("bad" as const) : ("ok" as const),
      },
      {
        label: "Capital nécessaire",
        value: eur(besoin),
      },
      {
        label: "Capital projeté",
        value: eur(capitalProjete),
        tone: ecart > 0 ? ("warn" as const) : ("ok" as const),
      },
      {
        label: ecart > 0 ? "Capital manquant" : "Avance constituée",
        value: eur(Math.abs(ecart)),
        tone: ecart > 0 ? ("bad" as const) : ("ok" as const),
},
      {
        label: "Effort d'épargne requis",
        value: `${eur(effortRequis)}/mois`,
        tone: effortRequis > effortActuel ? ("bad" as const) : ("ok" as const),
},
      {
        label: "Taux de remplacement",
        value: pct(tauxRemplacement * 100),
        tone: tauxRemplacement < 0.5 ? ("bad" as const) : tauxRemplacement < 0.7 ? ("warn" as const) : ("ok" as const),
      },
    ],
    diagnostics,
    charts: [
      {
        type: "line" as const,
        title: "Constitution du capital jusqu'au départ",
        xLabels,
        series: [
          { name: "Capital projeté", points: proj.capitalParAn },
          // Un objectif n'est pas une trajectoire : tracé en pointillé, il situe
          // la courbe au lieu de rivaliser avec elle.
          { name: "Capital nécessaire", points: proj.capitalParAn.map(() => besoin), reference: true },
          ...(avecFourchette
            ? [
                { name: "Scénario défavorable", points: projBas.capitalParAn, reference: true },
                { name: "Scénario favorable", points: projHaut.capitalParAn, reference: true },
              ]
            : []),
        ],
      },
      // 🛑 Le « revenu total » figurait en troisième barre à côté de la pension
      // et de la rente, c'est-à-dire à côté de ses propres composantes : la
      // page se lisait comme trois ressources qui s'additionnent, quand deux
      // d'entre elles font la troisième. Les barres se lisent désormais contre
      // l'objectif, et le total ne revient qu'en dernier, nommé pour ce qu'il est.
      {
        type: "progress" as const,
        title: "Ce qui compose le revenu au départ",
        max: objectifAuDepart,
        maxLabel: "Objectif",
        items: [
          { label: "Pension estimée", value: pensionAuDepart },
          { label: "Rente du capital projeté", value: renteProjetee },
          {
            label: revenuTotalProjete >= objectifAuDepart ? "Total atteint" : "Total, reste à combler",
            value: revenuTotalProjete,
          },
        ].filter((i) => i.value > 0),
      },
    ],
    tables: [
      {
        title: "Du revenu souhaité au capital à constituer",
        columns: ["Poste", "Montant"],
        rows: [
          ["Revenu mensuel souhaité", `${eur(objectif)}/mois`],
          ["Pension estimée", `${eur(pension)}/mois`],
          ["Déficit à combler", `${eur(deficitMensuel)}/mois`],
          [`Capital nécessaire (${dureeRetraite} ans de décumul)`, eur(besoin)],
          ["Capital projeté au rythme actuel", eur(capitalProjete)],
        ],
        total: [ecart > 0 ? "Capital manquant" : "Avance constituée", eur(Math.abs(ecart))],
      },
    ],
    notes,
    refs: ["Âge légal 64 ans (réforme 2023)"],
    // Objectif laissé vide : le calcul retient le revenu actuel (cf. plus haut).
    // Sans cette déclaration, le récapitulatif d'hypothèses du document imprime
    // « 0 € » là où le reste du même document lit le revenu actuel.
    valuesUsed: { objectif_revenu: objectif },
  };
}

const def: SimulateurDef = {
  id: "retraite-deficit",
  title: "Retraite : déficit de revenus",
  description:
    "Écart entre le revenu souhaité à la retraite et la pension estimée : capital nécessaire pour le combler, effort d'épargne requis et rente projetée.",
  category: "retraite",
  aliases: [
    "retraite",
    "déficit de revenus",
    "taux de remplacement",
    "bilan retraite",
    "combien épargner pour la retraite",
    "pension",
    "rente retraite",
    "préparer la retraite",
  ],
  related: ["per-economie-impot", "epargne-capitalisation"],
  fields: [
    { key: "age_actuel", label: "Âge actuel", type: "int", default: 55, min: 18, max: 75 },
    { key: "age_depart", label: "Âge de départ visé", type: "int", default: 64, min: 55, max: 75 },
    {
      key: "revenu_actuel",
      label: "Revenu net actuel (mensuel)",
      type: "eur",
      default: 4_000,
      min: 0,
    },
    {
      key: "pension_estimee",
      label: "Pension estimée (mensuelle)",
      type: "eur",
      default: 2_400,
      min: 0,
      help: "À confirmer via le relevé de carrière (info-retraite.fr).",
    },
    {
      key: "objectif_revenu",
      label: "Revenu souhaité à la retraite (mensuel)",
      type: "eur",
      default: 0,
      required: false,
      help: "Par défaut, le maintien du revenu actuel.",
    },
    {
      key: "epargne_actuelle",
      semantic: "capital_initial",
      label: "Épargne retraite déjà constituée",
      type: "eur",
      default: 0,
      required: false,
    },
    {
      key: "effort_epargne", default: 0,
      semantic: "versement_mensuel",
      label: "Effort d'épargne actuel (mensuel)",
      type: "eur",
      min: 0,
    },
    {
      key: "rendement",
      semantic: "rendement_annuel_pct",
      label: "Rendement annuel espéré",
      type: "pct",
      default: 4,
      help: "Performance moyenne pendant la phase d'épargne.",
    },
    {
      key: "duree_retraite",
      label: "Durée de la retraite à financer",
      type: "int",
      default: 25,
      min: 5,
      max: 40,
      required: false,
      help: "Nombre d'années de retrait (espérance de vie − âge de départ). Ordre de grandeur par défaut pour un départ à 64 ans ; à ajuster selon l'espérance de vie retenue.",
    },
    {
      key: "taux_decumul",
      label: "Rendement pendant la retraite",
      type: "pct",
      default: 2,
      required: false,
      help: "Le capital reste placé et sert la rente ; hypothèse prudente.",
    },
    {
      key: "volatilite",
      label: "Volatilité annuelle du portefeuille",
      type: "pct",
      default: 0,
      min: 0,
      max: 60,
      required: false,
      help: "Ouvre une fourchette de scénarios sur la phase d'épargne. Ordres de grandeur : 4 % prudent, 9 % équilibré, 15 % dynamique. À 0, projection à rendement unique.",
    },
    {
      key: "inflation",
      label: "Inflation",
      type: "pct",
      default: 2,
      required: false,
      help: "Indexe le besoin de revenu jusqu'au départ, puis pendant la retraite. À 0, le plan raisonne en euros courants.",
    },
  ],
  compute,
};

export default def;
