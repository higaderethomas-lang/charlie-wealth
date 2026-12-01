// Cession d'entreprise : imposition de la plus-value de cession de titres, avec
// l'abattement fixe de 500 000 € du dirigeant partant à la retraite (art. 150-0
// D ter CGI). C'est l'opération d'une vie pour le client, et la seule où l'écart
// entre deux régimes se compte en centaines de milliers d'euros.
//
// Trois pièges que ce simulateur existe pour éviter :
//   • l'abattement de 500 000 € ne porte QUE sur l'impôt sur le revenu. Les
//     prélèvements sociaux restent dus sur la plus-value ENTIÈRE — un client
//     qui a lu « 500 000 € exonérés » découvre sinon la note à la déclaration ;
//   • il ne se cumule PAS avec l'abattement proportionnel pour durée de
//     détention : il faut choisir, et le choix dépend du montant ;
//   • la contribution exceptionnelle sur les hauts revenus s'ajoute presque
//     toujours, une cession poussant mécaniquement le revenu fiscal de
//     référence au-delà de 250 000 €.
//
// 100 % déterministe. Barèmes dans fiscal.ts, jamais recopiés ici.

import type { SimulateurDef, CalcValues, CalcDiagnostic, CalcChart } from "../types";
import { eur, pct, num, str, bool } from "../types";
import {
  PFU_IR,
  PS_TAUX_MOBILIER,
  CSG_DEDUCTIBLE,
  computeCehr,
  computeCdhr,
  abattementDureeMobiliere,
  type SituationFamiliale,
} from "../fiscal";

/**
 * Abattement fixe du dirigeant partant à la retraite (art. 150-0 D ter).
 * Prorogé par la loi de finances 2026 pour les cessions réalisées jusqu'au
 * 31 décembre 2031.
 */
export const ABATTEMENT_DIRIGEANT = 500_000;
const ABATTEMENT_DIRIGEANT_ECHEANCE = "31/12/2031";

export interface RegimeCession {
  nom: string;
  /** Abattement retenu sur l'assiette d'IR. */
  abattement: number;
  baseIr: number;
  ir: number;
  ps: number;
  /** Économie d'IR de l'année suivante liée à la CSG déductible (option barème). */
  csgDeductible: number;
  impot: number;
  net: number;
  /** Barème progressif (`true`) ou prélèvement forfaitaire libératoire. */
  auBareme: boolean;
}

/**
 * Imposition d'une plus-value de cession de titres sous un régime donné.
 *
 * 🛑 `ps` se calcule TOUJOURS sur la plus-value brute : aucun des abattements
 * — ni le fixe de 500 000 €, ni le proportionnel pour durée — ne réduit
 * l'assiette des prélèvements sociaux. C'est l'erreur que fait le client, et
 * souvent le simulateur généraliste.
 */
export function imposerCession(params: {
  plusValue: number;
  /** Fraction abattue de l'assiette d'IR (0 à 1). */
  abattementProportionnel: number;
  /** Abattement fixe en euros, imputé avant le proportionnel. */
  abattementFixe: number;
  /** `null` pour le PFU, sinon la TMI du foyer (option barème). */
  tmi: number | null;
  nom: string;
}): RegimeCession {
  const { plusValue, abattementProportionnel, abattementFixe, tmi, nom } = params;
  const pv = Math.max(0, plusValue);

  // L'abattement fixe s'impute EN PREMIER, le proportionnel sur le reliquat
  // (BOI-RPPM-PVBMI-20-40-10-20). L'ordre inverse gonflerait l'assiette.
  const apresFixe = Math.max(0, pv - abattementFixe);
  const abattuProportionnel = apresFixe * abattementProportionnel;
  const baseIr = apresFixe - abattuProportionnel;
  const abattement = pv - baseIr;

  const ir = tmi == null ? baseIr * PFU_IR : baseIr * tmi;
  const ps = pv * PS_TAUX_MOBILIER;
  // La CSG n'est déductible qu'au barème, et à proportion de l'assiette
  // réellement soumise à l'impôt sur le revenu.
  const csgDeductible = tmi == null ? 0 : baseIr * CSG_DEDUCTIBLE * tmi;
  const impot = ir + ps - csgDeductible;

  return { nom, abattement, baseIr, ir, ps, csgDeductible, impot, net: pv - impot, auBareme: tmi != null };
}

function compute(v: CalcValues) {
  const prixCession = num(v, "prix_cession");
  const prixAcquisition = num(v, "prix_acquisition");
  const fraisCession = num(v, "frais_cession");
  const dirigeantRetraite = bool(v, "dirigeant_retraite");
  const titresPre2018 = bool(v, "titres_pre_2018");
  const dureeDetention = num(v, "duree_detention");
  const tmi = num(v, "tmi") / 100;
  const situation = (str(v, "situation") || "seul") as SituationFamiliale;
  const autresRevenus = num(v, "autres_revenus");

  // Les frais de cession (mandat, audit, avocat) viennent en déduction du prix.
  const plusValue = Math.max(0, prixCession - prixAcquisition - fraisCession);

  const abattementFixe = dirigeantRetraite ? Math.min(ABATTEMENT_DIRIGEANT, plusValue) : 0;
  const abattementDuree = titresPre2018 ? abattementDureeMobiliere(dureeDetention) : 0;

  // Quatre régimes possibles, mais l'abattement fixe et le proportionnel ne se
  // cumulent jamais : on les met en concurrence plutôt que de trancher pour le
  // client, car le meilleur dépend du montant de la plus-value.
  const regimes: RegimeCession[] = [
    imposerCession({ plusValue, abattementProportionnel: 0, abattementFixe: 0, tmi: null, nom: "PFU (31,4 %)" }),
    ...(dirigeantRetraite
      ? [imposerCession({ plusValue, abattementProportionnel: 0, abattementFixe, tmi: null, nom: "PFU + abattement dirigeant" })]
      : []),
    imposerCession({ plusValue, abattementProportionnel: 0, abattementFixe: 0, tmi, nom: "Barème" }),
    ...(dirigeantRetraite
      ? [imposerCession({ plusValue, abattementProportionnel: 0, abattementFixe, tmi, nom: "Barème + abattement dirigeant" })]
      : []),
    ...(abattementDuree > 0
      ? [imposerCession({ plusValue, abattementProportionnel: abattementDuree, abattementFixe: 0, tmi, nom: `Barème + abattement durée (${pct(abattementDuree * 100)})` })]
      : []),
  ];

  // 🛑 La contribution sur les hauts revenus s'assoit sur le revenu fiscal de
  // référence, et le IV de l'article 1417 y RÉINTÈGRE EXPRESSÉMENT les
  // abattements de l'article 150-0 D ter comme ceux pour durée de détention.
  // L'assiette de la CEHR est donc la plus-value BRUTE, pas la base d'IR : sur
  // une cession à 2 M€, la retenir après abattement minorait la contribution
  // d'une vingtaine de milliers d'euros. L'abattement réduit l'impôt sur le
  // revenu, jamais le seuil d'entrée dans la contribution.
  const rfr = autresRevenus + plusValue;
  const cehr = computeCehr(rfr, situation);

  /**
   * Contribution différentielle due sous un régime donné.
   *
   * 🛑 Les PRÉLÈVEMENTS SOCIAUX n'entrent pas dans l'imposition déjà acquittée
   * au sens de l'article 224 : elle ne retient que l'impôt sur le revenu, la
   * CEHR et les prélèvements forfaitaires libératoires. Les y ajouter effacerait
   * presque toute la contribution.
   */
  const cdhrDe = (r: RegimeCession) =>
    computeCdhr({
      rfr,
      situation,
      impotRevenu: r.auBareme ? r.ir : 0,
      cehr: cehr.contribution,
      prelevementsLiberatoires: r.auBareme ? 0 : r.ir,
    });

  /**
   * 🛑 Le régime retenu se choisit sur l'impôt TOTAL, contributions comprises.
   *
   * La contribution différentielle porte l'imposition à un plancher de 20 % du
   * revenu de référence : elle rend une partie de ce que l'abattement fait
   * gagner. Comparer les régimes sur le seul `impot` désignait donc un gagnant
   * que le total pouvait démentir — et affichait un « meilleur régime » qui ne
   * l'était plus une fois la contribution posée.
   */
  const totalDe = (r: RegimeCession) => r.impot + cehr.contribution + cdhrDe(r).contribution;

  /**
   * À total ÉGAL, on retient le régime le plus abattu.
   *
   * Le cas n'a rien de théorique : quand la contribution différentielle reprend
   * exactement ce que l'abattement fait gagner, les deux régimes tombent au même
   * euro. Sans départage, le premier du tableau l'emportait — le PFU nu — et
   * l'écran cessait d'afficher un abattement auquel le dirigeant a pourtant
   * droit, sans rien lui coûter. On le conserve : à prix identique, il réduit
   * l'impôt sur le revenu, la seule base que d'autres mécanismes regardent.
   */
  const mieuxQue = (b: RegimeCession, a: RegimeCession) => {
    const [tb, ta] = [totalDe(b), totalDe(a)];
    return Math.abs(tb - ta) < 1 ? b.abattement > a.abattement : tb < ta;
  };

  const meilleur = regimes.reduce((a, b) => (mieuxQue(b, a) ? b : a));
  const pire = regimes.reduce((a, b) => (totalDe(b) > totalDe(a) ? b : a));

  const cdhr = cdhrDe(meilleur);
  const impotTotal = totalDe(meilleur);
  const netFinal = plusValue - impotTotal;
  const tauxReel = plusValue > 0 ? (impotTotal / plusValue) * 100 : 0;

  const diagnostics: CalcDiagnostic[] = [];

  if (plusValue <= 0) {
    diagnostics.push({
      label: "Aucune plus-value imposable.",
      detail: `Le prix de cession ne dépasse pas le prix d'acquisition majoré des frais. La moins-value éventuelle s'impute sur les plus-values de même nature de l'année et des dix suivantes.`,
      tone: "ok",
    });
  } else {
    diagnostics.push({
      label: `${meilleur.nom} : ${eur(impotTotal)} d'impôt, soit ${pct(tauxReel)} de la plus-value.`,
      detail: `Le client conserve ${eur(netFinal)} sur ${eur(plusValue)} de gain. L'écart avec le régime le plus coûteux (${pire.nom}) atteint ${eur(totalDe(pire) - impotTotal)} : c'est une décision de déclaration, pas de négociation.`,
      tone: "ok",
    });
  }

  if (dirigeantRetraite && plusValue > 0) {
    // Ce que l'abattement fait VRAIMENT gagner : la différence d'impôt, pas
    // 500 000 €. Le client entend « 500 000 € exonérés » et comprend un chèque.
    const sansAbattement = regimes.find((r) => r.nom === (meilleur.nom.startsWith("PFU") ? "PFU (31,4 %)" : "Barème"))!;
    // Gain mesuré en TOTAL : la contribution différentielle reprend une part de
    // ce que l'abattement fait économiser, et peut l'annuler entièrement.
    const gain = totalDe(sansAbattement) - impotTotal;
    const gainAvantCdhr = sansAbattement.impot - meilleur.impot;
    const reprisParCdhr = gainAvantCdhr - gain;
    // Quand la contribution différentielle reprend TOUT, annoncer « fait gagner
    // 0 € » serait exact et incompréhensible. C'est le résultat le plus
    // contre-intuitif du dossier, et celui que le client doit entendre en clair.
    const neutralise = gain < 1 && reprisParCdhr > 1;
    diagnostics.push({
      label: neutralise
        ? "L'abattement de 500 000 € ne fait plus rien gagner sur ce dossier."
        : `L'abattement de 500 000 € fait gagner ${eur(gain)}, pas 500 000 €.`,
      detail: neutralise
        ? `Il retire bien ${eur(abattementFixe)} de l'assiette de l'impôt sur le revenu, mais la contribution différentielle reprend ${eur(reprisParCdhr)}, exactement l'économie réalisée. En abaissant l'impôt sur le revenu sans réduire le revenu de référence (art. 1417 IV), l'abattement creuse l'écart au plancher de 20 %, que cette contribution comble à l'euro près. L'impôt total est identique avec ou sans lui. Les prélèvements sociaux, eux, restent dus sur la plus-value entière : ${eur(meilleur.ps)} à ${pct(PS_TAUX_MOBILIER * 100)}.`
        : `Il retire ${eur(abattementFixe)} de l'assiette de l'IMPÔT SUR LE REVENU seulement. Les prélèvements sociaux restent dus sur la plus-value entière, soit ${eur(meilleur.ps)} à ${pct(PS_TAUX_MOBILIER * 100)}, abattement ou pas.${reprisParCdhr > 1 ? ` Et la contribution différentielle en reprend ${eur(reprisParCdhr)} : en abaissant l'impôt sur le revenu, l'abattement creuse l'écart au plancher de 20 %, que cette contribution comble.` : ""}`,
      tone: neutralise ? "bad" : "warn",
    });
    diagnostics.push({
      label: "L'abattement se perd si le calendrier dérape.",
      detail: `Cinq ans de direction effective et de détention d'au moins 25 % des droits, cessation des fonctions ET liquidation de la retraite dans les vingt-quatre mois qui encadrent la cession. ${neutralise ? "Sur ce dossier la contribution différentielle en neutralise déjà l'effet, mais le calendrier reste à tenir : il redevient décisif dès que le revenu de référence repasse sous le plancher." : `Un départ à la retraite décalé au-delà de cette fenêtre fait tomber les ${eur(gain)} d'économie.`} Dispositif ouvert jusqu'au ${ABATTEMENT_DIRIGEANT_ECHEANCE}.`,
      tone: "bad",
    });
  }

  if (abattementDuree > 0 && dirigeantRetraite) {
    diagnostics.push({
      label: "Les deux abattements ne se cumulent pas.",
      detail: `L'abattement fixe de 500 000 € et l'abattement proportionnel pour durée de détention s'excluent : il faut choisir. Le tableau ci-dessous les met en concurrence sur ce dossier précis, plutôt que de retenir le plus connu des deux.`,
      tone: "warn",
    });
  }

  if (cehr.contribution > 0) {
    diagnostics.push({
      label: `${eur(cehr.contribution)} de contribution sur les hauts revenus s'ajoutent.`,
      detail: `Une cession pousse presque toujours le revenu fiscal de référence au-delà du seuil : il atteint ${eur(rfr)} cette année. L'abattement de 500 000 € n'y change rien, il est réintégré au revenu de référence (art. 1417 IV) : il réduit l'impôt sur le revenu, jamais cette contribution. Étaler la cession sur deux exercices, quand le repreneur l'accepte, reste le seul vrai levier.`,
      tone: "bad",
    });
  }

  if (cdhr.contribution > 0) {
    diagnostics.push({
      label: `${eur(cdhr.contribution)} de contribution différentielle par-dessus.`,
      detail: `Elle ne s'ajoute pas à un taux, elle COMBLE l'écart : l'article 224 impose un plancher de ${eur(cdhr.cible)} sur ce dossier, contre ${eur(cdhr.impositionRetenue)} déjà acquittés au titre de l'impôt sur le revenu et de la contribution exceptionnelle. C'est le prélèvement forfaitaire à 12,8 % qui l'appelle : une plus-value taxée à taux fixe laisse le taux moyen du foyer sous 20 % du revenu de référence.${cdhr.dansLeLissage ? " Le foyer est dans la zone de lissage, où chaque euro de revenu supplémentaire en appelle 82,5 centimes." : ""} 🛑 Les prélèvements sociaux n'y comptent pas.`,
      tone: "bad",
    });
  }

  if (meilleur.nom.startsWith("Barème")) {
    diagnostics.push({
      label: "L'option barème engage TOUS les revenus du capital de l'année.",
      detail: `Elle est globale et irrévocable : dividendes, intérêts et autres plus-values du foyer y passent aussi. Le gain de ${eur(totalDe(pire) - impotTotal)} affiché ici suppose que le reste du patrimoine n'y perd pas davantage.`,
      tone: "warn",
    });
  }

  const charts: CalcChart[] = [
    {
      type: "waterfall",
      title: "De la plus-value au net encaissé",
      start: { label: "Plus-value", value: plusValue },
      items: [
        { label: "Impôt sur le revenu", value: -meilleur.ir },
        { label: `Prélèvements sociaux (${pct(PS_TAUX_MOBILIER * 100)})`, value: -meilleur.ps },
        ...(cehr.contribution > 0 ? [{ label: "Contribution hauts revenus", value: -cehr.contribution }] : []),
        ...(cdhr.contribution > 0 ? [{ label: "Contribution différentielle", value: -cdhr.contribution }] : []),
        ...(meilleur.csgDeductible > 0 ? [{ label: "CSG déductible", value: meilleur.csgDeductible }] : []),
      ],
      endLabel: "Net encaissé",
    },
    {
      // Contributions comprises : c'est le total qui départage les régimes, et
      // une barre au seul impôt de base laisserait croire à un écart que la
      // contribution différentielle referme.
      type: "bar",
      title: "Impôt comparé, par régime",
      items: regimes.map((r) => ({ label: r.nom, value: totalDe(r) })),
    },
  ];

  return {
    kpis: [
      { label: "Net encaissé", value: eur(netFinal), tone: "ok" as const },
      { label: "Impôt total", value: eur(impotTotal), tone: "bad" as const },
      { label: "Régime retenu", value: meilleur.nom },
      { label: "Taux réel", value: pct(tauxReel) },
      { label: "Plus-value brute", value: eur(plusValue) },
      ...(dirigeantRetraite
        ? [{ label: "Abattement appliqué", value: eur(meilleur.abattement), tone: "ok" as const }]
        : []),
    ],
    diagnostics,
    charts,
    tables: [
      {
        title: "Comparaison des régimes d'imposition",
        columns: ["Régime", "Assiette d'IR", "Impôt sur le revenu", "Prélèvements sociaux", "Contributions", "Impôt total"],
        rows: regimes.map((r) => [
          r.nom,
          eur(r.baseIr),
          eur(r.ir - r.csgDeductible),
          eur(r.ps),
          eur(cehr.contribution + cdhrDe(r).contribution),
          eur(totalDe(r)),
        ]),
        total: [`${meilleur.nom} retenu`, "", "", "", "", eur(impotTotal)],
      },
      {
        title: "Du prix de cession au net",
        columns: ["Poste", "Montant"],
        rows: [
          ["Prix de cession", eur(prixCession)],
          ["Prix d'acquisition", `− ${eur(prixAcquisition)}`],
          ...(fraisCession > 0 ? [["Frais de cession", `− ${eur(fraisCession)}`]] : []),
          ["Plus-value imposable", eur(plusValue)],
          ["Impôt sur le revenu", `− ${eur(meilleur.ir - meilleur.csgDeductible)}`],
          ["Prélèvements sociaux", `− ${eur(meilleur.ps)}`],
          ...(cehr.contribution > 0 ? [["Contribution hauts revenus", `− ${eur(cehr.contribution)}`]] : []),
          ...(cdhr.contribution > 0 ? [["Contribution différentielle", `− ${eur(cdhr.contribution)}`]] : []),
        ],
        total: ["Net encaissé", eur(netFinal)],
      },
    ],
    notes: [
      `Plus-value : ${eur(prixCession)} de prix de cession, moins ${eur(prixAcquisition)} de prix d'acquisition${fraisCession > 0 ? ` et ${eur(fraisCession)} de frais` : ""}.`,
      `Prélèvements sociaux à ${pct(PS_TAUX_MOBILIER * 100)} sur la plus-value ENTIÈRE : aucun abattement ne réduit leur assiette.`,
      dirigeantRetraite
        ? `Abattement fixe de ${eur(ABATTEMENT_DIRIGEANT)} (art. 150-0 D ter), applicable au PFU comme au barème, non cumulable avec l'abattement pour durée de détention. Dispositif ouvert jusqu'au ${ABATTEMENT_DIRIGEANT_ECHEANCE}.`
        : "Abattement fixe de 500 000 € non retenu : il suppose un dirigeant qui cède ses titres à l'occasion de son départ à la retraite.",
      "Hors report d'imposition d'un apport-cession antérieur (art. 150-0 B ter), hors exonération de titres de PME souscrits au capital, hors régime des impatriés.",
      "L'option pour le barème est GLOBALE : elle s'applique à tous les revenus de capitaux mobiliers du foyer sur l'année.",
      ...(cdhr.contribution > 0
        ? [
            `Contribution différentielle (art. 224) : plancher d'imposition de 20 % du revenu de référence, calculé sur l'impôt sur le revenu, la contribution exceptionnelle et les prélèvements forfaitaires. Les PRÉLÈVEMENTS SOCIAUX en sont exclus. Le régime retenu ci-dessus est celui qui minimise l'impôt total, contributions comprises.`,
          ]
        : []),
    ],
    refs: [
      "Art. 150-0 A CGI",
      "Art. 150-0 D ter CGI",
      "Art. 200 A CGI",
      ...(cehr.contribution > 0 ? ["Art. 223 sexies CGI"] : []),
      ...(cdhr.contribution > 0 ? ["Art. 224 CGI", "BOI-IR-CDHR-10"] : []),
    ],
    // La cession alimente la suite du dossier : le net encaissé devient le
    // capital à replacer.
    produced: {
      capital_initial: netFinal,
      tmi_pct: tmi * 100,
    },
  };
}

const def: SimulateurDef = {
  id: "cession-entreprise",
  title: "Cession d'entreprise : imposition de la plus-value",
  description:
    "Impôt sur la cession de titres d'entreprise : PFU ou barème, abattement fixe de 500 000 € du dirigeant partant à la retraite, prélèvements sociaux et contribution sur les hauts revenus.",
  category: "fiscalite",
  aliases: [
    "cession d'entreprise",
    "vendre son entreprise",
    "vendre sa société",
    "céder ses titres",
    "plus-value de cession de titres",
    "abattement dirigeant",
    "abattement 500 000",
    "150-0 D ter",
    "départ à la retraite du dirigeant",
    "vente de parts sociales",
    "cession de parts",
    "combien je touche en vendant ma société",
  ],
  related: ["pv-mobiliere", "impot-revenu", "comparateur-enveloppes"],
  fields: [
    { key: "prix_cession", label: "Prix de cession", type: "eur", default: 2_000_000, min: 0 },
    { key: "prix_acquisition", label: "Prix d'acquisition des titres", type: "eur", default: 100_000, min: 0, help: "Valeur d'origine, ou valeur retenue lors d'une transmission antérieure." },
    { key: "frais_cession", label: "Frais de cession", type: "eur", default: 0, min: 0, required: false, help: "Mandat, audit, honoraires d'avocat : ils viennent en déduction du prix." },
    {
      key: "dirigeant_retraite",
      label: "Dirigeant partant à la retraite",
      type: "bool",
      default: true,
      help: "Ouvre l'abattement fixe de 500 000 € (art. 150-0 D ter), sous conditions de durée de direction, de détention et de calendrier.",
    },
    {
      key: "tmi",
      semantic: "tmi_pct",
      label: "Tranche marginale (TMI)",
      type: "pct",
      default: 41,
      min: 0,
      max: 100,
      help: "Sert à chiffrer l'option barème. Voir le simulateur Impôt sur le revenu.",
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
      help: "Commande les seuils de la contribution sur les hauts revenus (250 000 € / 500 000 €).",
    },
    {
      key: "autres_revenus",
      label: "Autres revenus du foyer (revenu fiscal de référence)",
      type: "eur",
      default: 0,
      min: 0,
      required: false,
      help: "S'ajoutent à la plus-value imposable pour apprécier la contribution sur les hauts revenus.",
    },
    {
      key: "titres_pre_2018",
      label: "Titres acquis avant 2018",
      type: "bool",
      default: false,
      required: false,
      help: "Ouvre l'abattement pour durée de détention, réservé à l'option barème et NON cumulable avec l'abattement dirigeant.",
    },
    {
      key: "duree_detention",
      label: "Durée de détention (années)",
      type: "int",
      default: 10,
      min: 0,
      max: 60,
      required: false,
      showIf: (v) => v.titres_pre_2018 === true,
      help: "Abattement de 50 % de 2 à 8 ans, 65 % au-delà.",
    },
  ],
  compute,
};

export default def;
