// Paramètres fiscaux « qui bougent chaque année » (loi de finances) et calcul de
// l'impôt sur le revenu — SOCLE partagé par les simulateurs Fiscalité et Retraite.
//
// Règle d'or (cf. recherche marché) : tout barème/plafond réindexé annuellement
// est VERSIONNÉ PAR MILLÉSIME ici, jamais codé en dur dans un simulateur. Pour
// mettre à jour l'année prochaine : ajouter une entrée au millésime, ne pas
// toucher aux simulateurs.
//
// Convention de millésime : la clé est l'ANNÉE D'IMPOSITION (déclaration).
//   2025 = revenus 2024 déclarés en 2025 (LF 2025, barème définitif).
//   2026 = revenus 2025 déclarés en 2026 (LF 2026 promulguée le 19/02/2026,
//          barème définitif, indexation +0,9 %). Vérifié sur service-public.gouv.fr
//          et BOFiP le 28/07/2026 : barème, décote et plafond QF confirmés.

import { applyBareme, type Tranche } from "./bareme";

export type Millesime = 2025 | 2026;
export const DEFAULT_MILLESIME: Millesime = 2026;
const PREMIER_MILLESIME: Millesime = 2025;

/**
 * Millésime de barème à appliquer pour une année d'imposition quelconque.
 *
 * Une année proposée à l'écran peut devancer la loi de finances qui la régira
 * (en octobre 2026, « 2027 (revenus 2026) » : celle d'un versement fait cette
 * année). On applique alors le dernier barème voté, et l'écran le dit. En deçà
 * du premier millésime tenu, le premier.
 */
export function millesimeBareme(anneeImposition: number): Millesime {
  if (anneeImposition >= DEFAULT_MILLESIME) return DEFAULT_MILLESIME;
  if (anneeImposition <= PREMIER_MILLESIME) return PREMIER_MILLESIME;
  return anneeImposition as Millesime;
}

/**
 * Années d'imposition proposées, dérivées de la date du jour : celle des revenus
 * de l'année en cours (N+1), celle qu'on déclare cette année (N), et la
 * précédente (N-1). Jamais codées en dur : la liste « 2026, 2025 » ne proposait
 * pas 2027 à qui verse sur un PER en 2026.
 */
export function anneesImposition(aujourdhui: Date = new Date()): number[] {
  const n = aujourdhui.getFullYear();
  return [n + 1, n, n - 1];
}

/** Options du champ « Année d'imposition » : « 2027 (revenus 2026) »… */
export function optionsAnneeImposition(aujourdhui: Date = new Date()): { value: string; label: string }[] {
  return anneesImposition(aujourdhui).map((a) => ({ value: String(a), label: `${a} (revenus ${a - 1})` }));
}

/**
 * Note à afficher quand le barème appliqué n'est pas celui de l'année choisie,
 * `null` sinon.
 */
export function noteBaremeProvisoire(anneeImposition: number): string | null {
  const m = millesimeBareme(anneeImposition);
  if (m === anneeImposition) return null;
  return anneeImposition > m
    ? `Barème ${anneeImposition} pas encore voté : celui de ${m} (revenus ${m - 1}) est appliqué.`
    : `Barème ${anneeImposition} non tenu : celui de ${m} (revenus ${m - 1}) est appliqué.`;
}

// ─── Barème de l'impôt sur le revenu (art. 197 CGI) ──────────────────────────

interface BaremeIrParams {
  tranches: Tranche[];
  /** Décote (art. 197-4) : plafond et taux d'effacement. */
  decote: { plafondSeul: number; plafondCouple: number; taux: number };
  /** Plafonnement du quotient familial : avantage max par demi-part (art. 197-2). */
  plafondDemiPart: number;
}

const BAREME_IR: Record<Millesime, BaremeIrParams> = {
  // Revenus 2024 — LF 2025 (barème définitif).
  2025: {
    tranches: [
      { jusqua: 11_497, taux: 0 },
      { jusqua: 29_315, taux: 0.11 },
      { jusqua: 83_823, taux: 0.3 },
      { jusqua: 180_294, taux: 0.41 },
      { jusqua: Infinity, taux: 0.45 },
    ],
    decote: { plafondSeul: 889, plafondCouple: 1_470, taux: 0.4525 },
    plafondDemiPart: 1_791,
  },
  // Revenus 2025 — LF 2026 (promulguée 19/02/2026, indexation +0,9 %), définitif.
  2026: {
    tranches: [
      { jusqua: 11_600, taux: 0 },
      { jusqua: 29_579, taux: 0.11 },
      { jusqua: 84_577, taux: 0.3 },
      { jusqua: 181_917, taux: 0.41 },
      { jusqua: Infinity, taux: 0.45 },
    ],
    decote: { plafondSeul: 897, plafondCouple: 1_483, taux: 0.4525 },
    plafondDemiPart: 1_807,
  },
};

/**
 * Bornes du barème de l'IR pour un millésime, dans l'ordre des tranches.
 *
 * Exposé pour que les simulateurs puissent situer un foyer par rapport à la
 * tranche suivante (« il reste 4 200 € avant de passer à 30 % ») sans recopier
 * les seuils : la règle d'or du module veut qu'aucun barème ne soit codé en dur
 * ailleurs qu'ici, sous peine de dériver à la prochaine loi de finances.
 */
export function baremeTranches(millesime: Millesime = DEFAULT_MILLESIME): Tranche[] {
  return BAREME_IR[millesime].tranches;
}

// ─── Abattement de 10 % sur les pensions (art. 158-5 a CGI) ──────────────────
//
// Plafond GLOBAL au foyer, minimum PAR pensionné : la dissymétrie compte dès
// qu'un couple déclare deux pensions. Indexés chaque année, donc millésimés ici
// comme le barème.

const ABATTEMENT_PENSIONS: Record<Millesime, { taux: number; plafond: number; minimum: number }> = {
  2025: { taux: 0.1, plafond: 4_399, minimum: 450 },
  2026: { taux: 0.1, plafond: 4_439, minimum: 454 },
};

/**
 * Abattement de 10 % applicable à un montant de pensions.
 *
 * `nbPensionnes` sert au plancher, qui s'apprécie par personne : un couple de
 * deux retraités a droit à deux fois le minimum, mais à un seul plafond.
 * L'abattement ne peut jamais dépasser la pension elle-même.
 */
export function abattementPensions(
  pensions: number,
  millesime: Millesime = DEFAULT_MILLESIME,
  nbPensionnes = 1,
): number {
  const p = ABATTEMENT_PENSIONS[millesime];
  const base = Math.max(0, pensions);
  if (base <= 0) return 0;
  const brut = Math.min(base * p.taux, p.plafond);
  return Math.min(base, Math.max(brut, p.minimum * Math.max(1, nbPensionnes)));
}

/**
 * Prélèvements sociaux d'une RENTE VIAGÈRE de retraite (PER, contrats
 * retraite) : revenus de remplacement, et non revenus du capital.
 *
 * 🛑 10,1 % et non 18,6 % : CSG 8,3 + CRDS 0,5 + CASA 0,3, plus 1 % de
 * cotisation maladie propre aux rentes viagères de retraite. La hausse de CSG
 * de 2026 porte sur le capital, elle ne touche pas cette catégorie. Confondre
 * les deux surtaxerait une rente de PER de plus de huit points.
 */
export const PS_RENTE_RETRAITE = 0.101;

/**
 * Prélèvements sociaux sur les REVENUS D'ACTIVITÉ : CSG 9,2 + CRDS 0,5.
 *
 * Le régime qui s'applique aux gains d'actionnariat salarié requalifiés en
 * salaire — gain de levée de stock-options, gain d'acquisition d'actions
 * gratuites au-delà de 300 000 €. La hausse de CSG de 2026 porte sur le
 * CAPITAL : ce taux-là n'a pas bougé.
 */
export const PS_TAUX_ACTIVITE = 0.097;

// ─── Contribution exceptionnelle sur les hauts revenus (art. 223 sexies) ─────
//
// 🛑 Elle manquait à TOUS les simulateurs, alors qu'elle frappe exactement la
// clientèle d'un CGP : 3 % puis 4 % du revenu fiscal de référence au-delà de
// 250 000 € (500 000 € pour un couple). Un dossier à 400 000 € de RFR annonçait
// un impôt inférieur de 4 500 € à celui que le client allait payer.
//
// Assise sur le RFR, pas sur le revenu net imposable : le RFR réintègre les
// revenus soumis au PFU, l'abattement de 40 % sur dividendes, les plus-values.
// C'est pourquoi elle se calcule à part et prend le RFR en paramètre — le
// déduire du revenu imposable serait faux dès qu'il y a un revenu du capital.

export const CEHR_SEUIL_SEUL = 250_000;
export const CEHR_SEUIL_COUPLE = 500_000;
const CEHR_TAUX_1 = 0.03;
const CEHR_TAUX_2 = 0.04;

export interface CehrResult {
  contribution: number;
  /** Assiette au-delà du premier seuil. */
  base: number;
  detail: { tranche: string; taux: number; assiette: number; droits: number }[];
}

/**
 * Contribution exceptionnelle sur les hauts revenus pour un RFR donné.
 *
 * Les seuils d'un couple sont le DOUBLE de ceux d'un célibataire : il n'y a pas
 * de quotient familial ici, et les enfants n'y changent rien.
 */
export function computeCehr(rfr: number, situation: SituationFamiliale): CehrResult {
  const couple = situation === "couple";
  const s1 = couple ? CEHR_SEUIL_COUPLE : CEHR_SEUIL_SEUL;
  const s2 = s1 * 2;
  const revenu = Math.max(0, rfr);
  const t1 = Math.max(0, Math.min(revenu, s2) - s1);
  const t2 = Math.max(0, revenu - s2);
  const detail: CehrResult["detail"] = [];
  if (t1 > 0) {
    detail.push({ tranche: `${s1.toLocaleString("fr-FR")} à ${s2.toLocaleString("fr-FR")} €`, taux: CEHR_TAUX_1, assiette: t1, droits: t1 * CEHR_TAUX_1 });
  }
  if (t2 > 0) {
    detail.push({ tranche: `Au-delà de ${s2.toLocaleString("fr-FR")} €`, taux: CEHR_TAUX_2, assiette: t2, droits: t2 * CEHR_TAUX_2 });
  }
  return { contribution: t1 * CEHR_TAUX_1 + t2 * CEHR_TAUX_2, base: t1 + t2, detail };
}

// ─── Contribution différentielle sur les hauts revenus (art. 224 CGI) ────────
//
// Un impôt MINIMUM de 20 % du revenu de référence, instauré par la loi de
// finances 2025 et PÉRENNISÉ par celle de 2026. Elle ne s'ajoute pas
// mécaniquement à l'impôt : elle comble l'écart entre ce que le foyer paie déjà
// et ce plancher de 20 %.
//
// 🛑 C'est ce qui la rend invisible aux simulateurs de place : un foyer très
// imposé au barème ne la paie pas, un foyer aux revenus surtout mobiliers (donc
// au prélèvement forfaitaire à 12,8 %) la paie plein pot. Elle frappe
// exactement le dossier qu'un CGP construit, et n'apparaît nulle part avant
// l'avis d'imposition.

export const CDHR_TAUX_MINIMUM = 0.2;
export const CDHR_SEUIL_SEUL = 250_000;
export const CDHR_SEUIL_COUPLE = 500_000;
/** Bornes hautes de la zone de lissage. */
export const CDHR_PLAFOND_LISSAGE_SEUL = 330_000;
export const CDHR_PLAFOND_LISSAGE_COUPLE = 660_000;
/** Pente du lissage à l'entrée du dispositif (BOI-IR-CDHR-10). */
export const CDHR_PENTE_LISSAGE = 0.825;
/** Majorations forfaitaires venant s'ajouter à l'imposition déjà acquittée. */
export const CDHR_MAJORATION_PERSONNE_A_CHARGE = 1_500;
export const CDHR_MAJORATION_COUPLE = 12_500;

export interface CdhrResult {
  contribution: number;
  /** Imposition minimale visée, lissage compris. */
  cible: number;
  /** Imposition déjà acquittée, majorations forfaitaires incluses. */
  impositionRetenue: number;
  /** Le foyer se situe-t-il dans la zone de lissage ? */
  dansLeLissage: boolean;
}

/**
 * Contribution différentielle sur les hauts revenus.
 *
 * Formule du BOFiP (BOI-IR-CDHR-10, § 240) :
 *   CDHR = [(RFR × 20 %) − décote] − [IR + CEHR + prélèvements libératoires
 *          + 1 500 € par personne à charge + 12 500 € si imposition commune]
 * la décote valant, dans la zone de lissage :
 *   décote = (RFR × 20 %) − [(RFR − seuil) × 82,5 %]
 *
 * La cible se réduit donc à `82,5 % × (RFR − seuil)` tant que le foyer reste
 * dans la zone, et à `20 % × RFR` au-delà. Les deux expressions se rejoignent
 * EXACTEMENT à la borne haute — à 330 000 €, 82,5 % de 80 000 € font 66 000 €,
 * soit 20 % de 330 000 € : c'est ce raccord qui supprime l'effet de seuil.
 */
export function computeCdhr(params: {
  rfr: number;
  situation: SituationFamiliale;
  /** Impôt sur le revenu déjà dû (barème). */
  impotRevenu: number;
  /** Contribution exceptionnelle sur les hauts revenus déjà due. */
  cehr: number;
  /** Prélèvements forfaitaires libératoires acquittés sur les revenus mobiliers. */
  prelevementsLiberatoires?: number;
  personnesACharge?: number;
}): CdhrResult {
  const { rfr, situation, impotRevenu, cehr } = params;
  const couple = situation === "couple";
  const seuil = couple ? CDHR_SEUIL_COUPLE : CDHR_SEUIL_SEUL;
  const plafondLissage = couple ? CDHR_PLAFOND_LISSAGE_COUPLE : CDHR_PLAFOND_LISSAGE_SEUL;

  if (rfr <= seuil) {
    return { contribution: 0, cible: 0, impositionRetenue: 0, dansLeLissage: false };
  }

  const dansLeLissage = rfr <= plafondLissage;
  const cible = dansLeLissage
    ? (rfr - seuil) * CDHR_PENTE_LISSAGE
    : rfr * CDHR_TAUX_MINIMUM;

  const majorations =
    (params.personnesACharge ?? 0) * CDHR_MAJORATION_PERSONNE_A_CHARGE +
    (couple ? CDHR_MAJORATION_COUPLE : 0);
  const impositionRetenue = impotRevenu + cehr + (params.prelevementsLiberatoires ?? 0) + majorations;

  return {
    contribution: Math.max(0, cible - impositionRetenue),
    cible,
    impositionRetenue,
    dansLeLissage,
  };
}

// ─── Prélèvements sociaux : DEUX taux depuis le 01/01/2026 ───────────────────
//
// 🛑 Il n'y a plus UN taux de prélèvements sociaux. La loi de financement de la
// sécurité sociale pour 2026 relève la CSG du capital de 9,2 % à 10,6 %, portant
// le total à 18,6 % — mais elle en EXCLUT limitativement une liste de revenus,
// qui restent à 17,2 %. Le code ne connaissait qu'un taux unique de 17,2 % et
// sous-estimait donc l'impôt sur toute la poche mobilière, PFU compris (30 %
// affiché pour 31,4 % réels).
//
// La ligne de partage n'est pas « immobilier contre financier » : elle est
// nommément énumérée par la loi, et elle sépare deux biens que le conseil
// compare tous les jours — un PEA à 18,6 % face à une assurance-vie restée à
// 17,2 %, une location meublée à 18,6 % face à une location nue à 17,2 %.
// D'où deux constantes distinctes, et jamais de taux « par défaut » : chaque
// appelant doit dire de quel revenu il parle.

/**
 * Revenus RESTÉS à 17,2 % : revenus fonciers (location nue), plus-values
 * immobilières des particuliers, produits d'assurance-vie et de capitalisation,
 * PEL/CEL, PEP. CSG 9,2 + CRDS 0,5 + prélèvement de solidarité 7,5.
 */
export const PS_TAUX_MAINTENU = 0.172;

/**
 * Revenus PASSÉS à 18,6 % au 1ᵉʳ janvier 2026 : dividendes, intérêts, produits
 * de placement à revenu fixe, plus-values mobilières, gains de PEA, épargne
 * salariale, actifs numériques, rentes viagères, et bénéfices non
 * professionnels — dont la LOCATION MEUBLÉE non professionnelle. CSG portée à
 * 10,6 %.
 */
export const PS_TAUX_MOBILIER = 0.186;

/** PFU « flat tax » : 12,8 % d'IR, plus les prélèvements sociaux du revenu. */
export const PFU_IR = 0.128;
/** PFU sur un revenu mobilier : 12,8 + 18,6 = 31,4 % depuis 2026 (30 % avant). */
export const PFU_TOTAL = PFU_IR + PS_TAUX_MOBILIER; // 0,314

/**
 * Fraction de CSG déductible du revenu global l'année suivante, en cas d'option
 * pour le barème. Elle reste à 6,8 % : la hausse de 2026 porte sur la fraction
 * NON déductible, elle n'élargit pas la déduction.
 */
export const CSG_DEDUCTIBLE = 0.068;

// ─── PASS & plafond de déduction PER (art. 163 quatervicies) ─────────────────
// Le plafond de versement d'une année N s'assoit sur le PASS de N-1.

export const PASS: Record<number, number> = {
  2023: 43_992,
  2024: 46_368,
  2025: 47_100,
  2026: 48_060,
};

/**
 * Plafond de déduction PER d'un SALARIÉ pour des versements en `anneeVersement` :
 * le plus élevé de 10 % des revenus pro N-1 (plafonnés à 8 PASS N-1) et 10 % du
 * PASS N-1 (plancher). `revenusProNMoins1` = revenus professionnels nets de N-1.
 *
 * 🛑 `anneeVersement` est l'année où le CHÈQUE est fait, jamais l'année
 * d'imposition. Les appelants passaient le millésime de déclaration (2026 =
 * revenus 2025), ce qui assoyait le plafond sur le PASS 2025 alors qu'un
 * versement 2025 se juge au PASS 2024. L'écart ne se voyait pas sous 8 PASS,
 * mais mordait précisément sur les dossiers à hauts revenus.
 */
export function plafondPerSalarie(anneeVersement: number, revenusProNMoins1: number): number {
  const pass = PASS[anneeVersement - 1] ?? PASS[2024];
  const plancher = 0.1 * pass;
  const parRevenus = 0.1 * Math.min(revenusProNMoins1, 8 * pass);
  return Math.max(plancher, parRevenus);
}

/**
 * Plafond de déduction PER d'un TRAVAILLEUR NON SALARIÉ (art. 154 bis) :
 * 10 % du bénéfice plafonné à 8 PASS, MAJORÉS de 15 % de la fraction du bénéfice
 * comprise entre 1 et 8 PASS. Plancher : 10 % du PASS.
 *
 * Deux différences que les simulateurs de place ratent régulièrement, et qui
 * changent le conseil du tout au tout pour un dirigeant :
 *   • la majoration de 15 % porte le plafond 2026 à 88 911 €, contre 38 448 €
 *     pour un salarié au même revenu — plus du double ;
 *   • l'assiette est le PASS de l'année de versement (N), pas N-1.
 *
 * Un même versement ne peut pas être déduit deux fois : soit du revenu
 * catégoriel (154 bis), soit du revenu global (163 quatervicies).
 */
export function plafondPerTns(anneeVersement: number, benefice: number): number {
  const pass = PASS[anneeVersement] ?? PASS[2026];
  const plafonne = Math.min(Math.max(0, benefice), 8 * pass);
  const base = 0.1 * plafonne;
  const majoration = 0.15 * Math.max(0, Math.min(benefice, 8 * pass) - pass);
  return Math.max(0.1 * pass, base + majoration);
}

/** Statut professionnel commandant le plafond de déduction PER. */
export type StatutPro = "salarie" | "tns";

export function plafondPer(statut: StatutPro, anneeVersement: number, revenus: number): number {
  return statut === "tns"
    ? plafondPerTns(anneeVersement, revenus)
    : plafondPerSalarie(anneeVersement, revenus);
}

/**
 * Durée de report d'un plafond PER non consommé, en années.
 *
 * La LF 2026 porte le report de 3 à 5 ans pour les plafonds NÉS À PARTIR DE
 * 2026 ; ceux de 2023 à 2025 restent sur l'ancien régime. L'écran annonçait
 * « trois ans, puis se perd » à un conseiller qui, en 2026, dispose de cinq.
 */
export function reportPlafondPerAnnees(anneeNaissancePlafond: number): 3 | 5 {
  return anneeNaissancePlafond >= 2026 ? 5 : 3;
}

// ─── Quotient familial ───────────────────────────────────────────────────────

export type SituationFamiliale = "seul" | "couple";

/**
 * Nombre de parts : 1 (seul) ou 2 (couple), +0,5 par enfant pour les 2 premiers,
 * +1 au-delà, +0,5 « parent isolé ». Renvoie aussi `partsBase` (sans les
 * demi-parts enfants) pour le plafonnement du quotient familial.
 */
export function nombreParts(
  situation: SituationFamiliale,
  enfants: number,
  parentIsole = false,
): { parts: number; partsBase: number } {
  const partsBase = situation === "couple" ? 2 : 1;
  let demiParts = 0;
  const n = Math.max(0, Math.floor(enfants));
  demiParts += Math.min(n, 2) * 0.5; // 0,5 par enfant pour les 2 premiers
  demiParts += Math.max(0, n - 2) * 1; // +1 part au-delà
  if (parentIsole && n > 0) demiParts += 0.5; // case T
  return { parts: partsBase + demiParts, partsBase };
}

// ─── Calcul de l'impôt sur le revenu ─────────────────────────────────────────

export interface IrResult {
  /** Impôt net après décote et plafonnement du quotient. */
  impot: number;
  /**
   * Taux marginal d'imposition : la tranche atteinte par le quotient qui FAIT
   * l'impôt. Quotient plafonné, c'est celui des parts de base (voir `partsMarginales`).
   */
  tmi: number;
  /**
   * Les parts dont le quotient fixe la TMI : toutes les parts, ou les seules parts de
   * base quand le quotient familial est plafonné. L'impôt vaut alors celui des parts de
   * base moins un avantage FIXE, donc chaque euro de plus est taxé au taux de leur
   * tranche, pas à celui du quotient complet.
   */
  partsMarginales: number;
  /** Taux moyen d'imposition sur le revenu net imposable. */
  tauxMoyen: number;
  /** Effet de la décote (montant retranché), 0 si non applicable. */
  decote: number;
  /** Réduction due au plafonnement du quotient familial, 0 si non applicable. */
  plafonnementQf: number;
  /** Détail tranche par tranche (barème appliqué au quotient × parts). */
  detail: { tranche: string; taux: number; assiette: number; droits: number }[];
}

/** TMI = taux de la tranche la plus haute atteinte par le quotient. */
function tmiFor(quotient: number, tranches: Tranche[]): number {
  let tmi = 0;
  let plancher = 0;
  for (const t of tranches) {
    if (quotient > plancher) tmi = t.taux;
    plancher = t.jusqua;
  }
  return tmi;
}

/** Impôt brut du barème pour un revenu et un nombre de parts donnés. */
function irBrut(revenu: number, parts: number, tranches: Tranche[]) {
  const quotient = parts > 0 ? revenu / parts : revenu;
  const b = applyBareme(tranches, quotient);
  // Le barème est calculé sur le quotient puis remultiplié par les parts.
  return {
    impot: b.droits * parts,
    detail: b.detail.map((d) => ({
      tranche: d.tranche,
      taux: d.taux,
      assiette: d.assiette * parts,
      droits: d.droits * parts,
    })),
  };
}

/**
 * Impôt sur le revenu net (barème + plafonnement du quotient familial + décote).
 * `revenuNetImposable` = revenu après abattement 10 % / frais réels.
 */
export function computeIR(
  revenuNetImposable: number,
  parts: number,
  partsBase: number,
  millesime: Millesime = DEFAULT_MILLESIME,
): IrResult {
  const p = BAREME_IR[millesime];
  const revenu = Math.max(0, revenuNetImposable);

  // Impôt avec le nombre de parts réel.
  const avecParts = irBrut(revenu, parts, p.tranches);

  // Plafonnement du quotient : l'avantage procuré par les demi-parts « enfants »
  // (parts − partsBase) est plafonné à `plafondDemiPart` par demi-part.
  const demiPartsEnfants = Math.max(0, (parts - partsBase) / 0.5);
  let plafonnementQf = 0;
  let impotApresPlafond = avecParts.impot;
  if (demiPartsEnfants > 0) {
    const sansEnfants = irBrut(revenu, partsBase, p.tranches).impot;
    const avantage = sansEnfants - avecParts.impot;
    const avantageMax = demiPartsEnfants * p.plafondDemiPart;
    if (avantage > avantageMax) {
      impotApresPlafond = sansEnfants - avantageMax;
      plafonnementQf = avantage - avantageMax;
    }
  }

  // Décote (foyers faiblement imposés) : plafond − taux × impôt.
  const plafondDecote = partsBase >= 2 ? p.decote.plafondCouple : p.decote.plafondSeul;
  const seuil = plafondDecote / p.decote.taux;
  const decote =
    impotApresPlafond < seuil ? Math.max(0, plafondDecote - p.decote.taux * impotApresPlafond) : 0;

  const impot = Math.max(0, impotApresPlafond - decote);
  // Quotient plafonné : l'impôt est celui des parts de base, moins un avantage fixe.
  // La TMI lue sur le quotient complet sous-estimait l'effet d'un euro de plus (11 %
  // affichés pour un couple avec deux enfants à 85 000 €, quand une déduction PER y
  // économise 30 %). QA du 24/11/2026.
  const partsMarginales = plafonnementQf > 0 ? partsBase : parts;
  const quotient = partsMarginales > 0 ? revenu / partsMarginales : revenu;

  return {
    impot,
    tmi: tmiFor(quotient, p.tranches),
    partsMarginales,
    tauxMoyen: revenu > 0 ? impot / revenu : 0,
    decote,
    plafonnementQf,
    detail: avecParts.detail,
  };
}

// ─── Assurance-vie : fiscalité d'un rachat (art. 125-0 A CGI) ─────────────────
// Seule la part de plus-value contenue dans le rachat est taxée. Régime des
// primes versées depuis le 27/09/2017.

export const AV_ABATTEMENT_RACHAT_SEUL = 4_600; // par an, après 8 ans
export const AV_ABATTEMENT_RACHAT_COUPLE = 9_200;
export const AV_SEUIL_PRIMES = 150_000; // primes nettes (par assuré, tous contrats)
export const AV_TAUX_IR_APRES_8ANS = 0.075; // fraction primes ≤ 150 k€

/**
 * Fraction du gain qui reste au taux réduit de 7,5 % après 8 ans.
 *
 * 🛑 Le seuil de 150 000 € ne bascule PAS tout le gain à 12,8 % : il le SCINDE.
 * Le taux réduit s'applique au rapport `150 000 / primes nettes totales`, le
 * surplus suit le PFU (art. 125-0 A I-1° 2-b). Le code appliquait 12,8 % à la
 * totalité dès le seuil franchi, ce qui surestimait l'impôt de moitié sur un
 * assuré à 200 000 € de primes — pile la clientèle qui pose la question.
 *
 * Le seuil s'apprécie par ASSURÉ, tous contrats confondus, jamais sur le seul
 * contrat racheté : répartir les versements sur plusieurs contrats n'y change
 * rien, d'où un paramètre distinct des primes du contrat.
 */
export function fractionTauxReduitAv(primesNettesTotales: number): number {
  if (primesNettesTotales <= 0) return 1;
  return Math.min(1, AV_SEUIL_PRIMES / primesNettesTotales);
}

export interface RachatAvResult {
  gainsContrat: number;
  /**
   * Rachat RÉELLEMENT retenu pour le calcul — `montantRachat` plafonné à
   * `valeurContrat` (on ne peut pas racheter plus que ce que le contrat
   * vaut). Distinct de `montantRachat` que l'appelant a saisi : un appelant
   * qui recalcule un montant dérivé (part de capital, coût rapporté au
   * rachat…) doit utiliser CE champ, jamais `montantRachat` brut, sous peine
   * d'un total qui dépasse la valeur du contrat.
   */
  rachatEffectif: number;
  gainRachat: number;
  abattement: number;
  baseIr: number;
  ir: number;
  ps: number;
  impot: number;
  net: number;
  tauxEffectif: number; // impôt / gain du rachat
  /** Part du gain restée au taux réduit de 7,5 % (0 avant 8 ans). */
  gainTauxReduit: number;
  /** Part du gain basculée à 12,8 % — surplus au-delà de 150 000 € de primes. */
  gainTauxPlein: number;
  /** Base et impôt de la fraction à 7,5 %, abattement déjà imputé. */
  baseTauxReduit: number;
  irTauxReduit: number;
  /** Base et impôt de la fraction à 12,8 %. */
  baseTauxPlein: number;
  irTauxPlein: number;
}

/**
 * Fiscalité d'un rachat partiel/total après 8 ans, ou au PFU avant.
 *
 * `primesNettesTotales` = primes nettes de l'ASSURÉ, tous contrats confondus,
 * qui commandent le partage 7,5 % / 12,8 % (cf. `fractionTauxReduitAv`). Laisser
 * à 0 revient à dire « ce contrat porte toutes les primes de l'assuré ».
 *
 * L'abattement s'impute D'ABORD sur la fraction à 7,5 %, puis sur celle à
 * 12,8 % (BOI-RPPM-RCM-20-10-20-50). L'ordre est défavorable au contribuable et
 * ne s'optimise pas : il ne se choisit pas, il se subit.
 */
export function fiscaliteRachatAv(params: {
  valeurContrat: number;
  primesVersees: number;
  montantRachat: number;
  plus8ans: boolean;
  couple: boolean;
  primesNettesTotales?: number;
}): RachatAvResult {
  const { valeurContrat, primesVersees, montantRachat, plus8ans, couple } = params;
  const gainsContrat = Math.max(0, valeurContrat - primesVersees);
  const partGain = valeurContrat > 0 ? gainsContrat / valeurContrat : 0;
  const rachat = Math.min(montantRachat, valeurContrat);
  const gainRachat = rachat * partGain;

  const abattement = plus8ans ? (couple ? AV_ABATTEMENT_RACHAT_COUPLE : AV_ABATTEMENT_RACHAT_SEUL) : 0;

  // Avant 8 ans, ni abattement ni taux réduit : tout le gain suit le PFU.
  const primesTotales = params.primesNettesTotales && params.primesNettesTotales > 0
    ? params.primesNettesTotales
    : primesVersees;
  const fraction = plus8ans ? fractionTauxReduitAv(primesTotales) : 0;
  const gainTauxReduit = gainRachat * fraction;
  const gainTauxPlein = gainRachat - gainTauxReduit;

  const abattementReduit = Math.min(abattement, gainTauxReduit);
  const abattementPlein = Math.min(abattement - abattementReduit, gainTauxPlein);
  const baseReduite = gainTauxReduit - abattementReduit;
  const basePleine = gainTauxPlein - abattementPlein;

  const baseIr = baseReduite + basePleine;
  const irTauxReduit = baseReduite * AV_TAUX_IR_APRES_8ANS;
  const irTauxPlein = basePleine * PFU_IR;
  const ir = irTauxReduit + irTauxPlein;
  // L'assurance-vie est expressément EXCLUE de la hausse de 2026 : elle reste
  // à 17,2 %, quand un PEA passe à 18,6 %. C'est devenu un argument de conseil.
  const ps = gainRachat * PS_TAUX_MAINTENU; // PS sur la totalité du gain (pas d'abattement)
  const impot = ir + ps;

  return {
    gainsContrat,
    rachatEffectif: rachat,
    gainRachat,
    abattement,
    baseIr,
    ir,
    ps,
    impot,
    net: rachat - impot,
    tauxEffectif: gainRachat > 0 ? impot / gainRachat : 0,
    gainTauxReduit,
    gainTauxPlein,
    baseTauxReduit: baseReduite,
    irTauxReduit,
    baseTauxPlein: basePleine,
    irTauxPlein,
  };
}

// ─── Plus-values mobilières : PFU vs barème (art. 200 A CGI) ──────────────────

/** Abattement pour durée de détention (titres acquis AVANT le 01/01/2018, option barème). */
export function abattementDureeMobiliere(dureeDetention: number): number {
  if (dureeDetention >= 8) return 0.65;
  if (dureeDetention >= 2) return 0.5;
  return 0;
}

export interface PfuVsBaremeResult {
  pfu: number;
  bareme: number;
  meilleur: "pfu" | "bareme";
  ecart: number;
  detailBareme: { ir: number; ps: number; csgEconomie: number };
}

/**
 * Compare l'imposition PFU (30 %) et l'option barème pour une plus-value mobilière
 * ou un dividende. `abattementDuree` (fraction) ne s'applique qu'aux PV de titres
 * pré-2018 ; le barème dividendes applique l'abattement de 40 %. La CSG déductible
 * (6,8 pts) réduit l'impôt de l'année suivante (approximé ici comme une économie).
 */
export function pfuVsBareme(params: {
  montant: number;
  type: "pv" | "dividende";
  tmi: number;
  abattementDuree?: number; // PV pré-2018 uniquement
}): PfuVsBaremeResult {
  const { montant, type, tmi } = params;
  // Dividendes et plus-values mobilières relèvent du taux MOBILIER (18,6 %
  // depuis 2026) : le PFU vaut donc 31,4 %, pas 30 %.
  const pfu = montant * PFU_TOTAL;

  const abattement = type === "dividende" ? 0.4 : (params.abattementDuree ?? 0);
  const baseIr = montant * (1 - abattement);
  const ir = baseIr * tmi;
  const ps = montant * PS_TAUX_MOBILIER;
  // La CSG déductible suit l'assiette réellement soumise au barème : sur un
  // revenu abattu, la déduction l'est à proportion (BOI-RPPM-PVBMI-20-10-40).
  const csgEconomie = montant * (1 - abattement) * CSG_DEDUCTIBLE * tmi;
  const bareme = ir + ps - csgEconomie;

  return {
    pfu,
    bareme,
    meilleur: bareme <= pfu ? "bareme" : "pfu",
    ecart: Math.abs(pfu - bareme),
    detailBareme: { ir, ps, csgEconomie },
  };
}

// ─── Plus-values immobilières (art. 150 U s. CGI) ────────────────────────────

const PV_IMMO_TAUX_IR = 0.19;

/** Fraction EXONÉRÉE au titre de l'IR selon la durée de détention (exo à 22 ans). */
export function abattementPvImmoIr(duree: number): number {
  if (duree <= 5) return 0;
  if (duree >= 22) return 1;
  return Math.min(1, (duree - 5) * 0.06); // 6 %/an de la 6ᵉ à la 21ᵉ, +4 % la 22ᵉ
}

/** Fraction EXONÉRÉE au titre des prélèvements sociaux (exo à 30 ans). */
export function abattementPvImmoPs(duree: number): number {
  if (duree <= 5) return 0;
  let cum = 0;
  for (let y = 6; y <= Math.min(duree, 21); y++) cum += 1.65;
  if (duree >= 22) cum += 1.6;
  for (let y = 23; y <= Math.min(duree, 30); y++) cum += 9;
  return Math.min(1, cum / 100);
}

/** Surtaxe sur les plus-values immobilières imposables > 50 000 € (art. 1609 nonies G). */
export function surtaxePvImmo(pvImposable: number): number {
  const pv = pvImposable;
  if (pv <= 50_000) return 0;
  if (pv <= 60_000) return 0.02 * pv - (60_000 - pv) * 0.05;
  if (pv <= 100_000) return 0.02 * pv;
  if (pv <= 110_000) return 0.03 * pv - (110_000 - pv) * 0.1;
  if (pv <= 150_000) return 0.03 * pv;
  if (pv <= 160_000) return 0.04 * pv - (160_000 - pv) * 0.15;
  if (pv <= 200_000) return 0.04 * pv;
  if (pv <= 210_000) return 0.05 * pv - (210_000 - pv) * 0.2;
  if (pv <= 250_000) return 0.05 * pv;
  if (pv <= 260_000) return 0.06 * pv - (260_000 - pv) * 0.25;
  return 0.06 * pv;
}

export interface PvImmoResult {
  pvBrute: number;
  abattementIr: number;
  abattementPs: number;
  pvIr: number;
  pvPs: number;
  ir: number;
  ps: number;
  surtaxe: number;
  impot: number;
  net: number;
}

/** Impôt total sur une plus-value immobilière (résidence principale = exonérée). */
export function impotPlusValueImmo(params: {
  pvBrute: number;
  dureeDetention: number;
  residencePrincipale: boolean;
}): PvImmoResult {
  const { pvBrute, dureeDetention, residencePrincipale } = params;
  if (residencePrincipale || pvBrute <= 0) {
    return { pvBrute: Math.max(0, pvBrute), abattementIr: 0, abattementPs: 0, pvIr: 0, pvPs: 0, ir: 0, ps: 0, surtaxe: 0, impot: 0, net: Math.max(0, pvBrute) };
  }
  const abattementIr = abattementPvImmoIr(dureeDetention);
  const abattementPs = abattementPvImmoPs(dureeDetention);
  const pvIr = pvBrute * (1 - abattementIr);
  const pvPs = pvBrute * (1 - abattementPs);
  const ir = pvIr * PV_IMMO_TAUX_IR;
  // Plus-value immobilière des particuliers : exclue de la hausse, 17,2 %.
  const ps = pvPs * PS_TAUX_MAINTENU;
  const surtaxe = surtaxePvImmo(pvIr);
  const impot = ir + ps + surtaxe;
  return { pvBrute, abattementIr, abattementPs, pvIr, pvPs, ir, ps, surtaxe, impot, net: pvBrute - impot };
}
