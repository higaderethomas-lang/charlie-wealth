// Apport-cession (art. 150-0 B ter CGI) : apporter ses titres à une holding
// avant de les vendre, pour mettre la plus-value en REPORT d'imposition.
//
// Le montage le plus puissant du conseil au dirigeant, et le plus contraignant.
// Ce que le simulateur chiffre :
//   • l'impôt DIFFÉRÉ, qui reste disponible pour investir — l'équivalent d'un
//     prêt sans intérêt de l'État, dont la valeur se mesure au rendement qu'il
//     produit pendant le report ;
//   • l'obligation de RÉINVESTISSEMENT, qui immobilise l'essentiel du produit
//     de cession dans des actifs éligibles pendant cinq ans ;
//   • ce qui reste réellement LIBRE, et que le dirigeant croit souvent être la
//     totalité du prix.
//
// 🛑 LA LOI DE FINANCES 2026 A DURCI LE DISPOSITIF pour les cessions réalisées
// à compter du 21 février 2026 : quota de réinvestissement porté de 60 % à
// 70 %, délai de réinvestissement allongé de deux à trois ans, et conservation
// des actifs réinvestis uniformisée à cinq ans. Un dossier monté sur l'ancien
// régime n'a plus les mêmes marges.
//
// 🛑 LE REPORT N'EST PAS UNE EXONÉRATION. L'impôt reste dû, et il redevient
// exigible à la moindre rupture. Seuls le décès et une donation suivie d'une
// conservation suffisante le purgent (cas hors périmètre, non simulé).
//
// 100 % déterministe.

import type { SimulateurDef, CalcValues, CalcDiagnostic } from "../types";
import { eur, pct, num, str } from "../types";
import { PFU_IR, PS_TAUX_MOBILIER, computeCehr, computeCdhr, type SituationFamiliale } from "../fiscal";

/** Régime applicable, selon la date de la cession par la holding. */
export type RegimeApportCession = "avant_2026" | "depuis_2026";

export interface ParamsRegime {
  /** Quota du prix de cession à réinvestir dans des actifs éligibles. */
  quota: number;
  /** Délai pour réinvestir, en années, à compter de la cession. */
  delaiReinvestissement: number;
  /** Durée de conservation des actifs réinvestis, en années. */
  conservation: number;
}

/**
 * Paramètres du réinvestissement selon le régime.
 *
 * Le durcissement du 21/02/2026 se lit dans les trois chiffres à la fois : il
 * ne s'agit pas seulement d'un quota relevé, mais d'un dispositif qui immobilise
 * davantage, plus longtemps.
 */
export function paramsRegime(regime: RegimeApportCession): ParamsRegime {
  return regime === "depuis_2026"
    ? { quota: 0.7, delaiReinvestissement: 3, conservation: 5 }
    : { quota: 0.6, delaiReinvestissement: 2, conservation: 5 };
}

/** Délai, à compter de l'apport, au-delà duquel aucun réinvestissement n'est exigé. */
export const DELAI_CESSION_LIBRE = 3;

export interface ApportCessionResult {
  plusValue: number;
  /** Impôt qui serait dû sur une cession DIRECTE, sans holding. */
  impotDirect: number;
  /** Dont contribution sur les hauts revenus. */
  cehr: number;
  /** Dont contribution différentielle (art. 224). */
  cdhr: number;
  /** Impôt mis en report : le même montant, mais différé. */
  impotReporte: number;
  /** Trésorerie dont dispose la holding après cession. */
  tresorerieHolding: number;
  /** Montant que la holding doit réinvestir dans des actifs éligibles. */
  aReinvestir: number;
  /** Quote-part réellement libre d'affectation. */
  libre: number;
  /** Capital disponible pour investir en cession directe (après impôt). */
  disponibleDirect: number;
}

export function calculerApportCession(params: {
  prixCession: number;
  prixAcquisition: number;
  cessionDansLesTroisAns: boolean;
  regime: RegimeApportCession;
  situation: SituationFamiliale;
  autresRevenus: number;
}): ApportCessionResult {
  const { prixCession, prixAcquisition, cessionDansLesTroisAns, regime, situation, autresRevenus } = params;

  const plusValue = Math.max(0, prixCession - prixAcquisition);
  // Cession directe : prélèvement forfaitaire, plus les deux contributions sur
  // les hauts revenus, qu'une cession de cette taille déclenche presque
  // toujours.
  const pfu = plusValue * (PFU_IR + PS_TAUX_MOBILIER);
  const rfr = autresRevenus + plusValue;
  const cehr = computeCehr(rfr, situation).contribution;
  // 🛑 La contribution différentielle vise précisément ce cas : une plus-value
  // au prélèvement forfaitaire de 12,8 % laisse le taux moyen du foyer sous le
  // plancher de 20 % du revenu de référence. L'omettre sous-estimait le coût de
  // la cession directe, donc SOUS-VENDAIT le report — le montage paraissait
  // moins avantageux qu'il ne l'est. Les prélèvements sociaux n'entrent pas
  // dans l'imposition déjà acquittée au sens de l'article 224.
  const cdhr = computeCdhr({
    rfr,
    situation,
    impotRevenu: 0,
    cehr,
    prelevementsLiberatoires: plusValue * PFU_IR,
  }).contribution;
  const impotDirect = pfu + cehr + cdhr;

  const p = paramsRegime(regime);
  // La holding encaisse le prix SANS fiscalité : son prix de revient est la
  // valeur d'apport. C'est là que naît l'écart de trésorerie avec une cession
  // directe, et c'est tout l'objet du montage.
  const tresorerieHolding = prixCession;
  const aReinvestir = cessionDansLesTroisAns ? prixCession * p.quota : 0;

  return {
    plusValue,
    impotDirect,
    cehr,
    cdhr,
    impotReporte: impotDirect,
    tresorerieHolding,
    aReinvestir,
    libre: tresorerieHolding - aReinvestir,
    disponibleDirect: prixCession - impotDirect,
  };
}

function compute(v: CalcValues) {
  const prixCession = num(v, "prix_cession");
  const prixAcquisition = num(v, "prix_acquisition");
  const cessionDansLesTroisAns = str(v, "delai_cession") !== "apres";
  const regime = (str(v, "regime") || "depuis_2026") as RegimeApportCession;
  const situation = (str(v, "situation") || "seul") as SituationFamiliale;
  const autresRevenus = num(v, "autres_revenus");
  const rendement = num(v, "rendement") / 100;
  const dureeReport = num(v, "duree_report");

  const r = calculerApportCession({
    prixCession, prixAcquisition, cessionDansLesTroisAns, regime, situation, autresRevenus,
  });
  const p = paramsRegime(regime);

  // La valeur du report : ce que l'impôt différé produit tant qu'il travaille.
  // C'est le seul gain CHIFFRABLE du montage — le reste est du différé.
  const gainReport = r.impotReporte * (Math.pow(1 + rendement, Math.max(0, dureeReport)) - 1);
  const ecartCapital = r.tresorerieHolding - r.disponibleDirect;
  const tauxImpotDirect = r.plusValue > 0 ? (r.impotDirect / r.plusValue) * 100 : 0;

  const diagnostics: CalcDiagnostic[] = [];

  if (r.plusValue <= 0) {
    diagnostics.push({
      label: "Aucune plus-value à mettre en report.",
      detail: "Le prix de cession ne dépasse pas le prix d'acquisition : le montage n'a pas d'objet fiscal. Il peut garder un intérêt d'organisation patrimoniale, pas de différé d'impôt.",
      tone: "warn",
    });
  } else {
    diagnostics.push({
      label: `${eur(r.impotReporte)} d'impôt différés, pas effacés.`,
      detail: `Une cession directe coûterait ${eur(r.impotDirect)} immédiatement, soit ${pct(tauxImpotDirect)} de la plus-value${r.cehr + r.cdhr > 0 ? `, dont ${eur(r.cehr + r.cdhr)} de contributions sur les hauts revenus` : ""}. Le report laisse ces sommes travailler, mais la dette fiscale reste inscrite et redevient exigible à la moindre rupture.`,
      tone: "ok",
    });
    diagnostics.push({
      label: `La holding investit ${eur(ecartCapital)} de plus qu'un particulier.`,
      detail: `${eur(r.tresorerieHolding)} de trésorerie contre ${eur(r.disponibleDirect)} après impôt en cession directe. Placés à ${pct(rendement * 100)} pendant ${dureeReport} ans, ces ${eur(r.impotReporte)} d'impôt différés produisent ${eur(gainReport)} : c'est la valeur réelle du montage, et elle se mesure, elle ne se proclame pas.`,
      tone: "ok",
    });
  }

  if (cessionDansLesTroisAns) {
    diagnostics.push({
      label: `${eur(r.aReinvestir)} doivent être réinvestis, soit ${pct(p.quota * 100)} du prix.`,
      detail: `La cession intervenant moins de ${DELAI_CESSION_LIBRE} ans après l'apport, le maintien du report suppose de réinvestir ce quota dans une activité éligible sous ${p.delaiReinvestissement} ans, et de conserver les actifs ${p.conservation} ans. Il ne reste que ${eur(r.libre)} réellement libres d'affectation : c'est le chiffre que le dirigeant confond avec le prix de vente.`,
      tone: "bad",
    });
    if (regime === "depuis_2026") {
      diagnostics.push({
        label: "Le régime s'est durci le 21 février 2026.",
        detail: `Le quota est passé de 60 % à 70 %, le délai de réinvestissement de deux à trois ans, et la conservation des actifs réinvestis est uniformisée à cinq ans. Les activités de marchand de biens et de promotion immobilière sont désormais exclues du remploi. Un dossier bâti sur l'ancien régime doit être rejoué.`,
        tone: "warn",
      });
    }
    diagnostics.push({
      label: "Le remploi échoue plus souvent que le montage.",
      detail: `La cause la plus fréquente de remise en cause n'est pas un abus, c'est l'absence de cible éligible identifiée dans le délai. ${eur(r.aReinvestir)} à placer sous ${p.delaiReinvestissement} ans se préparent AVANT la cession, pas après.`,
      tone: "bad",
    });
  } else {
    diagnostics.push({
      label: `Cession au-delà de ${DELAI_CESSION_LIBRE} ans : aucun réinvestissement imposé.`,
      detail: `La holding dispose librement des ${eur(r.tresorerieHolding)}. Conserver les titres trois ans après l'apport avant de vendre est la façon la plus simple de s'affranchir du quota, encore faut-il que le calendrier de la cession le permette, ce qui dépend de l'acquéreur.`,
      tone: "ok",
    });
  }


  diagnostics.push({
    label: "Un transfert de domicile hors de France réveille l'impôt.",
    detail: "Le départ à l'étranger met fin au report et croise le régime de l'exit tax. Pour un dirigeant qui envisage de s'expatrier après sa cession, le montage doit être arbitré avant l'apport, pas après.",
    tone: "warn",
  });

  return {
    kpis: [
      { label: "Impôt mis en report", value: eur(r.impotReporte), tone: "ok" as const },
      { label: "Trésorerie de la holding", value: eur(r.tresorerieHolding) },
      { label: "Disponible en cession directe", value: eur(r.disponibleDirect) },
      { label: "À réinvestir obligatoirement", value: eur(r.aReinvestir), tone: r.aReinvestir > 0 ? ("bad" as const) : ("ok" as const) },
      { label: "Réellement libre", value: eur(r.libre) },
      { label: `Gain du report sur ${dureeReport} ans`, value: eur(gainReport), tone: "ok" as const },
    ],
    diagnostics,
    charts: [
      {
        type: "bar" as const,
        title: "Capital disponible après la cession",
        items: [
          { label: "Cession directe", value: r.disponibleDirect },
          { label: "Apport-cession", value: r.tresorerieHolding },
        ],
      },
      ...(cessionDansLesTroisAns && r.tresorerieHolding > 0
        ? [{
            type: "progress" as const,
            title: `Ce que la holding peut vraiment affecter, sur ${eur(r.tresorerieHolding)}`,
            max: r.tresorerieHolding,
            maxLabel: "Prix de cession",
            items: [
              { label: `Réinvestissement imposé (${pct(p.quota * 100)})`, value: r.aReinvestir },
              { label: "Quote-part libre", value: r.libre },
            ],
          }]
        : []),
      {
        type: "waterfall" as const,
        title: "Cession directe : du prix au capital investissable",
        start: { label: "Prix de cession", value: prixCession },
        items: [
          { label: "Prélèvement forfaitaire", value: -(r.impotDirect - r.cehr - r.cdhr) },
          ...(r.cehr > 0 ? [{ label: "Contribution hauts revenus", value: -r.cehr }] : []),
          ...(r.cdhr > 0 ? [{ label: "Contribution différentielle", value: -r.cdhr }] : []),
        ],
        endLabel: "Capital disponible",
      },
    ],
    tables: [
      {
        title: "Cession directe ou apport-cession",
        columns: ["Poste", "Cession directe", "Apport-cession"],
        rows: [
          ["Prix de cession", eur(prixCession), eur(prixCession)],
          ["Impôt payé immédiatement", eur(r.impotDirect), eur(0)],
          ["Impôt en report", eur(0), eur(r.impotReporte)],
          ["Capital disponible", eur(r.disponibleDirect), eur(r.tresorerieHolding)],
          ["Dont contraint par le remploi", eur(0), eur(r.aReinvestir)],
        ],
        total: ["Réellement libre d'affectation", eur(r.disponibleDirect), eur(r.libre)],
      },
      {
        title: "Obligations du remploi selon le régime",
        columns: ["Règle", "Avant le 21/02/2026", "Depuis le 21/02/2026"],
        rows: [
          ["Quota de réinvestissement", "60 %", "70 %"],
          ["Délai pour réinvestir", "2 ans", "3 ans"],
          ["Conservation des actifs", "5 ans", "5 ans"],
        ],
        total: ["Régime retenu", regime === "avant_2026" ? "Appliqué" : "", regime === "depuis_2026" ? "Appliqué" : ""],
      },
    ],
    notes: [
      `Plus-value d'apport de ${eur(r.plusValue)}, mise en report d'imposition (art. 150-0 B ter CGI).`,
      `Impôt de comparaison : prélèvement forfaitaire de ${pct((PFU_IR + PS_TAUX_MOBILIER) * 100)}${r.cehr > 0 ? `, plus ${eur(r.cehr)} de contribution exceptionnelle (art. 223 sexies)` : ""}${r.cdhr > 0 ? ` et ${eur(r.cdhr)} de contribution différentielle (art. 224), qui porte l'imposition au plancher de 20 % du revenu de référence, prélèvements sociaux exclus du calcul` : ""}. L'option barème n'est pas simulée.`,
      cessionDansLesTroisAns
        ? `Cession par la holding moins de ${DELAI_CESSION_LIBRE} ans après l'apport : réinvestissement de ${pct(p.quota * 100)} du prix dans une activité éligible sous ${p.delaiReinvestissement} ans, conservation ${p.conservation} ans.`
        : `Cession plus de ${DELAI_CESSION_LIBRE} ans après l'apport : aucune obligation de remploi.`,
      "Conditions non vérifiables par le calcul : contrôle de la holding par l'apporteur, siège en France ou dans l'Union, assujettissement à l'impôt sur les sociétés, éligibilité effective des cibles de remploi.",
      "Les cas d'extinction du report ne sont pas simulés. Il tombe en cas de transfert du domicile fiscal hors de France.",
      "Le gain du report suppose que l'impôt différé est effectivement investi au rendement retenu, et que rien ne vient remettre le report en cause.",
    ],
    refs: ["Art. 150-0 B ter CGI", "Art. 200 A CGI", "Art. 223 sexies CGI"],
    produced: { capital_initial: r.libre },
  };
}

const def: SimulateurDef = {
  id: "apport-cession",
  title: "Apport-cession : report d'imposition",
  description:
    "Apport de titres à une holding avant cession (art. 150-0 B ter) : impôt mis en report, obligation de réinvestissement, quote-part réellement libre et valeur du différé.",
  category: "fiscalite",
  aliases: [
    "apport-cession",
    "apport cession",
    "150-0 B ter",
    "report d'imposition",
    "holding avant cession",
    "apporter ses titres",
    "remploi",
    "réinvestissement holding",
    "vendre via une holding",
  ],
  related: ["cession-entreprise", "comparateur-enveloppes", "remuneration-dirigeant"],
  fields: [
    { key: "prix_cession", label: "Prix de cession des titres", type: "eur", default: 3_000_000, min: 0 },
    { key: "prix_acquisition", label: "Prix d'acquisition des titres", type: "eur", default: 100_000, min: 0 },
    {
      key: "delai_cession",
      label: "Cession par la holding",
      type: "enum",
      default: "avant",
      options: [
        { value: "avant", label: "Moins de 3 ans après l'apport" },
        { value: "apres", label: "Plus de 3 ans après l'apport" },
      ],
      help: "Au-delà de trois ans, aucune obligation de réinvestissement.",
    },
    {
      key: "regime",
      label: "Régime applicable",
      type: "enum",
      default: "depuis_2026",
      options: [
        { value: "depuis_2026", label: "Cession depuis le 21/02/2026 (70 %, 3 ans)" },
        { value: "avant_2026", label: "Cession avant le 21/02/2026 (60 %, 2 ans)" },
      ],
      showIf: (v) => (v.delai_cession ?? "avant") === "avant",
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
      help: "Commande les seuils de la contribution sur les hauts revenus.",
    },
    {
      key: "autres_revenus",
      label: "Autres revenus du foyer",
      type: "eur",
      default: 0,
      min: 0,
      required: false,
      help: "S'ajoutent à la plus-value pour apprécier la contribution sur les hauts revenus.",
    },
    {
      key: "rendement",
      semantic: "rendement_annuel_pct",
      label: "Rendement de la trésorerie réinvestie",
      type: "pct",
      default: 5,
      help: "Sert à chiffrer ce que produit l'impôt différé pendant le report.",
    },
    {
      key: "duree_report",
      label: "Durée du report envisagée (années)",
      type: "int",
      default: 10,
      min: 1,
      max: 40,
      help: "Horizon retenu pour le montage.",
    },
  ],
  compute,
};

export default def;
