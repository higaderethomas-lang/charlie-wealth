// Adaptateur données → moteur d'allocation. Convertit une ligne de fonds (schéma
// screener / investissement_funds) en `FundInput` pour l'optimiseur :
//  - mappe product_type / asset_class_broad → classe d'actifs canonique ;
//  - annualise les performances cumulées 3A/5A (comme la frontière API) et
//    passe TOUT en FRACTIONS (l'optimiseur raisonne en fractions, jamais en %).
// Fonctions pures et testables (aucun accès DB).

import { annualizeCumul } from "./format";
import { estimateRetroFrac } from "./remuneration";
import { plannedReturn, plausibleVolatility, ILLIQUID_CLASSES, CLASS_VOL_PRIOR } from "./portfolioQuality";
import type { FundInput, AssetClass, ReturnWindow } from "./optimizer";

/**
 * Volatilité plafond des fonds euros, en fraction. Leur VL n'est publiée
 * qu'annuellement (31/12) : le report LOCF fabrique 51 semaines plates puis un
 * saut, d'où une volatilité calculée 2–3× trop haute. Le capital étant garanti,
 * on plafonne à un niveau réaliste (≈ le rendement ne fluctue pas) pour ne pas
 * fausser le ratio de Sharpe ni la matrice de covariance. Le RENDEMENT (taux
 * servi) n'est pas touché. Cf. audit couverture VL/fonds euros.
 */
export const FONDS_EUROS_VOL_CAP = 0.01; // 1 %/an

/** Ligne de fonds telle qu'exposée par le RPC screener (unités base). */
export interface FundRow {
  isin: string;
  name: string;
  product_type?: string | null;
  asset_class_broad?: string | null;
  category_normalized?: string | null;
  region_normalized?: string | null;
  sector?: string | null;
  /** Tags screener (JSONB array) — porte les labels durabilité (isr/greenfin/
   *  finansol) et les tags « excl-* » de la politique d'exclusion déclarée
   *  (annexe SFDR). */
  labels?: string[] | null;
  management_style?: string | null;
  gestionnaire?: string | null;
  risk_score?: number | null; // SRI 1–7
  sfdr_article?: number | null;
  esg_exclusions?: Record<string, boolean> | null; // exclusions EET {clé: bool}
  morningstar_rating?: number | null; // 1–5 étoiles
  track_record_years?: number | null; // ancienneté, en années
  aum_eur?: number | null;            // encours, en euros
  max_drawdown_3y?: number | null;    // % négatif (-22.4 = -22,4 %)

  ter?: number | null; // fraction
  ongoing_charges?: number | null; // fraction
  performance_1y?: number | null; // % annuel
  performance_3y?: number | null; // % CUMULÉ sur 3 ans
  performance_5y?: number | null; // % CUMULÉ sur 5 ans
  volatility_1y?: number | null; // %
  volatility_3y?: number | null; // %
  data_completeness?: number | null;
  /** Devise de cotation de la part (ISO, ex. « EUR », « USD »). */
  currency?: string | null;
  /** Part explicitement couverte en euro (donnée clairsemée : ~1,8 % des parts). */
  hedged?: boolean | null;
}

/**
 * Proxy « exposition/couverture euro » d'une part, pour le tilt devise doux du
 * moteur (`preferHedged`) — jamais un filtre dur. Vrai si la part est cotée en
 * euro OU explicitement couverte en euro. La donnée `hedged` seule est trop rare
 * pour être fiable (la majorité des parts la portent à false, ce qui confond
 * « non couverte » et « pas besoin de couverture » car déjà en euro) : on la
 * complète par la devise de cotation. Devise inconnue ET hedged nul → null
 * (signal indéterminé, neutre pour le tilt).
 */
export function euroHedgedProxy(row: Pick<FundRow, "currency" | "hedged">): boolean | null {
  if (row.hedged === true) return true;
  const ccy = (row.currency ?? "").trim().toUpperCase();
  if (ccy === "EUR") return true;
  if (ccy) return false; // devise étrangère connue, pas de couverture déclarée
  return null; // aucun signal exploitable
}

// Classe d'actifs canonique depuis asset_class_broad (prioritaire) puis product_type.
const BROAD_MAP: Record<string, AssetClass> = {
  action: "actions",
  actions: "actions",
  obligation: "obligations",
  obligations: "obligations",
  monetaire: "monetaire",
  "monétaire": "monetaire",
  diversifie: "diversifie",
  "diversifié": "diversifie",
  immobilier: "immobilier",
  alternatif: "alternatif",
  crypto: "crypto",
  fonds_euros: "fonds_euros",
};

const PRODUCT_MAP: Record<string, AssetClass> = {
  scpi: "immobilier",
  opci: "immobilier",
  private_equity: "alternatif",
  fcpr: "alternatif",
  crypto: "crypto",
  livret: "fonds_euros",
  fonds_euros: "fonds_euros",
};

/**
 * Classe d'actifs canonique d'un fonds, ou `null` si non classable (le fonds est
 * alors écarté de l'optimisation plutôt que rangé arbitrairement).
 */
export function canonicalAssetClass(row: FundRow): AssetClass | null {
  const broad = (row.asset_class_broad ?? "").trim().toLowerCase();
  if (broad && BROAD_MAP[broad]) return BROAD_MAP[broad];
  const pt = (row.product_type ?? "").trim().toLowerCase();
  if (pt && PRODUCT_MAP[pt]) return PRODUCT_MAP[pt];
  // ETF/OPCVM sans classe large exploitable : non classable ici.
  return null;
}

/**
 * Classe d'actifs pour AFFICHER un portefeuille déjà détenu, là où
 * `canonicalAssetClass` sert à CONSTRUIRE le prochain.
 *
 * Les deux questions ne sont pas la même. Construire demande « puis-je proposer
 * ce support ? » : une action en direct n'est pas un fonds, l'optimiseur n'a
 * rien à en faire, elle reste donc non classable. Analyser demande « qu'est-ce
 * que le client détient ? » : s'il a des actions en portefeuille, elles pèsent
 * sur son risque, et les ranger dans « Autres » revient à ne pas répondre.
 *
 * D'où cette seule extension : `action_individuelle` (plusieurs milliers de lignes,
 * toutes de `product_type = action`) se lit « Actions ». `matieres_premieres`
 * reste non classable — aucune valeur d'`AssetClass` ne la porte, et la
 * rapprocher d'« alternatif » serait un rangement faux, pas un repli.
 */
export function displayAssetClass(row: FundRow): AssetClass | null {
  const broad = (row.asset_class_broad ?? "").trim().toLowerCase();
  if (broad === "action_individuelle") return "actions";
  return canonicalAssetClass(row);
}

/**
 * Rendement annualisé attendu, en %/an : priorité au 3 ans annualisé (le plus
 * stable), repli sur 5 ans annualisé puis 1 an. `null` si aucun disponible.
 */
export function expectedAnnualReturnPct(row: FundRow): number | null {
  const a3 = annualizeCumul(row.performance_3y ?? null, 3);
  if (a3 != null) return a3;
  const a5 = annualizeCumul(row.performance_5y ?? null, 5);
  if (a5 != null) return a5;
  return row.performance_1y ?? null;
}

/**
 * Fenêtre d'historique effectivement retenue par `expectedAnnualReturnPct`
 * (même priorité 3A → 5A → 1A). `null` si aucune performance. Pure transparence :
 * ne change pas le calcul, permet d'étiqueter le chiffre pour le CGP.
 */
export function expectedReturnWindow(row: FundRow): ReturnWindow | null {
  if (annualizeCumul(row.performance_3y ?? null, 3) != null) return "3y";
  if (annualizeCumul(row.performance_5y ?? null, 5) != null) return "5y";
  if (row.performance_1y != null) return "1y";
  return null;
}

/**
 * Rétrocession distributeur ESTIMÉE, en fraction de l'encours/an, tant que les
 * conventions de distribution réelles du cabinet ne sont pas saisies. Règle de
 * place : la gestion passive (ETF/indiciel) ne rétrocède rien ; la gestion
 * active rétrocède typiquement ~50 % des frais courants au distributeur.
 * `null` si les frais sont inconnus (aucune estimation possible).
 */
export function estimateRetrocession(row: FundRow): number | null {
  // Règle de place mutualisée avec lib/remuneration (source de vérité unique).
  return estimateRetroFrac(row.ongoing_charges ?? row.ter ?? null, row.product_type, row.management_style);
}

/**
 * Convertit une ligne de fonds en `FundInput`. Renvoie `null` si le fonds n'est
 * pas optimisable (classe d'actifs inconnue, ou rendement/volatilité manquants —
 * l'optimisation moyenne-variance exige les deux).
 *
 * Estimateurs ROBUSTES : μ rétréci vers l'hypothèse de classe et σ plausibilisé
 * (cf. portfolioQuality). La perte max 3 ans (fraction signée) alimente à la fois
 * la tolérance déclarée du client (contrainte) et la pénalité de queue de
 * distribution du score de sélection (cf. estimators.drawdownPenalty).
 */
export function toFundInput(row: FundRow): FundInput | null {
  const assetClass = canonicalAssetClass(row);
  if (!assetClass) return null;

  const retPct = expectedAnnualReturnPct(row);
  const volPct = row.volatility_3y ?? row.volatility_1y ?? null;
  // Exception PE/SCPI : les classes illiquides (alternatif, immobilier) n'ont
  // souvent ni trois ans de perf ni volatilité cotée — pas un défaut du fonds,
  // la nature du véhicule. On ne les rejette pas : μ retombe sur l'hypothèse de
  // classe, σ sur l'hypothèse économique CLASS_VOL_PRIOR. Toute autre classe
  // sans mesure reste non optimisable.
  const illiquide = ILLIQUID_CLASSES.has(assetClass);
  if (!illiquide && (retPct == null || volPct == null || volPct <= 0)) return null;

  const ter = row.ongoing_charges ?? row.ter ?? null;

  // Fonds euros : volatilité plafonnée (VL annuelle → volatilité fantôme via LOCF).
  // Toutes les autres classes reçoivent un PLANCHER de plausibilité : une
  // volatilité sous-évaluée fabrique un ratio de Sharpe imbattable et rafle le
  // portefeuille (cf. portfolioQuality).
  const volFrac =
    volPct != null && volPct > 0
      ? assetClass === "fonds_euros"
        ? Math.min(volPct / 100, FONDS_EUROS_VOL_CAP)
        : plausibleVolatility(volPct / 100, assetClass)
      : (CLASS_VOL_PRIOR[assetClass] ?? 0.15);

  const window = expectedReturnWindow(row);

  return {
    isin: row.isin,
    name: row.name,
    assetClass,
    category: row.category_normalized ?? null,
    sri: row.risk_score ?? null,
    // Le moteur ne raisonne JAMAIS sur la performance passée brute : elle est
    // rétrécie vers l'hypothèse de rendement du fonds, d'autant plus fort que
    // l'historique est court (cf. portfolioQuality). Sans ça, trois ans de
    // hausse sur un compartiment deviennent une prévision et la ligne part à
    // 25 % du portefeuille.
    //
    // Les FRAIS entrent ici, et pas seulement comme départage : l'hypothèse est
    // celle de la classe corrigée de l'écart aux frais médians de cette classe.
    // C'est le seul terme de l'espérance qui distingue deux fonds d'une même
    // classe sans regarder leur passé.
    expectedReturn: plannedReturn(retPct != null ? retPct / 100 : null, assetClass, window, ter),
    returnWindow: window,
    volatility: volFrac,
    ter: ter ?? null,
    retrocession: estimateRetrocession(row),
    sfdr: row.sfdr_article ?? null,
    labels: row.labels ?? null,
    esgExclusions: row.esg_exclusions ?? null,
    rating: row.morningstar_rating ?? null,
    trackRecordYears: row.track_record_years ?? null,
    aum: row.aum_eur ?? null,
    maxDrawdown: row.max_drawdown_3y != null ? row.max_drawdown_3y / 100 : null,
    managementStyle: row.management_style ?? null,
    gestionnaire: row.gestionnaire ?? null,
    productType: row.product_type ?? null,
    region: row.region_normalized ?? null,
    sector: row.sector ?? null,
    exclusionPolicies: (row.labels ?? []).filter((l) => l.startsWith("excl-")),
    dataCompleteness: row.data_completeness ?? null,
    euroHedged: euroHedgedProxy(row),
  };
}

/** Convertit un lot de lignes en `FundInput`, en écartant les non-optimisables. */
export function toFundInputs(rows: FundRow[]): {
  inputs: FundInput[];
  dropped: number;
} {
  const inputs: FundInput[] = [];
  let dropped = 0;
  for (const r of rows) {
    const fi = toFundInput(r);
    if (fi) inputs.push(fi);
    else dropped += 1;
  }
  return { inputs, dropped };
}
