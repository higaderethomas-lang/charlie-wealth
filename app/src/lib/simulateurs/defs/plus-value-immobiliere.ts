// Plus-value immobilière (art. 150 U s. CGI) : 19 % IR + 17,2 % PS, abattements
// pour durée de détention (exonération IR à 22 ans, PS à 30 ans), surtaxe au-delà
// de 50 000 € de PV imposable. Résidence principale exonérée. Barèmes dans
// fiscal.ts. 100 % déterministe.
//
// ⚠ Réforme 2026 annoncée (délai d'exonération IR 22 → 17 ans) : à re-paramétrer
// dans fiscal.ts à publication définitive.

import type { SimulateurDef, CalcValues, CalcDiagnostic } from "../types";
import { eur, pct, num, bool } from "../types";
import { impotPlusValueImmo } from "../fiscal";

function compute(v: CalcValues) {
  const prixVente = num(v, "prix_vente");
  const prixAchat = num(v, "prix_achat");
  const fraisAchat = num(v, "frais_achat");
  const travaux = num(v, "travaux");
  const dureeDetention = num(v, "duree_detention");
  const residencePrincipale = bool(v, "residence_principale");

  // Prix d'acquisition majoré des frais et travaux (forfaits admis si non justifiés).
  const prixMajore = prixAchat + fraisAchat + travaux;
  const pvBrute = Math.max(0, prixVente - prixMajore);

  const r = impotPlusValueImmo({ pvBrute, dureeDetention, residencePrincipale });

  const notes = residencePrincipale
    ? ["Résidence principale : plus-value totalement exonérée (art. 150 U II CGI)."]
    : [
        `Plus-value brute : ${eur(prixVente)} − ${eur(prixMajore)} (prix d'acquisition majoré) = ${eur(pvBrute)}.`,
        `Abattement pour durée de détention : ${pct(r.abattementIr * 100)} au titre de l'IR, ${pct(r.abattementPs * 100)} au titre des prélèvements sociaux (détention ${dureeDetention} ans).`,
        "Exonération d'IR à 22 ans, de prélèvements sociaux à 30 ans.",
        r.surtaxe > 0 ? `Surtaxe sur plus-value élevée : ${eur(r.surtaxe)} (PV imposable > 50 000 €).` : "Pas de surtaxe (PV imposable ≤ 50 000 €).",
      ];

  // Ce que rapporterait une vente différée : les abattements progressent par
  // année de détention, et c'est le seul levier une fois le prix négocié.
  const dansCinqAns = residencePrincipale
    ? null
    : impotPlusValueImmo({ pvBrute, dureeDetention: dureeDetention + 5, residencePrincipale });
  const gainAAttendre = dansCinqAns ? r.impot - dansCinqAns.impot : 0;
  const anneesExoIr = Math.max(0, 22 - dureeDetention);
  const anneesExoPs = Math.max(0, 30 - dureeDetention);

  const diagnostics: CalcDiagnostic[] = [];

  if (residencePrincipale) {
    diagnostics.push({
      label: "Vente exonérée d'impôt.",
      detail: `La résidence principale échappe totalement à la taxation de la plus-value. Les ${eur(pvBrute)} de gain sont conservés en totalité.`,
      tone: "ok",
    });
  } else {
    diagnostics.push({
      label: `${pct(pvBrute > 0 ? (r.impot / pvBrute) * 100 : 0)} de la plus-value part en impôt.`,
      detail: `${eur(r.impot)} dus sur ${eur(pvBrute)} de gain brut, soit ${eur(r.net)} nets. Les abattements pour durée de détention ont déjà retiré ${pct(r.abattementIr * 100)} de l'assiette d'IR.`,
      tone: "warn",
    });

    if (gainAAttendre > 0) {
      diagnostics.push({
        label: `Attendre cinq ans économiserait ${eur(gainAAttendre)}.`,
        detail: `À ${dureeDetention + 5} ans de détention, l'impôt tomberait à ${eur(dansCinqAns?.impot ?? 0)}. L'exonération d'IR est acquise à 22 ans${anneesExoIr > 0 ? ` (dans ${anneesExoIr} ans)` : ""}, celle des prélèvements sociaux à 30 ans${anneesExoPs > 0 ? ` (dans ${anneesExoPs} ans)` : ""}.`,
        tone: "ok",
      });
    }

    if (r.surtaxe > 0) {
      diagnostics.push({
        label: `Surtaxe de ${eur(r.surtaxe)} sur plus-value élevée.`,
        detail: "Elle frappe les plus-values imposables au-delà de 50 000 €. Céder en deux fois, quand le bien s'y prête, peut la faire disparaître.",
        tone: "warn",
      });
    }

    if (travaux === 0) {
      diagnostics.push({
        label: "Aucuns travaux déclarés.",
        detail: "Après cinq ans de détention, un forfait de 15 % du prix d'achat est admis sans justificatif. Il augmenterait le prix d'acquisition et réduirait d'autant la plus-value taxable.",
        tone: "warn",
      });
    }
  }

  return {
    kpis: [
      {
        label: "Impôt total",
        value: eur(r.impot),
        tone: r.impot > 0 ? ("bad" as const) : ("ok" as const),
},
      {
        label: "Plus-value nette",
        value: eur(r.net),
        tone: "ok" as const,
      },
      {
        label: "Taux effectif",
        value: pct(pvBrute > 0 ? (r.impot / pvBrute) * 100 : 0),
      },
      {
        label: "Plus-value brute",
        value: eur(pvBrute),
      },
      {
        label: "Abattement pour durée",
        value: pct(r.abattementIr * 100),
        tone: r.abattementIr > 0 ? ("ok" as const) : undefined,
      },
      ...(gainAAttendre > 0
        ? [{
            label: "Gain à différer de 5 ans",
            value: eur(gainAAttendre),
            tone: "ok" as const,
          }]
        : []),
    ],
    diagnostics,
    charts: residencePrincipale
      ? undefined
      : [
          {
            type: "donut" as const,
            title: "Partage de la plus-value",
            items: [
              { label: "Net conservé", value: r.net },
              { label: "Impôt sur le revenu", value: r.ir },
              { label: "Prélèvements sociaux", value: r.ps },
              { label: "Surtaxe", value: r.surtaxe },
            ].filter((i) => i.value > 0),
          },
          {
            type: "progress" as const,
            title: "Impôt selon l'année de cession",
            items: [0, 5, 10]
              .map((dans) => ({
                label: dans === 0 ? `Aujourd'hui (${dureeDetention} ans)` : `Dans ${dans} ans (${dureeDetention + dans} ans)`,
                value: impotPlusValueImmo({ pvBrute, dureeDetention: dureeDetention + dans, residencePrincipale }).impot,
              }))
              .filter((i) => i.value > 0),
          },
        ],
    tables: [
      {
        title: "Décomposition de l'impôt",
        columns: ["Composante", "Base imposable", "Montant"],
        rows: [
          [`Impôt sur le revenu (19 %)`, eur(r.pvIr), eur(r.ir)],
          [`Prélèvements sociaux (17,2 %)`, eur(r.pvPs), eur(r.ps)],
          ["Surtaxe", eur(r.pvIr), eur(r.surtaxe)],
        ],
        total: ["Impôt total", "", eur(r.impot)],
      },
    ],
    notes,
    refs: ["Art. 150 U CGI", "Art. 1609 nonies G CGI"],
  };
}

const def: SimulateurDef = {
  id: "plus-value-immobiliere",
  title: "Plus-value immobilière",
  description:
    "Impôt sur la vente d'un bien immobilier : plus-value nette, abattements pour durée de détention (exonération à 22/30 ans), surtaxe et taux effectif.",
  category: "immobilier",
  aliases: [
    "plus-value immobilière",
    "vente immobilier",
    "impôt sur la vente",
    "abattement durée détention",
    "surtaxe plus-value",
    "cession immobilière",
    "revente appartement",
  ],
  related: ["credit-immobilier"],
  fields: [
    { key: "prix_vente", label: "Prix de vente", type: "eur", default: 300_000, min: 0 },
    { key: "prix_achat", semantic: "prix_acquisition_bien", label: "Prix d'achat", type: "eur", default: 200_000, min: 0 },
    {
      key: "frais_achat",
      label: "Frais d'acquisition",
      type: "eur",
      required: false,
      help: "Frais de notaire, etc. Forfait de 7,5 % du prix d'achat admis sans justificatif.",
    },
    {
      key: "travaux",
      label: "Travaux",
      type: "eur",
      default: 0,
      required: false,
      help: "Forfait de 15 % du prix d'achat admis si détention > 5 ans.",
    },
    {
      key: "duree_detention",
      label: "Durée de détention (années)",
      type: "int",
      default: 10,
      min: 0,
      max: 40,
    },
    {
      key: "residence_principale",
      label: "Résidence principale",
      type: "bool",
      default: false,
      help: "Exonération totale si oui.",
    },
  ],
  compute,
};

export default def;
