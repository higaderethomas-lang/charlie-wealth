// Impôt sur le revenu & tranche marginale (TMI) — art. 197 CGI. Prérequis de
// quasi tous les arbitrages fiscaux (PER, déficit foncier…) : le CGP a d'abord
// besoin de la TMI et de l'impôt du foyer. Barème versionné par millésime dans
// fiscal.ts (jamais codé en dur ici). 100 % déterministe.

import type { SimulateurDef, CalcValues, CalcDiagnostic } from "../types";
import { eur, pct, num, str, bool } from "../types";
import {
  computeIR,
  computeCehr,
  computeCdhr,
  PFU_IR,
  nombreParts,
  DEFAULT_MILLESIME,
  type Millesime,
  baremeTranches,
  type SituationFamiliale,
  CEHR_SEUIL_SEUL,
  CEHR_SEUIL_COUPLE,
} from "../fiscal";

function compute(v: CalcValues) {
  const revenuNet = num(v, "revenu_net_imposable");
  const situation = (str(v, "situation") || "seul") as SituationFamiliale;
  const enfants = num(v, "enfants");
  const parentIsole = bool(v, "parent_isole");
  const millesime = (num(v, "millesime") || DEFAULT_MILLESIME) as Millesime;

  const { parts, partsBase } = nombreParts(situation, enfants, parentIsole);
  const r = computeIR(revenuNet, parts, partsBase, millesime);

  // Contribution exceptionnelle sur les hauts revenus : assise sur le REVENU
  // FISCAL DE RÉFÉRENCE, qui réintègre les revenus du capital sortis du barème
  // (PFU, plus-values). D'où un champ distinct : déduire le RFR du seul revenu
  // net imposable serait faux dès qu'il y a un dividende ou une cession, c'est-
  // à-dire sur la quasi-totalité des dossiers concernés par le seuil.
  const autresRfr = num(v, "autres_revenus_rfr");
  const rfr = revenuNet + autresRfr;
  const cehr = computeCehr(rfr, situation);
  const seuilCehr = situation === "couple" ? CEHR_SEUIL_COUPLE : CEHR_SEUIL_SEUL;

  // Contribution DIFFÉRENTIELLE : elle ne s'ajoute pas, elle comble l'écart
  // jusqu'à 20 % du revenu de référence. Un foyer déjà lourdement imposé au
  // barème ne la paie pas ; un foyer dont les revenus passent surtout par le
  // prélèvement forfaitaire à 12,8 % la paie plein. Les prélèvements
  // forfaitaires déjà acquittés viennent donc en déduction.
  const prelevementsLiberatoires = autresRfr * PFU_IR;
  const cdhr = computeCdhr({
    rfr,
    situation,
    impotRevenu: r.impot,
    cehr: cehr.contribution,
    prelevementsLiberatoires,
    personnesACharge: enfants,
  });
  const impotTotal = r.impot + cehr.contribution + cdhr.contribution;

  const detail = r.detail.filter((d) => d.assiette > 0);

  const notes = [
    `Foyer : ${parts.toLocaleString("fr-FR")} part${parts > 1 ? "s" : ""} (quotient familial).`,
    "Revenu net imposable attendu : revenus après abattement de 10 % (ou frais réels) et charges déductibles.",
    cehr.contribution > 0
      ? `Contribution exceptionnelle sur les hauts revenus : ${eur(cehr.contribution)}, assise sur un revenu fiscal de référence de ${eur(rfr)} (art. 223 sexies CGI).`
      : `Contribution exceptionnelle sur les hauts revenus non due : le revenu fiscal de référence (${eur(rfr)}) reste sous le seuil de ${eur(seuilCehr)}.`,
    "Calcul indicatif : hors réductions et crédits d'impôt, et hors imposition propre des revenus soumis au prélèvement forfaitaire, seulement estimée ici pour apprécier la contribution différentielle.",
  ];
  if (r.decote > 0) notes.push(`Décote appliquée : −${eur(r.decote)} (art. 197-4 CGI).`);
  if (r.plafonnementQf > 0)
    notes.push(`Plafonnement du quotient familial : +${eur(r.plafonnementQf)} d'impôt (art. 197-2).`);

  // Ce qu'il reste avant de changer de tranche : la marge de manœuvre que le CGP
  // cherche avant d'arbitrer une prime, un rachat ou un versement déductible.
  // Les bornes viennent de fiscal.ts, jamais recopiées ici (cf. baremeTranches).
  // Quotient plafonné : la tranche se lit sur les parts de base (`partsMarginales`),
  // comme la TMI, sinon la marge annoncée serait celle d'un barème qui ne s'applique pas.
  const partsTranche = r.partsMarginales;
  const quotient = partsTranche > 0 ? revenuNet / partsTranche : revenuNet;
  const tranches = baremeTranches(millesime);
  const iSuivante = tranches.findIndex((t) => quotient < t.jusqua);
  const borne = iSuivante >= 0 ? tranches[iSuivante].jusqua : Infinity;
  const tauxSuivant = iSuivante >= 0 ? tranches[iSuivante + 1]?.taux : undefined;
  const margeAvantTranche = Number.isFinite(borne) ? (borne - quotient) * partsTranche : null;
  // Ce qui reste au foyer se mesure sur l'impôt TOTAL, contribution comprise.
  const revenuNetApresImpot = revenuNet - impotTotal;

  const diagnostics: CalcDiagnostic[] = [];

  if (r.impot === 0) {
    diagnostics.push({
      label: "Foyer non imposable.",
      detail:
        r.decote > 0
          ? `L'impôt est effacé par la décote (${eur(r.decote)}). Un revenu supplémentaire ferait apparaître l'impôt plus vite que son taux affiché.`
          : "Le revenu par part reste sous le seuil d'entrée du barème.",
      tone: "ok",
    });
  } else {
    diagnostics.push({
      label: `Chaque euro supplémentaire est taxé à ${pct(r.tmi * 100)}.`,
      detail: `Le taux moyen n'est que de ${pct(r.tauxMoyen * 100)} : c'est la TMI, pas lui, qui mesure l'intérêt d'une déduction. 1 000 € versés sur un PER économiseraient ${eur(1000 * r.tmi)}.`,
      tone: r.tmi >= 0.41 ? "warn" : "ok",
    });
  }

  if (margeAvantTranche != null && margeAvantTranche > 0 && r.impot > 0 && tauxSuivant != null) {
    diagnostics.push({
      label: `${eur(margeAvantTranche)} avant la tranche supérieure.`,
      detail: `Au-delà, le foyer passe à ${pct(tauxSuivant * 100)}. Une prime ou une plus-value de ce montant reste taxée à la tranche actuelle.`,
      tone: "ok",
    });
  }

  if (r.plafonnementQf > 0) {
    diagnostics.push({
      label: "Quotient familial plafonné.",
      detail: `L'avantage des demi-parts enfants est écrêté de ${eur(r.plafonnementQf)}. Au-delà de ce plafond, un enfant supplémentaire ne réduit plus l'impôt à proportion.`,
      tone: "warn",
    });
  }

  if (cehr.contribution > 0) {
    const tauxMarginalCehr = cehr.detail[cehr.detail.length - 1]?.taux ?? 0;
    diagnostics.push({
      label: `${eur(cehr.contribution)} de contribution sur les hauts revenus s'ajoutent.`,
      detail: `Elle porte sur le revenu fiscal de référence au-delà de ${eur(seuilCehr)}, à ${pct(tauxMarginalCehr * 100)} sur la dernière fraction. L'impôt total du foyer atteint ${eur(impotTotal)} : c'est ce chiffre, pas celui du seul barème, qu'il faut confronter à un arbitrage de rémunération ou de cession.`,
      tone: "bad",
    });
  }

  if (cdhr.contribution > 0) {
    diagnostics.push({
      label: `${eur(cdhr.contribution)} de contribution différentielle portent l'impôt au plancher de 20 %.`,
      detail: `La contribution différentielle garantit une imposition minimale de ${pct(20)} du revenu de référence. Le foyer n'acquitte que ${eur(cdhr.impositionRetenue)} sur les ${eur(cdhr.cible)} attendus : l'écart est appelé.${cdhr.dansLeLissage ? " Le foyer se situe dans la zone de lissage, où la cible croît de 82,5 % par euro de revenu supplémentaire : chaque euro gagné en coûte plus de quatre-vingts centimes." : ""} Elle frappe surtout les revenus passés par le prélèvement forfaitaire, taxés à 12,8 % seulement.`,
      tone: "bad",
    });
  } else if (rfr > (situation === "couple" ? 500_000 : 250_000)) {
    diagnostics.push({
      label: "Contribution différentielle non due : l'impôt atteint déjà le plancher.",
      detail: `Le foyer acquitte ${eur(cdhr.impositionRetenue)}, au-dessus des ${eur(cdhr.cible)} correspondant à 20 % du revenu de référence. Un arbitrage qui ferait basculer des revenus du barème vers le prélèvement forfaitaire pourrait déclencher cette contribution : elle se vérifie AVANT l'opération.`,
      tone: "ok",
    });
  }

  if (cehr.contribution === 0 && rfr > seuilCehr * 0.85 && rfr > 0) {
    diagnostics.push({
      label: `${eur(seuilCehr - rfr)} avant la contribution sur les hauts revenus.`,
      detail: `Au-delà de ${eur(seuilCehr)} de revenu fiscal de référence, 3 % s'ajoutent à l'impôt, puis 4 % au double du seuil. Une plus-value ou un dividende exceptionnel peut faire basculer le foyer sur l'année.`,
      tone: "warn",
    });
  }

  return {
    kpis: [
      {
        // Quand la contribution est due, le chiffre qui répond à « combien je
        // paie » est le TOTAL : afficher le seul barème laisserait le client
        // découvrir la différence sur son avis d'imposition.
        label: cdhr.contribution > 0
          ? "Impôt total (barème + CEHR + CDHR)"
          : cehr.contribution > 0
            ? "Impôt total (barème + CEHR)"
            : "Impôt sur le revenu",
        value: eur(impotTotal),
        tone: impotTotal > 0 ? ("bad" as const) : ("ok" as const),
      },
      ...(cehr.contribution > 0
        ? [
            { label: "Dont barème", value: eur(r.impot) },
            { label: "Dont contribution hauts revenus", value: eur(cehr.contribution), tone: "bad" as const },
          ]
        : []),
      ...(cdhr.contribution > 0
        ? [{ label: "Dont contribution différentielle", value: eur(cdhr.contribution), tone: "bad" as const }]
        : []),
      {
        label: "Tranche marginale (TMI)",
        value: pct(r.tmi * 100),
      },
      {
        label: "Taux moyen",
        value: pct(r.tauxMoyen * 100),
      },
      {
        label: "Revenu après impôt",
        value: eur(revenuNetApresImpot),
      },
      {
        label: "Quotient familial",
        value: `${parts.toLocaleString("fr-FR")} part${parts > 1 ? "s" : ""}`,
      },
      ...(margeAvantTranche != null && margeAvantTranche > 0
        ? [{
            label: "Avant la tranche suivante",
            value: eur(margeAvantTranche),
          }]
        : []),
    ],
    diagnostics,
    charts: [
      ...(detail.length > 0
        ? [{
            type: "progress" as const,
            title: "Impôt par tranche",
            items: detail.map((d) => ({ label: `${d.tranche} · ${pct(d.taux * 100)}`, value: d.droits })),
          }]
        : []),
      {
        type: "donut" as const,
        title: "Ce que devient le revenu imposable",
        items: [
          { label: "Conservé", value: Math.max(0, revenuNetApresImpot) },
          { label: "Impôt (barème)", value: r.impot },
          { label: "Contribution hauts revenus", value: cehr.contribution },
        ].filter((i) => i.value > 0),
      },
    ],
    tables: [
      {
        title: "Barème appliqué au foyer",
        columns: ["Tranche (par part × parts)", "Taux", "Assiette", "Impôt"],
        rows: detail.map((d) => [d.tranche, pct(d.taux * 100), eur(d.assiette), eur(d.droits)]),
        total: ["Impôt dû", "", "", eur(r.impot)],
      },
      ...(cdhr.contribution > 0
        ? [
            {
              title: "Contribution différentielle : le plancher de 20 %",
              columns: ["Poste", "Montant"],
              rows: [
                ["Revenu fiscal de référence", eur(rfr)],
                [cdhr.dansLeLissage ? "Imposition cible (zone de lissage, 82,5 %)" : "Imposition cible (20 % du revenu)", eur(cdhr.cible)],
                ["Imposition déjà acquittée, majorations comprises", `− ${eur(cdhr.impositionRetenue)}`],
              ],
              total: ["Contribution différentielle", eur(cdhr.contribution)],
            },
          ]
        : []),
      ...(cehr.contribution > 0
        ? [
            {
              title: "Contribution exceptionnelle sur les hauts revenus",
              columns: ["Fraction du revenu fiscal de référence", "Taux", "Assiette", "Contribution"],
              rows: cehr.detail.map((d) => [d.tranche, pct(d.taux * 100), eur(d.assiette), eur(d.droits)]),
              total: ["Impôt total du foyer", "", "", eur(impotTotal)],
            },
          ]
        : []),
    ],
    notes,
    refs: [
      "Art. 197 CGI",
      `Barème ${millesime} (revenus ${millesime - 1})`,
      ...(cehr.contribution > 0 ? ["Art. 223 sexies CGI"] : []),
      ...(cdhr.contribution > 0 ? ["Art. 224 CGI"] : []),
    ],
    // La TMI du foyer garde exactement le même sens partout (plus-value, SCPI,
    // LMNP, déficit foncier la réclament) : c'est la grandeur que ce simulateur
    // apporte aux suivants, et qu'il fallait sinon relire à l'écran pour la
    // retaper.
    produced: { tmi_pct: r.tmi * 100 },
  };
}

const def: SimulateurDef = {
  id: "impot-revenu",
  title: "Impôt sur le revenu et TMI",
  description:
    "Impôt du foyer, tranche marginale (TMI) et taux moyen à partir du revenu net imposable et du quotient familial (barème progressif, décote, plafonnement).",
  category: "fiscalite",
  aliases: [
    "impôt sur le revenu",
    "IR",
    "TMI",
    "tranche marginale",
    "barème IR",
    "quotient familial",
    "combien d'impôt",
    "taux d'imposition",
  ],
  related: ["per-economie-impot", "pv-mobiliere"],
  fields: [
    {
      key: "revenu_net_imposable",
      semantic: "revenu_imposable",
      label: "Revenu net imposable du foyer",
      type: "eur",
      default: 50_000,
      min: 0,
      help: "Après abattement de 10 % (ou frais réels).",
    },
    {
      key: "situation",
      label: "Situation",
      type: "enum",
      default: "seul",
      options: [
        { value: "seul", label: "Célibataire / divorcé / veuf" },
        { value: "couple", label: "Marié / pacsé (imposition commune)" },
      ],
    },
    { key: "enfants", semantic: "enfants_a_charge", label: "Enfants à charge", type: "int", default: 0, min: 0, max: 12 },
    {
      key: "autres_revenus_rfr",
      label: "Autres revenus entrant au revenu fiscal de référence",
      type: "eur",
      default: 0,
      min: 0,
      required: false,
      help: "Dividendes et plus-values soumis au PFU, revenus exonérés : ils sortent du barème mais comptent pour la contribution sur les hauts revenus.",
    },
    {
      key: "parent_isole",
      label: "Parent isolé (élève seul ses enfants)",
      type: "bool",
      default: false,
      required: false,
      showIf: (v) => v.situation === "seul" && num(v, "enfants") > 0,
      help: "Demi-part supplémentaire (case T).",
    },
    {
      key: "millesime",
      label: "Année d'imposition",
      type: "enum",
      default: String(DEFAULT_MILLESIME),
      required: false,
      options: [
        { value: "2026", label: "2026 (revenus 2025)" },
        { value: "2025", label: "2025 (revenus 2024)" },
      ],
    },
  ],
  compute,
};

export default def;
