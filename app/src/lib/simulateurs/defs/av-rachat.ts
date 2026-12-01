// Assurance-vie — fiscalité d'un rachat (art. 125-0 A CGI). Seule la part de
// plus-value du rachat est taxée ; l'abattement annuel de 4 600 / 9 200 € après
// 8 ans et le taux de 7,5 % font tout l'intérêt d'arbitrer AVANT/APRÈS 8 ans.
// Barèmes dans fiscal.ts. 100 % déterministe.

import type { SimulateurDef, CalcValues, CalcDiagnostic } from "../types";
import { eur, pct, num, bool } from "../types";
import { fiscaliteRachatAv, AV_SEUIL_PRIMES, fractionTauxReduitAv } from "../fiscal";

function compute(v: CalcValues) {
  const valeurContrat = num(v, "valeur_contrat");
  const primesVersees = num(v, "primes_versees");
  const montantRachat = num(v, "montant_rachat");
  const plus8ans = bool(v, "plus_8_ans");
  const couple = bool(v, "couple");
  // Primes de l'assuré TOUS CONTRATS : c'est cette assiette-là qui commande le
  // partage 7,5 % / 12,8 %, pas celle du seul contrat racheté. Laissée vide, on
  // retient les primes du contrat — l'hypothèse la plus fréquente, et la plus
  // favorable, donc à dire plutôt qu'à supposer en silence.
  const primesSaisies = num(v, "primes_nettes_totales");
  const primesNettesTotales = primesSaisies > 0 ? primesSaisies : primesVersees;
  const primesSup150k = primesNettesTotales > AV_SEUIL_PRIMES;

  const r = fiscaliteRachatAv({ valeurContrat, primesVersees, montantRachat, plus8ans, couple, primesNettesTotales });

  const notes = [
    `Part de plus-value dans le contrat : ${pct(valeurContrat > 0 ? (r.gainsContrat / valeurContrat) * 100 : 0)} → ${eur(r.gainRachat)} de gain taxable dans ce rachat.`,
    plus8ans
      ? primesSup150k
        ? `Contrat de plus de 8 ans, primes de l'assuré à ${eur(primesNettesTotales)} : ${pct(fractionTauxReduitAv(primesNettesTotales) * 100)} du gain reste à 7,5 %, le reste passe à 12,8 %.`
        : `Contrat de plus de 8 ans : abattement de ${eur(r.abattement)} sur le gain, puis IR à 7,5 %.`
      : "Contrat de moins de 8 ans : gain imposé au PFU (12,8 % d'IR), sans abattement.",
    "Prélèvements sociaux de 17,2 % dus sur la totalité du gain (hors abattement). L'assurance-vie est exclue de la hausse de 2026 : un PEA supporte désormais 18,6 %.",
    ...(primesSup150k
      ? ["L'abattement s'impute d'abord sur la fraction taxée à 7,5 %, puis sur celle à 12,8 % (BOI-RPPM-RCM-20-10-20-50) : cet ordre ne se choisit pas."]
      : []),
    "Régime des primes versées depuis le 27/09/2017. Option barème possible si plus avantageuse (non simulée ici).",
  ];

  // Part de capital dans le rachat : elle sort toujours en franchise d'impôt.
  // C'est ce que le client comprend mal, et ce qui rassure sur un rachat partiel.
  //
  // Régression 2026-08-10 : calculée à partir du rachat DEMANDÉ (montantRachat)
  // plutôt que du rachat EFFECTIVEMENT retenu (r.rachatEffectif, plafonné à la
  // valeur du contrat) — un rachat demandé supérieur à la valeur du contrat
  // produisait un donut affichant plus de capital « sorti » que le contrat
  // n'en contenait (ex. 500 000 € demandés sur un contrat de 150 000 €).
  const rachatDemandeSupContrat = montantRachat > valeurContrat && valeurContrat > 0;
  const capitalRachat = r.rachatEffectif - r.gainRachat;
  const abattementUtilise = Math.min(r.abattement, r.gainRachat);
  const abattementRestant = Math.max(0, r.abattement - r.gainRachat);
  // Ce que le même rachat coûterait avant 8 ans : chiffre l'intérêt d'attendre.
  const avant8 = fiscaliteRachatAv({ valeurContrat, primesVersees, montantRachat, plus8ans: false, couple, primesNettesTotales });
  const gainAAttendre = avant8.impot - r.impot;

  const diagnostics: CalcDiagnostic[] = [
    {
      label: `Seuls ${eur(r.gainRachat)} du rachat sont taxables.`,
      detail: `${eur(capitalRachat)} correspondent au capital déjà versé et sortent en franchise d'impôt. Un rachat n'est jamais imposé sur son montant total.`,
      tone: "ok",
    },
  ];

  if (rachatDemandeSupContrat) {
    diagnostics.push({
      label: `Rachat demandé (${eur(montantRachat)}) supérieur à la valeur du contrat.`,
      detail: `Impossible de racheter plus que les ${eur(valeurContrat)} que vaut le contrat. Le calcul ci-dessous porte sur un rachat total plafonné à ${eur(r.rachatEffectif)}.`,
      tone: "bad",
    });
  }

  if (plus8ans) {
    diagnostics.push({
      label: `L'abattement absorbe ${eur(abattementUtilise)} de gain.`,
      detail: abattementRestant > 0
        ? `Il reste ${eur(abattementRestant)} d'abattement inutilisé cette année. Il se renouvelle chaque année civile : fractionner les rachats sur deux ans effacerait davantage d'impôt.`
        : `L'abattement annuel de ${eur(r.abattement)} est entièrement consommé. Reporter une partie du rachat sur l'année suivante ouvrirait un nouvel abattement.`,
      tone: abattementRestant > 0 ? "ok" : "warn",
    });
  } else {
    diagnostics.push({
      label: `Attendre 8 ans économiserait ${eur(gainAAttendre)}.`,
      detail: `Le contrat a moins de huit ans : ni abattement annuel, ni taux réduit. Le même rachat après cette échéance ne coûterait que ${eur(r.impot)} au lieu de ${eur(avant8.impot)}.`,
      tone: "warn",
    });
  }

  if (r.ps > 0) {
    diagnostics.push({
      label: "Les prélèvements sociaux restent dus.",
      detail: `${eur(r.ps)} au titre des 17,2 %, calculés sur la totalité du gain : l'abattement des 8 ans ne joue que sur l'impôt sur le revenu. Ce taux est resté à 17,2 % en 2026, quand les autres revenus du capital sont passés à 18,6 %.`,
      tone: "ok",
    });
  }

  if (primesSup150k) {
    const surcout = r.gainTauxPlein * (0.128 - 0.075);
    diagnostics.push({
      label: `${pct(fractionTauxReduitAv(primesNettesTotales) * 100)} du gain garde le taux de 7,5 %.`,
      detail: `Les primes de l'assuré atteignent ${eur(primesNettesTotales)} : le taux réduit ne couvre que le rapport des 150 000 € premiers euros de primes. ${eur(r.gainTauxPlein)} de gain basculent à 12,8 %, soit ${eur(surcout)} de plus qu'un contrat sous le seuil. Répartir les versements sur plusieurs contrats n'y change rien, le seuil s'apprécie par assuré.`,
      tone: "warn",
    });
  }

  return {
    kpis: [
      // Le premier chiffre répond à la question posée (« combien coûte ce
      // rachat ») : il reste en tête, les ajouts viennent après lui.
      {
        label: "Impôt total",
        value: eur(r.impot),
        tone: r.impot > 0 ? ("bad" as const) : ("ok" as const),
      },
      {
        label: "Net perçu",
        value: eur(r.net),
        tone: "ok" as const,
      },
      {
        label: "Gain taxable",
        value: eur(r.gainRachat),
      },
      {
        label: "Taux sur le gain",
        value: pct(r.tauxEffectif * 100),
      },
      {
        label: "Abattement appliqué",
        value: eur(abattementUtilise),
        tone: plus8ans ? ("ok" as const) : ("warn" as const),
},
      {
        label: "Coût réel du rachat",
        value: pct(r.rachatEffectif > 0 ? (r.impot / r.rachatEffectif) * 100 : 0),
      },
    ],
    diagnostics,
    charts: [
      {
        type: "donut" as const,
        title: "Composition du rachat",
        items: [
          { label: "Capital (non taxable)", value: capitalRachat },
          { label: "Gain net d'impôt", value: Math.max(0, r.gainRachat - r.impot) },
          { label: "Impôt", value: r.impot },
        ].filter((i) => i.value > 0),
      },
      {
        type: "progress" as const,
        title: "Décomposition de l'impôt",
        items: [
          { label: "Impôt sur le revenu", value: r.ir },
          { label: "Prélèvements sociaux", value: r.ps },
        ].filter((i) => i.value > 0),
      },
    ],
    tables: [
      {
        title: "Décomposition de l'impôt",
        columns: ["Composante", "Base", "Montant"],
        rows: [
          // Les deux fractions se distinguent dès qu'elles existent : c'est la
          // ligne que le client conteste, et un « impôt sur le revenu » global
          // ne permet pas de la lui montrer.
          ...(r.gainTauxPlein > 0
            ? [
                ["Impôt sur le revenu (7,5 %)", eur(r.baseTauxReduit), eur(r.irTauxReduit)],
                ["Impôt sur le revenu (12,8 %)", eur(r.baseTauxPlein), eur(r.irTauxPlein)],
              ]
            : [["Impôt sur le revenu", eur(r.baseIr), eur(r.ir)]]),
          ["Prélèvements sociaux (17,2 %)", eur(r.gainRachat), eur(r.ps)],
        ],
        total: ["Impôt total", "", eur(r.impot)],
      },
    ],
    notes,
    refs: ["Art. 125-0 A CGI", `Seuil primes ${eur(AV_SEUIL_PRIMES)}`],
    // Le net perçu devient le capital de départ des simulateurs suivants : le
    // réflexe du conseiller après un rachat est de replacer, pas de laisser dormir.
    produced: { capital_initial: r.net },
  };
}

const def: SimulateurDef = {
  id: "av-rachat",
  title: "Assurance-vie : rachat",
  description:
    "Fiscalité d'un rachat sur un contrat d'assurance-vie : gain taxable, abattement après 8 ans, impôt et net perçu.",
  category: "fiscalite",
  aliases: ["fiscalité d'un rachat", "racheter sur son assurance vie", "rachat sur son assurance vie", 
    "rachat assurance-vie",
    "retrait assurance-vie",
    "fiscalité rachat AV",
    "abattement 4600",
    "abattement 9200",
    "rachat partiel",
    "sortie assurance-vie",
  ],
  related: ["comparateur-enveloppes"],
  fields: [
    { key: "valeur_contrat", label: "Valeur actuelle du contrat", type: "eur", default: 150_000, min: 0 },
    {
      key: "primes_versees",
      label: "Total des versements (primes)",
      type: "eur",
      default: 100_000,
      min: 0,
      help: "La différence avec la valeur actuelle est la plus-value.",
    },
    { key: "montant_rachat", label: "Montant du rachat", type: "eur", default: 30_000, min: 0 },
    {
      key: "plus_8_ans",
      label: "Contrat de plus de 8 ans",
      type: "bool",
      default: true,
    },
    {
      key: "couple",
      semantic: "couple",
      label: "Couple (marié / pacsé)",
      type: "bool",
      default: false,
      showIf: (v) => v.plus_8_ans === true,
      help: "Abattement porté à 9 200 € au lieu de 4 600 €.",
    },
    {
      key: "primes_nettes_totales",
      label: "Primes nettes de l'assuré, tous contrats",
      type: "eur",
      default: 0,
      min: 0,
      required: false,
      showIf: (v) => v.plus_8_ans === true,
      help: "Au-delà de 150 000 €, le taux de 7,5 % ne couvre plus qu'une fraction du gain. Laisser vide si ce contrat porte toutes les primes.",
    },
  ],
  compute,
};

export default def;
