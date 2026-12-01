// LMNP (location meublée non professionnelle) : arbitrage micro-BIC (abattement
// 50 %) vs réel (charges + amortissement). Le réel neutralise souvent le revenu
// imposable via l'amortissement du bâti et du mobilier. Résultat imposé à la TMI
// + prélèvements sociaux 18,6 % (bénéfices non professionnels, LFSS 2026 —
// la location NUE, elle, reste à 17,2 %). 100 % déterministe.
//
// ⚠ Loi Le Meur (2025) : les amortissements déduits sont réintégrés dans le
// calcul de la plus-value à la revente — signalé en note, hors périmètre du calcul.

import type { SimulateurDef, CalcValues, CalcDiagnostic } from "../types";
import { eur, pct, num } from "../types";
import { PS_TAUX_MOBILIER } from "../fiscal";

const MICRO_BIC_SEUIL = 77_700;
const MICRO_BIC_ABATTEMENT = 0.5;
const PART_BATI = 0.85; // part amortissable du bien (hors terrain), hypothèse standard
const DUREE_MOBILIER = 7; // ans

export interface LmnpResult {
  baseMicro: number;
  impotMicro: number;
  amortissement: number;
  resultatReel: number;
  impotReel: number;
  amortissementReporte: number;
  meilleur: "micro" | "reel";
  economie: number;
}

export function lmnpImpots(params: {
  loyers: number;
  charges: number;
  valeurBien: number;
  mobilier: number;
  dureeAmortissement: number;
  tmi: number;
}): LmnpResult {
  const { loyers, charges, valeurBien, mobilier, dureeAmortissement, tmi } = params;
  // 🛑 La location meublée non professionnelle relève des BÉNÉFICES NON
  // PROFESSIONNELS, passés à 18,6 % en 2026 — quand la location NUE, elle,
  // reste à 17,2 % au titre des revenus fonciers. Le meublé et le nu ne se
  // comparent donc plus au même taux de prélèvements sociaux, et c'est
  // précisément l'arbitrage que ce simulateur sert à éclairer.
  const tauxImpot = tmi + PS_TAUX_MOBILIER;

  // Micro-BIC : abattement forfaitaire de 50 % (au-delà du seuil, le réel s'impose).
  const baseMicro = loyers * (1 - MICRO_BIC_ABATTEMENT);
  const impotMicro = baseMicro * tauxImpot;

  // Réel : amortissement bâti + mobilier, plafonné pour ne pas créer de déficit
  // (art. 39 C) ; l'excédent est reporté sans limite.
  const amortTheorique =
    (valeurBien * PART_BATI) / Math.max(1, dureeAmortissement) + mobilier / DUREE_MOBILIER;
  const resultatAvantAmort = Math.max(0, loyers - charges);
  const amortissement = Math.min(amortTheorique, resultatAvantAmort);
  const amortissementReporte = amortTheorique - amortissement;
  const resultatReel = Math.max(0, loyers - charges - amortissement);
  const impotReel = resultatReel * tauxImpot;

  const meilleur = impotReel <= impotMicro ? "reel" : "micro";
  return {
    baseMicro,
    impotMicro,
    amortissement,
    resultatReel,
    impotReel,
    amortissementReporte,
    meilleur,
    economie: Math.abs(impotMicro - impotReel),
  };
}

function compute(v: CalcValues) {
  const loyers = num(v, "loyers");
  const charges = num(v, "charges");
  const valeurBien = num(v, "valeur_bien");
  const mobilier = num(v, "mobilier");
  const dureeAmortissement = num(v, "duree_amortissement");
  const tmi = num(v, "tmi") / 100;

  const r = lmnpImpots({ loyers, charges, valeurBien, mobilier, dureeAmortissement, tmi });
  // 🛑 Le net ENCAISSÉ retranche les charges, dans les DEUX régimes. Le micro-BIC
  // ne les déduit pas fiscalement, mais elles sortent quand même du compte du
  // client : les ignorer affichait « revenu net » et « rendement net » sur des
  // loyers bruts, et le rendement d'un bien à 4 000 € de charges annuelles
  // était surestimé de plus d'un point et demi. C'est le chiffre que le client
  // rapproche de son relevé bancaire — il doit tomber juste.
  const netMicro = loyers - charges - r.impotMicro;
  const netReel = loyers - charges - r.impotReel;

  const notes = [
    `Micro-BIC : abattement de 50 % → base imposable ${eur(r.baseMicro)} (applicable jusqu'à ${eur(MICRO_BIC_SEUIL)} de recettes).`,
    `Réel : amortissement retenu ${eur(r.amortissement)}/an${r.amortissementReporte > 0 ? ` (+ ${eur(r.amortissementReporte)} reportés sans limite)` : ""}, résultat imposable ${eur(r.resultatReel)}.`,
    `Résultat imposé à la TMI (${pct(tmi * 100)}) + prélèvements sociaux 18,6 % (bénéfices non professionnels, taux relevé au 1ᵉʳ janvier 2026 ; la location nue reste à 17,2 %).`,
    "Loi Le Meur (2025) : les amortissements déduits sont réintégrés au calcul de la plus-value à la revente.",
  ];
  if (loyers > MICRO_BIC_SEUIL) notes.push(`Recettes > ${eur(MICRO_BIC_SEUIL)} : le micro-BIC n'est pas ouvert, le réel s'impose.`);

  const impotRetenu = r.meilleur === "reel" ? r.impotReel : r.impotMicro;
  const netRetenu = loyers - charges - impotRetenu;
  const rendementNet = valeurBien > 0 ? (netRetenu / valeurBien) * 100 : 0;
  const rendementBrut = valeurBien > 0 ? (loyers / valeurBien) * 100 : 0;

  const diagnostics: CalcDiagnostic[] = [
    {
      label: `Le régime ${r.meilleur === "reel" ? "réel" : "micro-BIC"} économise ${eur(r.economie)}.`,
      detail: `${eur(impotRetenu)} d'impôt contre ${eur(r.meilleur === "reel" ? r.impotMicro : r.impotReel)} dans l'autre régime. Le client conserve ${eur(netRetenu)} sur ${eur(loyers)} de loyers, une fois ${eur(charges)} de charges et l'impôt réglés.`,
      tone: "ok",
    },
    {
      label: `Le rendement passe de ${pct(rendementBrut)} brut à ${pct(rendementNet)} net.`,
      detail: `Sur ${eur(valeurBien)} investis, les charges et l'impôt retirent ${pct(rendementBrut - rendementNet)} de rendement. C'est cet écart, pas le loyer affiché, qu'il faut comparer aux autres classes d'actifs.`,
      tone: rendementBrut - rendementNet > rendementBrut / 2 ? "warn" : "ok",
    },
  ];

  if (r.meilleur === "reel" && r.amortissement > 0) {
    diagnostics.push({
      label: `L'amortissement neutralise ${eur(r.amortissement)} de loyers par an.`,
      detail: r.resultatReel <= 0
        ? "Le résultat imposable est nul : les loyers ne sont pas taxés cette année, sans que cela constitue un déficit reportable sur le revenu global."
        : `Il ramène la base imposable à ${eur(r.resultatReel)}. C'est le mécanisme qui fait tout l'intérêt du meublé face au foncier nu.`,
      tone: "ok",
    });
  }

  if (r.amortissementReporte > 0) {
    diagnostics.push({
      label: `${eur(r.amortissementReporte)} d'amortissement reportés.`,
      detail: "L'amortissement ne peut pas créer de déficit : la fraction excédentaire se reporte sans limite de durée et s'imputera sur les résultats des années suivantes.",
      tone: "ok",
    });
  }

  if (loyers > MICRO_BIC_SEUIL) {
    diagnostics.push({
      label: "Le micro-BIC n'est pas accessible.",
      detail: `Les recettes dépassent le plafond de ${eur(MICRO_BIC_SEUIL)}. Le régime réel s'impose, avec l'obligation comptable qui l'accompagne.`,
      tone: "warn",
    });
  }

  diagnostics.push({
    label: "Les amortissements seront repris à la revente.",
    detail: "Depuis la loi Le Meur, ils sont réintégrés dans le calcul de la plus-value : l'avantage annuel se paie en partie à la sortie. À intégrer dès l'arbitrage d'entrée.",
    tone: "warn",
  });

  return {
    kpis: [
      {
        label: "Régime conseillé",
        value: r.meilleur === "reel" ? "Réel" : "Micro-BIC",
        tone: "ok" as const,
      },
      {
        label: "Impôt au réel",
        value: eur(r.impotReel),
        tone: r.meilleur === "reel" ? ("ok" as const) : ("bad" as const),
      },
      {
        label: "Impôt au micro-BIC",
        value: eur(r.impotMicro),
        tone: r.meilleur === "micro" ? ("ok" as const) : ("bad" as const),
      },
      {
        label: "Économie du meilleur régime",
        value: eur(r.economie),
        tone: "ok" as const,
      },
      {
        label: "Revenu net encaissé",
        value: eur(netRetenu),
      },
      {
        label: "Rendement net",
        value: pct(rendementNet),
      },
    ],
    diagnostics,
    charts: [
      {
        type: "bar" as const,
        title: "Revenu locatif net encaissé",
        items: [
          { label: "Réel", value: netReel },
          { label: "Micro-BIC", value: netMicro },
        ],
      },
      // Du loyer affiché au revenu réellement encaissé : la cascade des trois
      // ponctions, dans l'ordre où elles tombent. C'est la lecture que le CGP
      // fait à voix haute, et elle n'existait nulle part.
      {
        type: "progress" as const,
        title: `Du loyer brut au net encaissé (régime ${r.meilleur === "reel" ? "réel" : "micro-BIC"})`,
        max: loyers,
        maxLabel: "Loyers bruts",
        items: [
          { label: "Loyers encaissés", value: loyers },
          { label: "Après charges", value: loyers - charges },
          { label: "Net après impôt", value: netRetenu },
        ],
      },
      {
        type: "progress" as const,
        title: "Impôt comparé, par régime",
        items: [
          { label: "Régime réel", value: r.impotReel },
          { label: "Micro-BIC", value: r.impotMicro },
        ].filter((i) => i.value > 0),
      },
    ],
    tables: [
      {
        title: "Comparaison des deux régimes",
        columns: ["Régime", "Base imposable", "Impôt", "Net encaissé"],
        rows: [
          ["Réel (amortissement)", eur(r.resultatReel), eur(r.impotReel), eur(netReel)],
          ["Micro-BIC (abattement 50 %)", eur(r.baseMicro), eur(r.impotMicro), eur(netMicro)],
        ],
        total: [r.meilleur === "reel" ? "Réel retenu" : "Micro-BIC retenu", "", eur(impotRetenu), eur(netRetenu)],
      },
    ],
    notes,
    refs: ["Art. 50-0 CGI", "Art. 39 C CGI", "Loi n° 2024-1039 (Le Meur)"],
  };
}

const def: SimulateurDef = {
  id: "lmnp",
  title: "LMNP : micro-BIC ou réel",
  description:
    "Location meublée : compare l'imposition au micro-BIC (abattement 50 %) et au réel (charges + amortissement), et désigne le régime le plus avantageux.",
  category: "immobilier",
  aliases: [
    "LMNP",
    "location meublée",
    "micro-BIC",
    "amortissement meublé",
    "réel ou micro",
    "meublé non professionnel",
    "fiscalité meublé",
  ],
  related: ["deficit-foncier", "plus-value-immobiliere"],
  fields: [
    { key: "loyers", label: "Loyers annuels encaissés", type: "eur", default: 12_000, min: 0 },
    {
      key: "charges", default: 0,
      label: "Charges annuelles déductibles",
      type: "eur",
      min: 0,
      help: "Taxe foncière, gestion, assurance, intérêts d'emprunt, petits travaux…",
    },
    {
      key: "valeur_bien",
      semantic: "prix_acquisition_bien",
      label: "Valeur du bien",
      type: "eur",
      default: 250_000,
      min: 0,
      help: "85 % (bâti hors terrain) amortis sur la durée choisie.",
    },
    {
      key: "mobilier", default: 0,
      label: "Valeur du mobilier",
      type: "eur",
      required: false,
      help: "Amorti sur 7 ans.",
    },
    {
      key: "duree_amortissement",
      label: "Durée d'amortissement du bâti (années)",
      type: "int",
      default: 30,
      min: 20,
      max: 40,
      required: false,
      help: "Usuellement 25 à 30 ans.",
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
