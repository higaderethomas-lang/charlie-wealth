const HTML_ENTITIES: Record<string, string> = {
  "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'",
};

export function decodeHtml(s: string | null | undefined): string {
  if (!s) return s ?? "";
  return s.replace(/&amp;|&lt;|&gt;|&quot;|&#39;|&apos;/g, (m) => HTML_ENTITIES[m] ?? m);
}

export const nf  = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
export const nf1 = new Intl.NumberFormat("fr-FR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
export const nf2 = new Intl.NumberFormat("fr-FR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Frais en pourcentage — DEUX décimales sous le point de pourcentage.
 *
 * `pct` arrondit au dixième, ce qui écrit « 0,0 % » pour tout l'univers low cost :
 * un ETF à 0,05 % et un autre à 0,07 % devenaient le même chiffre, et le bandeau
 * de réponse du screener (qui, lui, distingue) semblait contredire la ligne du
 * tableau juste en dessous. Au-delà du point, le dixième suffit — « 1,45 % » et
 * « 1,5 % » se lisent pareil.
 */
export function fmtFees(v: number | null | undefined): string {
  if (v == null) return "-";
  return `${Math.abs(v) < 1 ? nf2.format(v) : nf1.format(v)} %`;
}

export function pct(v: number | null | undefined, sign = false): string {
  if (v == null) return "-";
  return (sign && v > 0 ? "+" : "") + nf1.format(v) + " %";
}

/**
 * Véhicules « pierre-papier » (SCPI / OPCI / SCI) : leurs frais courants sont des
 * frais de GESTION prélevés sur les loyers encaissés, pas un TER (% de l'actif
 * net par an). Les étiqueter « TER » induit en erreur — 13 % de loyers n'est pas
 * comparable à un TER d'OPCVM (~0,2 à 2 %). Les REIT (actions immobilières cotées)
 * ne sont PAS concernés : product_type = action, vrai TER.
 */
export function isPropertyVehicle(productType: string | null | undefined): boolean {
  return ["scpi", "opci", "sci"].includes((productType ?? "").toLowerCase());
}

/** Libellé complet des frais courants selon le type de produit. */
export function ongoingChargeLabel(productType: string | null | undefined): string {
  return isPropertyVehicle(productType) ? "Frais de gestion" : "Frais courants (OCF/TER)";
}

/** Libellé court (colonnes/puces) : « Gestion » pour la pierre-papier, sinon « TER ». */
export function ongoingChargeShort(productType: string | null | undefined): string {
  return isPropertyVehicle(productType) ? "Gestion" : "TER";
}

/**
 * Convertit une fraction de frais stockée en base (canonique : 0.018 = 1,8 %)
 * en pourcentage d'affichage (1.8). Source de vérité unique pour TER / frais
 * courants, utilisée à la frontière API. Renvoie null si absent.
 * Arrondi à 4 décimales pour neutraliser le bruit flottant (0.018*100 = 1.7999…).
 */
export function feeFracToPct(v: number | null | undefined): number | null {
  if (v == null) return null;
  return Math.round(v * 1e6) / 1e4;
}

/**
 * Convertit une performance CUMULÉE sur N années (ex: 57.5 = +57,5 % sur 3 ans)
 * en performance ANNUALISÉE (%/an), convention standard CGP (Morningstar/Quantalys).
 * La base stocke les perfs 3y/5y en cumulé ; la frontière API les annualise.
 * Doit rester aligné avec la fonction SQL inv_annualize() (vue + RPC).
 * Renvoie null si absent, ou si la perte est ≥ 100 % (donnée invalide, base ≤ 0).
 */
export function annualizeCumul(
  cumulPct: number | null | undefined,
  years: number,
): number | null {
  if (cumulPct == null) return null;
  if (cumulPct <= -100) return null;
  return Math.round((Math.pow(1 + cumulPct / 100, 1 / years) - 1) * 1e4) / 1e2;
}

// Produits à taux ANNUEL (SCPI = taux de distribution, livret = taux) : leurs
// perfs multi-années sont déjà annuelles, ne pas les annualiser. Les autres
// (OPCVM/ETF/action…) stockent du cumulé. Aligné avec inv_annualize_pt() (SQL).
const ANNUAL_RATE_TYPES = new Set(["scpi", "livret"]);
export function annualizeForType(
  cumulPct: number | null | undefined,
  years: number,
  productType: string | null | undefined,
): number | null {
  if (cumulPct == null) return null;
  if (productType && ANNUAL_RATE_TYPES.has(productType)) return cumulPct;
  return annualizeCumul(cumulPct, years);
}

// ─── Perf nette de frais (côté client) ───────────────────────────────────────
// La perf VL est DÉJÀ nette du TER/frais courants (la VL est publiée nette des
// frais du fonds). Le seul surcoût client AU-DESSUS de la VL est le frais de
// gestion du CONTRAT (enveloppe). On ne re-soustrait donc JAMAIS le TER ni la
// rétrocession (déjà dans les frais courants reflétés par la VL) — sinon double
// comptage. La rétro est la rému du CGP, prélevée DANS les frais courants : elle
// reste informative, jamais déduite ici.

// Frais de gestion annuels par défaut, par enveloppe (%/an). Paramétrables :
// surchargeables via une prop UI. PEA/CTO = titres en direct, pas de frais
// d'enveloppe ; AV/PER = frais de gestion des unités de compte.
export const CONTRACT_FEE_DEFAULTS: Record<string, number> = {
  "AV-FR": 0.8,
  "AV-LUX": 0.8,
  PER: 0.6,
  "PEA": 0,
  "PEA-PME": 0,
  CTO: 0,
};

export const CONTRACT_FEE_LABELS: Record<string, string> = {
  "AV-FR": "Assurance-vie (France)",
  "AV-LUX": "Assurance-vie (Luxembourg)",
  PER: "PER",
  "PEA": "PEA",
  "PEA-PME": "PEA-PME",
  CTO: "Compte-titres",
};

/**
 * Performance ANNUELLE nette pour le client : perf annualisée du fonds (déjà
 * nette de TER) moins le frais de gestion annuel du contrat. Renvoie null si la
 * perf est absente. Le frais est en %/an (ex: 0.8). Ne déduit ni TER ni rétro.
 */
export function perfNetteClient(
  perfAnnuelPct: number | null | undefined,
  fraisContratPct: number | null | undefined,
): number | null {
  if (perfAnnuelPct == null) return null;
  return Math.round((perfAnnuelPct - (fraisContratPct ?? 0)) * 1e2) / 1e2;
}

// 🛑 PAS DE `eur` ICI, ET IL NE FAUT PAS EN REMETTRE. Il y en avait un, sans aucun
// appelant, qui rendait des MILLIONS (« 12 M€ ») là où les deux `eur` vivants du projet
// rendent des euros : `lib/simulateurs/types` (« 38 194 € ») et `lib/pptx/theme`. Comme
// `@/lib/format` est le module qu'un auto-import propose en premier, il n'attendait qu'un
// import distrait pour prendre un montant en euros et l'afficher en millions, en silence.
//
// Ce qu'il prétendait faire, c'est `fmtAum` juste en dessous, qui part d'un montant en
// euros et choisit lui-même son ordre de grandeur.

export function fmtAum(v: number | null | undefined): string {
  if (v == null) return "-";
  const m = v / 1_000_000;
  if (m >= 1000) return nf.format(Math.round(m / 100) * 100) + " M€";
  return nf1.format(m) + " M€";
}

// Montant unitaire en euros, 2 décimales (ex. prix de part SCPI : « 458,00 € »).
const nfEur = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function fmtEur(v: number | null | undefined): string {
  if (v == null) return "-";
  return nfEur.format(v) + " €";
}

export function fmtAumShort(v: number | null | undefined): string {
  if (v == null) return "-";
  const bn = v / 1_000_000_000;
  if (bn >= 10) return `${Math.round(bn)} Md€`;
  if (bn >= 1)  return `${nf1.format(bn)} Md€`;
  const m = v / 1_000_000;
  if (m >= 100) return `${Math.round(m)} M€`;
  if (m >= 1)   return `${nf1.format(m)} M€`;
  return `< 1 M€`;
}

export function dt(iso: string | null | undefined): string {
  if (!iso) return "-";
  // Défensif : une date au format français JJ/MM/AAAA serait interprétée par
  // `new Date()` comme MM/JJ (convention US) → jour et mois inversés. On la
  // convertit en ISO avant parsing. (Cas vu sur l'extraction DICI.)
  const fr = iso.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const norm = fr ? `${fr[3]}-${fr[2]}-${fr[1]}` : iso;
  const d = new Date(norm);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("fr-FR");
}

export function fmtSharpe(v: number | null | undefined): string {
  if (v == null) return "-";
  return nf2.format(v);
}

export function fmtYears(v: number | null | undefined): string | null {
  if (v == null) return null;
  return nf1.format(v) + " ans";
}

const PRODUCT_TYPE_LABELS: Record<string, string> = {
  opcvm: "OPCVM", etf: "ETF", scpi: "SCPI", fps: "FPS",
  "fonds-euros": "Fonds euros", fonds_euros: "Fonds euros", opci: "OPCI",
  fcp: "FCP", sicav: "SICAV", fpci: "FPCI", fcpr: "FCPR", fcpi: "FCPI", fip: "FIP",
  action: "Action", obligation: "Obligation", crypto: "Crypto", livret: "Livret",
};

export function productTypeLabel(v: string | null | undefined): string | null {
  if (!v) return null;
  return PRODUCT_TYPE_LABELS[v.toLowerCase()] ?? (v.charAt(0).toUpperCase() + v.slice(1));
}

export function capitalize(v: string | null | undefined): string | null {
  if (!v) return null;
  return v.charAt(0).toUpperCase() + v.slice(1);
}

/**
 * Pose les espaces insécables d'un texte écrit à la main (exemples de demande,
 * phrases d'illustration) : espace fine insécable (U+202F) entre les milliers,
 * avant « % », « € », « k€ », « M€ » et avant « ? », « ! », « ; » ; espace
 * insécable (U+00A0) avant « : ». Un exemple qui se coupait entre « 41 » et « % »,
 * ou laissait un « ? » seul sur sa ligne, se lisait mal (QA du 24/11/2026).
 *
 * Pour l'AFFICHAGE seulement : les listes d'exemples gardent leurs espaces
 * ordinaires, que les lecteurs de demande (`readFeeBrief`…) savent lire. Pur.
 */
export function insecables(texte: string): string {
  return texte
    .replace(/(\d) (?=\d{3}(?!\d))/g, "$1\u202f")
    .replace(/ (?=(?:[kM]|Md)?€|%)/g, "\u202f")
    .replace(/ (?=[?!;])/g, "\u202f")
    .replace(/ (?=:)/g, "\u00a0");
}

/**
 * Zones géographiques : la base stocke des codes anglais en minuscules (world,
 * usa, emerging…). Une seule table de libellés pour toute l'app — la fiche
 * contrat avait la sienne, la fiche fonds capitalisait le code brut et
 * affichait « World » et « Emerging » en plein milieu d'une interface
 * française.
 */
const REGION_LABEL: Record<string, string> = {
  world: "Monde", europe: "Europe", eurozone: "Zone euro", france: "France",
  germany: "Allemagne", switzerland: "Suisse", uk: "Royaume-Uni",
  usa: "États-Unis", north_america: "Amérique du Nord",
  emerging: "Émergents", china: "Chine", india: "Inde", brazil: "Brésil",
  asia: "Asie", japan: "Japon", pacific: "Pacifique", latam: "Amérique latine",
  africa: "Afrique", middle_east: "Moyen-Orient",
};

/** Libellé français d'une zone. Repli : majuscule initiale, tirets bas ôtés. */
export function regionLabel(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const k = raw.trim().toLowerCase();
  return REGION_LABEL[k] ?? k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, " ");
}

/**
 * Répartition en pourcentages entiers qui somment EXACTEMENT à 100.
 *
 * Arrondir chaque part dans son coin donne 87 + 10 + 4 = 101 : trois nombres
 * justes qui, mis côte à côte sous un même total, se contredisent. Méthode du
 * plus fort reste — on prend les parties entières, puis on distribue les points
 * manquants aux plus grosses décimales. PURE.
 *
 * Rend un tableau vide si le total est nul : il n'y a alors pas de part à dire.
 */
export function sharesTo100(values: number[]): number[] {
  const total = values.reduce((a, v) => a + v, 0);
  if (!(total > 0)) return values.map(() => 0);
  const exact = values.map((v) => (v / total) * 100);
  const base = exact.map(Math.floor);
  let reste = 100 - base.reduce((a, v) => a + v, 0);
  const ordre = exact
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of ordre) {
    if (reste <= 0) break;
    base[i] += 1;
    reste -= 1;
  }
  return base;
}

// Nom de groupe sans préfixe « Groupe » redondant : la valeur en base contient
// parfois déjà « Groupe » (ex. « Groupe Apicil »), alors que les fiches
// préfixent elles-mêmes « Groupe … ». Évite le doublon « Groupe Groupe Apicil ».
export function groupeName(g: string | null | undefined): string {
  if (!g) return "";
  return g.replace(/^\s*groupe\s+/i, "");
}
