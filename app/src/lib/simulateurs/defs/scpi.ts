// SCPI : revenu potentiel d'un investissement en parts de SCPI et sa fiscalité
// (revenus fonciers imposés à la TMI + prélèvements sociaux 17,2 %, taux
// maintenu par la LFSS 2026). Option à
// crédit : mensualité vs revenu, effort d'épargne réel. 100 % déterministe.

import type { SimulateurDef, CalcValues, CalcDiagnostic, CalcKpi, CalcChart } from "../types";
import { eur, pct, num, str } from "../types";
import { PS_TAUX_MAINTENU } from "../fiscal";
import { mensualite, interetsPremiereAnnee } from "./credit-immobilier";

function compute(v: CalcValues) {
  const montant = num(v, "montant");
  const tauxDistribution = num(v, "taux_distribution") / 100;
  const tmi = num(v, "tmi") / 100;
  const aCredit = str(v, "mode") === "credit";

  const revenuBrutAnnuel = montant * tauxDistribution;

  // 🛑 Les intérêts d'emprunt sont DÉDUCTIBLES des revenus fonciers. Le calcul
  // taxait le revenu brut même à crédit, alors que c'est précisément ce qui fait
  // l'intérêt du montage : sur un achat à 100 000 € financé à 3,5 %, l'assiette
  // tombait de 4 500 € à moins de 1 000 € la première année. L'effort d'épargne
  // annoncé au client était donc surestimé de plusieurs centaines d'euros par
  // an, et le simulateur se contentait de le signaler en note de bas de page.
  //
  // Retenus au niveau de la PREMIÈRE année (les plus élevés d'un prêt amortissable) :
  // c'est l'année que le client vit, et l'écart se résorbe ensuite — dit en note
  // plutôt que moyenné, une moyenne ne correspondant à aucune année réelle.
  const tauxCredit = num(v, "taux_credit") / 100;
  const dureeAns = num(v, "duree_credit");
  const interetsDeductibles = aCredit ? interetsPremiereAnnee(montant, tauxCredit, dureeAns * 12) : 0;
  const baseImposable = Math.max(0, revenuBrutAnnuel - interetsDeductibles);
  const impot = baseImposable * (tmi + PS_TAUX_MAINTENU);
  const revenuNetAnnuel = revenuBrutAnnuel - impot;
  const rendementNet = montant > 0 ? revenuNetAnnuel / montant : 0;

  const pressionFiscale = revenuBrutAnnuel > 0 ? (impot / revenuBrutAnnuel) * 100 : 0;

  const kpis: CalcKpi[] = [
    {
      label: "Revenu net annuel",
      value: eur(revenuNetAnnuel),
    },
    {
      label: "Rendement net",
      value: pct(rendementNet * 100),
    },
    {
      label: "Revenu brut annuel",
      value: eur(revenuBrutAnnuel),
    },
    {
      label: "Fiscalité annuelle",
      value: eur(impot),
      tone: pressionFiscale > 40 ? ("bad" as const) : ("warn" as const),
    },
  ];

  const diagnostics: CalcDiagnostic[] = [
    {
      label: `La fiscalité absorbe ${pct(pressionFiscale)} du revenu.`,
      detail: aCredit && interetsDeductibles > 0
        ? `Les revenus fonciers subissent la TMI (${pct(tmi * 100)}) et les prélèvements sociaux (17,2 %), mais les ${eur(interetsDeductibles)} d'intérêts de la première année viennent en déduction : l'assiette tombe à ${eur(baseImposable)}. C'est le levier fiscal du montage à crédit.`
        : `Les revenus fonciers subissent la TMI (${pct(tmi * 100)}) et les prélèvements sociaux (17,2 %), sans abattement. Loger les parts dans une assurance-vie change complètement cette imposition.`,
      tone: pressionFiscale > 40 ? "bad" : "warn",
    },
    {
      label: "Les frais de souscription pèsent sur la sortie.",
      detail: "8 à 12 % du prix, déjà intégrés au prix de retrait : une revente avant huit à dix ans de détention se fait le plus souvent à perte, même avec des revenus servis régulièrement.",
      tone: "warn",
    },
  ];

  const notes = [
    `Taux de distribution ${pct(tauxDistribution * 100)} → ${eur(revenuBrutAnnuel)} de revenus fonciers bruts/an.`,
    aCredit && interetsDeductibles > 0
      ? `Assiette imposable après déduction des intérêts d'emprunt de la première année (${eur(interetsDeductibles)}) : ${eur(baseImposable)}, imposés à la TMI (${pct(tmi * 100)}) + prélèvements sociaux 17,2 %. Les intérêts décroissant chaque année, l'assiette et l'impôt augmentent au fil du prêt : le chiffre ci-dessus est celui de la première année, la plus favorable.`
      : `Revenus fonciers imposés à la TMI (${pct(tmi * 100)}) + prélèvements sociaux 17,2 %.`,
    "Hypothèse hors revalorisation des parts et hors frais de souscription (~8-12 %, déjà intégrés au prix de retrait).",
  ];

  const charts: CalcChart[] = [
    {
      type: "donut" as const,
      title: "Partage du revenu brut",
      items: [
        { label: "Revenu net conservé", value: revenuNetAnnuel },
        { label: "Impôt et prélèvements", value: impot },
      ].filter((i) => i.value > 0),
    },
  ];

  if (aCredit) {
    const m = mensualite(montant, tauxCredit, dureeAns * 12);
    const effortMensuel = m - revenuNetAnnuel / 12;
    const couverture = m > 0 ? Math.min(100, (revenuNetAnnuel / 12 / m) * 100) : 0;
    const effortTotal = Math.max(0, effortMensuel) * 12 * dureeAns;

    kpis.push(
      {
        label: "Effort d'épargne mensuel",
        value: eur(Math.max(0, effortMensuel)),
        tone: effortMensuel > 0 ? ("bad" as const) : ("ok" as const),
      },
      {
        label: "Revenus couvrant la mensualité",
        value: pct(couverture),
        tone: couverture >= 100 ? ("ok" as const) : ("warn" as const),
      },
    );

    diagnostics.push({
      label:
        effortMensuel > 0
          ? `L'opération demande ${eur(Math.max(0, effortMensuel))} par mois.`
          : "L'opération s'autofinance.",
      detail:
        effortMensuel > 0
          ? `Les revenus nets couvrent ${pct(couverture)} de la mensualité. Sur ${dureeAns} ans, l'effort cumulé atteint ${eur(effortTotal)}, pour un capital de ${eur(montant)} constitué à crédit.`
          : `Les revenus nets dépassent la mensualité de ${eur(-effortMensuel)} par mois. Le crédit se rembourse seul, mais les intérêts restent déductibles des revenus fonciers.`,
      tone: effortMensuel > 0 ? "warn" : "ok",
    });

    charts.push({
      type: "progress" as const,
      title: `Financement de la mensualité de ${eur(m)}`,
      max: m,
      maxLabel: "Mensualité",
      items: [
        { label: "Revenu net de SCPI", value: revenuNetAnnuel / 12 },
        { label: "Effort d'épargne", value: Math.max(0, effortMensuel) },
      ].filter((i) => i.value > 0),
    });

    notes.push(
      `À crédit (${pct(tauxCredit * 100)} sur ${dureeAns} ans) : mensualité ${eur(m)} en partie couverte par les revenus ; effort net ${eur(Math.max(0, effortMensuel))}/mois.`,
    );
  }

  return {
    kpis,
    diagnostics,
    charts,
    tables: [
      {
        title: "Du revenu brut au revenu net",
        columns: ["Poste", "Annuel", "Mensuel"],
        rows: [
          ["Revenu brut distribué", eur(revenuBrutAnnuel), eur(revenuBrutAnnuel / 12)],
          ...(interetsDeductibles > 0
            ? [
                ["Intérêts d'emprunt déduits (année 1)", `− ${eur(interetsDeductibles)}`, `− ${eur(interetsDeductibles / 12)}`],
                ["Assiette imposable", eur(baseImposable), eur(baseImposable / 12)],
              ]
            : []),
          [`Impôt sur le revenu (${pct(tmi * 100)})`, eur(baseImposable * tmi), eur((baseImposable * tmi) / 12)],
          ["Prélèvements sociaux (17,2 %)", eur(baseImposable * PS_TAUX_MAINTENU), eur((baseImposable * PS_TAUX_MAINTENU) / 12)],
        ],
        total: ["Revenu net", eur(revenuNetAnnuel), eur(revenuNetAnnuel / 12)],
      },
    ],
    notes,
    refs: ["Revenus fonciers (art. 14 CGI)"],
  };
}

const def: SimulateurDef = {
  id: "scpi",
  title: "SCPI : revenu et rendement",
  description:
    "Revenu potentiel de parts de SCPI et sa fiscalité (revenus fonciers), au comptant ou à crédit avec l'effort d'épargne mensuel réel.",
  category: "immobilier",
  aliases: [
    "SCPI",
    "pierre papier",
    "rendement SCPI",
    "SCPI à crédit",
    "revenus fonciers SCPI",
    "investir en SCPI",
    "taux de distribution",
  ],
  related: ["credit-immobilier", "comparateur-enveloppes"],
  fields: [
    { key: "montant", label: "Montant investi", type: "eur", default: 100_000, min: 0, semantic: "capital_initial" },
    {
      key: "taux_distribution",
      label: "Taux de distribution",
      type: "pct",
      default: 4.5,
      help: "Rendement annuel distribué (TD moyen du marché ~4,5 %).",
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
    {
      key: "mode",
      label: "Financement",
      type: "enum",
      default: "comptant",
      options: [
        { value: "comptant", label: "Au comptant" },
        { value: "credit", label: "À crédit" },
      ],
    },
    {
      key: "taux_credit",
      semantic: "taux_credit_pct",
      label: "Taux du crédit",
      type: "pct",
      default: 3.5,
      required: false,
      showIf: (v) => v.mode === "credit",
    },
    {
      key: "duree_credit",
      semantic: "duree_credit_annees",
      label: "Durée du crédit (années)",
      type: "int",
      default: 20,
      min: 1,
      max: 25,
      required: false,
      showIf: (v) => v.mode === "credit",
    },
  ],
  compute,
};

export default def;
