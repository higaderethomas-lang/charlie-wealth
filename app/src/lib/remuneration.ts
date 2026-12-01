// ─── Rémunération cabinet & coût client d'un portefeuille (moteur pur) ─────────
//
// À partir d'un portefeuille (existant, déposé, ou construit) et du BARÈME du
// cabinet (conventions saisies dans « Mon cabinet », cf. lib/cabinet.ts), on
// déduit en miroir :
//   • côté CLIENT — le coût total de détention (CTD) : frais courants moyens des
//     supports + frais de gestion du contrat (cf. lib/av-cost) ;
//   • côté CABINET — ce que le portefeuille RAPPORTE au CGP : la part récurrente
//     (rétrocessions sur encours UC via la cascade du barème + part des frais de
//     gestion du contrat) et la part ponctuelle (frais d'entrée reversés).
//
// C'est la brique « traçabilité par portefeuille » : elle répond à « combien ce
// portefeuille coûte au client, combien il me rapporte, et quelle part du coût
// client je capte ». Fonction PURE (aucun réseau/DB) : l'appelant fournit les
// supports valorisés et la convention résolue.
//
// Conventions d'unités : tous les taux internes sont en FRACTION (0,018 = 1,8 %),
// alignés sur lib/cabinet (parts et rétrocessions) et lib/av-cost. Les montants
// sont en euros. Les pourcentages ne sont produits qu'en SORTIE (champs *Pct).

import {
  resolveFundRetrocession,
  resolveUcRetroShare,
  hasAnyConvention,
  type CabinetContract,
} from "@/lib/cabinet";
import { contractTotalCost } from "@/lib/av-cost";
import type { ContractType } from "@/lib/insurer-envelope";

/**
 * Vrai si la gestion est passive/indicielle (ETF/tracker) : structurellement,
 * ces supports ne rétrocèdent RIEN au distributeur (règle de place). Prédicat
 * unique réutilisé par l'estimation ET le repli sourcé.
 */
export function isPassiveStyle(
  productType: string | null | undefined,
  managementStyle: string | null | undefined,
): boolean {
  const style = (managementStyle ?? "").trim().toLowerCase();
  const product = (productType ?? "").trim().toLowerCase();
  return style.includes("passi") || style.includes("indiciel") || product === "etf";
}

/**
 * Rétrocession de place ESTIMÉE d'un fonds, en fraction d'encours/an, tant que la
 * convention réelle du cabinet ne couvre pas la ligne. Règle de marché unique
 * (source de vérité, réutilisée par estimateRetrocession) : la gestion passive
 * (ETF/indiciel) ne rétrocède rien ; la gestion active rétrocède ~50 % de ses
 * frais courants au distributeur. `null` si les frais sont inconnus.
 */
export function estimateRetroFrac(
  feesFrac: number | null | undefined,
  productType: string | null | undefined,
  managementStyle: string | null | undefined,
): number | null {
  if (isPassiveStyle(productType, managementStyle)) return 0;
  if (feesFrac == null || !Number.isFinite(feesFrac)) return null;
  return feesFrac * 0.5;
}

/**
 * Rétrocession de repli d'un fonds (fraction/an), utilisée quand le barème du
 * cabinet ne fixe pas de taux pour la ligne : la valeur SOURCÉE en base
 * (`retrocession_cgp`) fait foi si présente, sinon l'estimation de place. Sert à
 * enrichir une position (relevé déposé ou ajout manuel) d'un repli honnête.
 *
 * GARDE-FOU passif : la règle de place (ETF/indiciel → 0) prime sur toute valeur
 * sourcée. En base, ~146 supports passifs portent une `retrocession_cgp` polluée
 * (souvent = leur TER) ; sans ce garde-fou, le simulateur affichait une rému CGP
 * fantôme sur des ETF qui, structurellement, ne rétrocèdent pas un centime.
 */
export function retroFallbackFrac(
  retrocessionCgpFrac: number | null | undefined,
  feesFrac: number | null | undefined,
  productType: string | null | undefined,
  managementStyle: string | null | undefined,
): number | null {
  if (isPassiveStyle(productType, managementStyle)) return 0;
  if (retrocessionCgpFrac != null && Number.isFinite(retrocessionCgpFrac)) {
    return retrocessionCgpFrac;
  }
  return estimateRetroFrac(feesFrac, productType, managementStyle);
}

/**
 * Rétrocession fonds euros ESTIMÉE (fraction d'encours €/an), repli tant qu'aucune
 * convention ne fixe le taux. Norme de place ~0,10 % : le fonds euros rétrocède peu,
 * l'assureur n'ayant pas de marge dessus. Source unique des deux écrans : la page
 * Portefeuille traitait une ligne de fonds euros comme une UC (50 % de ses frais),
 * la page Frais lui appliquait 0,10 %.
 */
export const EUROS_RETRO_ESTIMEE_FRAC = 0.001;

/** Une ligne en entrée du calcul récurrent : un montant et son taux de rétro résolu. */
export interface RecurrentLine {
  /** Encours de la ligne (€). */
  amount: number;
  /** Rétrocession résolue (fraction/an) ; null = inconnue, compte pour zéro. */
  retroFrac: number | null;
  /** Ligne du compartiment fonds euros (rétro fonds euros, pas rétro UC). */
  fondsEuros?: boolean;
}

/** Rémunération récurrente d'un portefeuille, poste par poste (€/an). */
export interface Recurrent {
  /** Rétrocessions sur les unités de compte (€/an). */
  ucAnnual: number;
  /** Rétrocession sur le fonds euros (€/an). */
  eurosAnnual: number;
  /** Part des frais de gestion du contrat reversée au cabinet (€/an). */
  contractAnnual: number;
  /** Récurrent issu de la structure = UC + fonds euros + part contrat (€/an). */
  recurringAnnual: number;
  /** Honoraire de conseil récurrent (€/an), facturé en sus. */
  honoraireAnnuel: number;
  /** Revenu cabinet récurrent total = structure + honoraire annuel (€/an). */
  revenuRecurrentTotal: number;
  /** Encours pris en compte (€). */
  totalAmount: number;
}

const cents = (v: number) => Math.round(v * 100) / 100;
const positiveRate = (v: number | null | undefined) =>
  v != null && Number.isFinite(v) && v > 0 ? v : 0;

/**
 * LA rémunération récurrente d'un portefeuille, en €/an : source unique de la page
 * Portefeuille (construire, analyser) et de la page Frais (écran et document).
 *
 * Règle : un taux annuel appliqué à l'encours D'AUJOURD'HUI, ligne par ligne.
 *   • chaque ligne UC rapporte son taux de rétro résolu × son montant ; une ligne
 *     dont le taux est inconnu rapporte zéro, elle n'emprunte pas la moyenne des
 *     autres ;
 *   • le fonds euros rapporte sa rétro fonds euros × son montant ;
 *   • la part des frais de gestion du contrat s'applique à l'encours total ;
 *   • l'honoraire annuel (fraction de l'encours) s'ajoute au revenu total.
 *
 * 🛑 Pas de projection. La page Frais lisait la PREMIÈRE ANNÉE de sa simulation,
 * dont l'assiette est l'encours de fin d'année porté au brut (rendement supposé et
 * frais courants reconstitués), avec en plus la rétro moyenne prêtée aux lignes
 * sans donnée. Pour un même portefeuille elle affichait 316 €/an quand la page
 * Portefeuille en affichait 289 : l'écart était une hypothèse de rendement, pas
 * une rémunération. Le cumul sur l'horizon, lui, reste à la simulation.
 */
export function recurrentAnnuel(
  lines: RecurrentLine[],
  opts: {
    /** Part des frais de gestion du contrat reversée (fraction de l'encours/an). */
    contractFeeShare?: number | null;
    /** Honoraire récurrent (fraction de l'encours/an). */
    honoraireAnnuel?: number | null;
  } = {},
): Recurrent {
  let uc = 0, euros = 0, total = 0;
  for (const l of lines) {
    const amount = Number.isFinite(l.amount) && l.amount > 0 ? l.amount : 0;
    total += amount;
    const part = cents(positiveRate(l.retroFrac) * amount);
    if (l.fondsEuros) euros += part;
    else uc += part;
  }
  const ucAnnual = cents(uc);
  const eurosAnnual = cents(euros);
  const contractAnnual = cents(positiveRate(opts.contractFeeShare) * total);
  const recurringAnnual = cents(ucAnnual + eurosAnnual + contractAnnual);
  const honoraireAnnuel = cents(positiveRate(opts.honoraireAnnuel) * total);
  return {
    ucAnnual, eurosAnnual, contractAnnual, recurringAnnual,
    honoraireAnnuel,
    revenuRecurrentTotal: cents(recurringAnnual + honoraireAnnuel),
    totalAmount: cents(total),
  };
}

/** Un support valorisé en ENTRÉE du calcul de rémunération. */
export interface RemuHolding {
  isin: string;
  name: string;
  /** Montant investi sur la ligne (€). */
  amount: number;
  /** Frais courants du support, en FRACTION (0,018 = 1,8 %) ; null si inconnu. */
  terFrac: number | null;
  /** Rétrocession de repli du fonds (fraction/an), hors convention ; null si inconnue. */
  retroFallbackFrac: number | null;
  /**
   * Ligne de fonds euros : elle rapporte la rétro FONDS EUROS du barème
   * (`eurosRetroShare`, repli EUROS_RETRO_ESTIMEE_FRAC), pas 50 % de ses frais
   * comme une UC. Absent = UC.
   */
  fondsEuros?: boolean;
}

/** Détail de rémunération d'une ligne. */
interface RemuLine {
  isin: string;
  name: string;
  amount: number;
  /** Rétrocession retenue par la cascade (fraction/an), null si aucune donnée. */
  retroFrac: number | null;
  /** Rétrocession récurrente de la ligne (€/an). */
  retroAnnual: number;
  /** true si le taux vient de la convention cabinet, false si estimation de place. */
  sourced: boolean;
}

export interface Remuneration {
  // ── Côté cabinet (ce que le portefeuille rapporte) ──
  /** Rémunération récurrente totale (€/an) = rétro UC + part frais de gestion contrat. */
  recurringAnnual: number;
  /** Part « rétrocessions UC » du récurrent (€/an). */
  ucAnnual: number;
  /** Part « rétrocession fonds euros » du récurrent (€/an). */
  eurosAnnual: number;
  /** Part « frais de gestion du contrat » du récurrent (€/an). */
  contractAnnual: number;
  /** Frais d'entrée reversés, versés UNE fois à la souscription (€). */
  entryOnce: number;
  /** Taux de rétro cabinet = récurrent / encours (%), null si encours nul. */
  retroRatePct: number | null;
  // ── Côté client (ce que le portefeuille coûte) ──
  /** Coût total de détention (CTD), %/an (frais fonds + frais contrat) ; null si TER inconnu. */
  clientCostPct: number | null;
  /** Coût client annualisé (€/an) ; null si CTD non calculable. */
  clientCostAnnual: number | null;
  /** Frais courants moyens des supports, %/an (part « société de gestion »). */
  supportsPct: number | null;
  /** Frais de gestion du contrat retenu, %/an (part « assureur »). */
  contractPct: number;
  /** true si le frais contrat est sourcé, false s'il est indicatif (repli enveloppe). */
  contractSourced: boolean;
  /** Frais d'entrée du contrat, %/versement (sourcé) ; null si inconnu. */
  clientEntryPct: number | null;
  /** Frais d'entrée du contrat payés UNE fois par le client (€) ; null si inconnu. */
  clientEntryOnce: number | null;
  /** Part du coût client captée par le cabinet = récurrent / coût client (%). */
  captureSharePct: number | null;
  // ── Honoraires de conseil (facturation directe, hors rétrocession) ──
  /** Honoraire ponctuel facturé au client (€, une fois). */
  honoraireForfait: number;
  /** Honoraire récurrent facturé au client (€/an). */
  honoraireAnnuel: number;
  /** Revenu cabinet récurrent TOTAL (rétrocessions + honoraire annuel), €/an. */
  revenuRecurrentTotal: number;
  /** Revenu cabinet ponctuel TOTAL (upfront + honoraire forfait), €. */
  revenuPonctuelTotal: number;
  // ── Détail & qualité ──
  lines: RemuLine[];
  /** Encours total pris en compte (€). */
  totalAmount: number;
  /** true si au moins un taux du barème cabinet s'applique. */
  hasConvention: boolean;
  /** Nombre de lignes sans rétrocession exploitable (ni convention ni repli). */
  unknownRetroLines: number;
}

/**
 * Calcule la rémunération cabinet et le coût client d'un portefeuille valorisé,
 * selon la convention du cabinet (barème « Mon cabinet ») et un repli de place.
 *
 * Cascade de rétrocession par ligne (via lib/cabinet.resolveFundRetrocession) :
 *   exception par fonds → taux UC du contrat → repli (retroFallbackFrac).
 * La part des frais de gestion du contrat et les frais d'entrée reversés
 * s'appliquent à l'encours total (uniformes sur le contrat). Aucun double
 * comptage : la rétro est toujours une tranche du coût client (cf. mapping).
 *
 * @param holdings  supports valorisés (montant + frais)
 * @param convention  convention du contrat, ou null (repli de place seul)
 * @param opts.terMoyenPct  frais courants moyens pondérés du portefeuille (%), pour le CTD
 * @param opts.contractFeePct  frais de gestion UC du contrat SOURCÉ (%), null = indicatif enveloppe
 * @param opts.contractEntryPct  frais d'entrée du contrat SOURCÉ (%), pour le coût client one-shot
 * @param opts.contractTypes  enveloppe(s) du contrat, pour l'indicatif de frais contrat
 */
export function buildRemuneration(
  holdings: RemuHolding[],
  convention: CabinetContract | null,
  opts: {
    terMoyenPct: number | null;
    contractFeePct?: number | null;
    contractEntryPct?: number | null;
    contractTypes?: ContractType[] | null;
    /** Honoraire de conseil ponctuel facturé au client (€, hors rétrocession). */
    honoraireForfait?: number | null;
    /** Honoraire de conseil récurrent (FRACTION de l'encours/an, 0.005 = 0,50 %/an). */
    honoraireAnnuel?: number | null;
  },
): Remuneration {
  const totalAmount = holdings.reduce((s, h) => s + (h.amount > 0 ? h.amount : 0), 0);

  const lines: RemuLine[] = holdings.map((h) => {
    // Fonds euros : rétro fonds euros du barème, sinon norme de place. UC :
    // cascade exception fonds → taux UC du contrat → repli.
    const retroFrac = h.fondsEuros
      ? (convention?.eurosRetroShare ?? EUROS_RETRO_ESTIMEE_FRAC)
      : resolveFundRetrocession(convention, h.isin, h.terFrac, h.retroFallbackFrac);
    // « Sourcé » = un taux du barème s'applique à la ligne (exception fonds ou
    // taux UC du contrat) ET on a des frais pour l'asseoir. Sinon = estimation.
    const sourced = h.fondsEuros
      ? convention?.eurosRetroShare != null
      : resolveUcRetroShare(convention, h.isin) != null && h.terFrac != null;
    const amount = h.amount > 0 ? h.amount : 0;
    return {
      isin: h.isin,
      name: h.name,
      amount,
      retroFrac,
      retroAnnual: retroFrac != null ? Math.round(retroFrac * amount * 100) / 100 : 0,
      sourced,
    };
  });

  // Le récurrent passe par LA fonction partagée avec la page Frais.
  const rec = recurrentAnnuel(
    lines.map((l, i) => ({ amount: l.amount, retroFrac: l.retroFrac, fondsEuros: holdings[i].fondsEuros })),
    { contractFeeShare: convention?.contractFeeShare ?? null, honoraireAnnuel: opts.honoraireAnnuel ?? null },
  );
  const { ucAnnual, eurosAnnual, contractAnnual, recurringAnnual } = rec;
  const entryOnce =
    Math.round((convention?.entryFeeShare ?? 0) * totalAmount * 100) / 100;

  const retroRatePct =
    totalAmount > 0 ? Math.round((recurringAnnual / totalAmount) * 1e4) / 1e2 : null;

  // Coût client (CTD) : TER moyen (fraction) + frais de gestion du contrat. Le
  // frais contrat SOURCÉ (contractFeePct) fait foi quand il est connu (CTD exact),
  // sinon l'indicatif par enveloppe (contractSourced = false).
  const cost = contractTotalCost(
    opts.terMoyenPct != null ? opts.terMoyenPct / 100 : null,
    opts.contractFeePct ?? null,
    opts.contractTypes ?? null,
  );
  const clientCostPct = cost.total;
  const clientCostAnnual =
    clientCostPct != null ? Math.round((clientCostPct / 100) * totalAmount * 100) / 100 : null;
  const captureSharePct =
    clientCostAnnual != null && clientCostAnnual > 0
      ? Math.round((recurringAnnual / clientCostAnnual) * 1e4) / 1e2
      : null;

  // Frais d'entrée du contrat : coût client PONCTUEL (payé une fois par le
  // client), distinct de l'upfront reversé au cabinet (entryOnce).
  const clientEntryPct =
    opts.contractEntryPct != null && Number.isFinite(opts.contractEntryPct)
      ? opts.contractEntryPct
      : null;
  const clientEntryOnce =
    clientEntryPct != null ? Math.round((clientEntryPct / 100) * totalAmount * 100) / 100 : null;

  // Honoraires de conseil : facturation directe au client, en SUS des frais du
  // contrat, 100 % revenu cabinet. Le forfait est un montant ponctuel ; l'annuel
  // est une fraction de l'encours/an. On les CONSOLIDE avec les rétrocessions
  // pour le vrai revenu cabinet (« commissions et facturation réunies »).
  const honoraireForfait =
    opts.honoraireForfait != null && opts.honoraireForfait > 0
      ? Math.round(opts.honoraireForfait * 100) / 100
      : 0;
  const { honoraireAnnuel, revenuRecurrentTotal } = rec;
  const revenuPonctuelTotal = Math.round((entryOnce + honoraireForfait) * 100) / 100;

  return {
    recurringAnnual,
    ucAnnual,
    eurosAnnual,
    contractAnnual,
    entryOnce,
    retroRatePct,
    clientCostPct,
    clientCostAnnual,
    supportsPct: cost.supportsPct,
    contractPct: cost.contractPct,
    contractSourced: cost.contractSourced,
    clientEntryPct,
    clientEntryOnce,
    captureSharePct,
    honoraireForfait,
    honoraireAnnuel,
    revenuRecurrentTotal,
    revenuPonctuelTotal,
    lines,
    totalAmount,
    hasConvention: hasAnyConvention(convention),
    unknownRetroLines: lines.filter((l) => l.retroFrac == null).length,
  };
}
