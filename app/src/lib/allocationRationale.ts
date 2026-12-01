// Générateur de restitution — construit la présentation d'allocation à partir du
// résultat d'optimisation. 100 % DÉTERMINISTE (aucun appel LLM/API payante) :
// le texte est produit par un banc de phrases piloté par les données du fonds
// (classe d'actifs, catégorie, style, SFDR, SRI, poids). La structure reprend le
// modèle « proposition / Cardif ELITE » fourni : contexte & objectifs, répartition
// par classe, tableau détaillé, justification par support, profil de risque
// (SRI + SFDR), convictions de gestion, avertissements MIF II.

import type { AllocationResult, AllocationLine, AssetClass } from "./optimizer";
import type { PresentationExtras } from "./presentationExtras";
import type { DeckDoc } from "./cabinetPolicy";
import { OFFICIAL_LABEL_KEYS, isTerExempt } from "./profileToConstraints";

/** Libellé lisible des labels officiels de durabilité (isr/greenfin/finansol —
 *  cf. OFFICIAL_LABEL_KEYS). Un référentiel indépendant de l'article SFDR :
 *  un fonds peut porter l'un sans l'autre (cf. filterUniverse, esg=labelise). */
const LABEL_DISPLAY: Record<string, string> = {
  isr: "Label ISR",
  greenfin: "Label Greenfin",
  finansol: "Label Finansol",
};

/** Labels officiels PORTÉS par la ligne, triés pour un affichage déterministe.
 *  `line.labels` mélange labels officiels et tags internes (« excl-tabac »…,
 *  cf. allocationInput.ts) — on ne retient que les officiels. Comparaison SANS
 *  CASSE : la base porte les deux graphies selon la source (« isr »/« ISR »),
 *  même règle que le filtre `esg=labelise` (profileToConstraints.ts). */
export function officialLabels(line: AllocationLine): string[] {
  const lower = new Set((line.labels ?? []).map((l) => l.toLowerCase()));
  return OFFICIAL_LABEL_KEYS.filter((k) => lower.has(k)).map((k) => LABEL_DISPLAY[k]);
}

export interface PresentationOptions {
  contractName: string;
  /** Nom de profil (sinon déduit du SRI moyen pondéré). */
  profileLabel?: string;
  /** Taille de l'univers du contrat (nb de supports disponibles). */
  universeSize?: number | null;
  /** Libellé de date (ex. « Février 2026 ») — pas de Date.now() ici (pur). */
  asOfLabel?: string;
  /** Cabinet / conseiller, pour l'en-tête. */
  advisorName?: string | null;
  /**
   * Mentions PROPRES au cabinet (« Mon cabinet », section Documents), ajoutées
   * aux quatre mentions réglementaires. Elles s'ajoutent, elles ne remplacent
   * pas : les quatre standards portent une obligation, pas un goût de mise en
   * page, et un cabinet ne les retire pas depuis un écran de réglages.
   */
  extraDisclaimers?: string[];
}

export interface ClassBreakdownRow {
  assetClass: AssetClass;
  label: string;
  weight: number;
  role: string;
}

export interface SriBucket {
  sri: number;
  weight: number;
}

export interface SfdrBucket {
  article: number | "n/a";
  weight: number;
  funds: number;
}

export interface AllocationPresentation {
  title: string;
  subtitle: string;
  advisor: string | null;
  asOf: string | null;
  headline: {
    supports: number;
    weightedSri: number | null;
    expectedReturnPct: number;
    volatilityPct: number;
    /**
     * Perte maximale historique des supports sur trois ans, pondérée (nombre
     * NÉGATIF en %). C'est la question que pose le client — « combien je peux
     * perdre ? » — et à laquelle ni la volatilité ni le SRI ne répondent en
     * clair. null si aucun support ne porte l'information.
     */
    maxDrawdownPct: number | null;
    profileLabel: string;
  };
  objectives: string[];
  classBreakdown: ClassBreakdownRow[];
  table: AllocationLine[];
  perFundRationale: { isin: string; name: string; text: string }[];
  riskProfile: {
    sriDistribution: SriBucket[];
    weightedSri: number | null;
    profileLabel: string;
    sfdrDistribution: SfdrBucket[];
  };
  convictions: { title: string; text: string }[];
  disclaimers: string[];
  /** Blocs additionnels de l'atelier (expo géo/secteurs, projets, corrélation,
      projection, back-test), collectés au téléchargement. Absents = sections
      simplement omises des documents. */
  extras?: PresentationExtras;
  /**
   * Réglages de document du cabinet (« Mon cabinet », section Documents) :
   * mentions de couverture et de pied, sections retirées, étapes de clôture,
   * coordonnées et mentions légales. Absent = les valeurs par défaut de Charlie.
   *
   * Porté par la présentation et non par un argument de `buildAllocationDeck` :
   * le deck est aussi refabriqué côté serveur depuis une présentation
   * sérialisée (page de résultat envoyée par mail), où un argument se perdrait.
   */
  doc?: DeckDoc;
}

export const CLASS_LABEL: Record<AssetClass, string> = {
  actions: "Actions",
  obligations: "Obligations / Crédit",
  monetaire: "Monétaire",
  diversifie: "Allocations flexibles",
  immobilier: "Immobilier (SCPI / SCI)",
  alternatif: "Alternatif (Private Equity)",
  crypto: "Crypto-actifs",
  fonds_euros: "Fonds Euros",
};

// Rôle d'une classe, en colonne de tableau : un groupe nominal, pas une phrase
// de plaquette. « Alpha tactique, gestion active multi-actifs » et « Moteur de
// performance long terme, diversifié géographiquement » disaient surtout qu'un
// document commercial était passé par là.
const CLASS_ROLE: Record<AssetClass, string> = {
  actions: "Performance à long terme",
  obligations: "Portage, volatilité contenue",
  monetaire: "Liquidité disponible",
  diversifie: "Gestion flexible, multi-actifs",
  immobilier: "Rendement récurrent, peu corrélé",
  alternatif: "Prime d'illiquidité du non coté",
  crypto: "Dynamisation plafonnée",
  fonds_euros: "Capital garanti, liquidité immédiate",
};

/**
 * Les cinq profils MIF du formulaire, seuls libellés qu'un rapport client a le
 * droit d'annoncer. Sert à valider un profil venu de l'URL avant de l'imprimer.
 */
export const PROFILS_MIF: ReadonlySet<string> = new Set([
  "Prudent", "Modéré", "Équilibré", "Dynamique", "Offensif",
]);

/**
 * Profil d'investisseur déduit du SRI moyen pondéré (échelle 1–7).
 *
 * Repli SEULEMENT quand aucun profil n'a été déclaré. Les appliquer à un
 * portefeuille dont le profil est connu le renommerait — c'est ce que faisait la
 * présentation servie par l'API, qui annonçait « Modéré » un portefeuille demandé
 * « Équilibré ».
 *
 * ⚠️ Ces seuils suivent une version ANTÉRIEURE des bandes SRI (les bandes
 * actuelles sont 1–3 / 2–4 / 3–4 / 4–5 / 4–6, cf. `sriBandLabel`). Ils sont
 * laissés tels quels À DESSEIN : les changer déplacerait le libellé des
 * portefeuilles EXISTANTS analysés sans profil déclaré (écran « Analyser »),
 * ce qui est un choix produit, pas un alignement de documentation.
 */
export function profileFromSri(sri: number | null): string {
  if (sri == null) return "Sur mesure";
  if (sri < 2.5) return "Prudent";
  if (sri < 3.5) return "Modéré";
  if (sri < 4.5) return "Équilibré";
  if (sri < 5.5) return "Dynamique";
  return "Offensif";
}

function pct(x: number, digits = 1): number {
  const p = Math.pow(10, digits);
  return Math.round(x * 100 * p) / p;
}

/**
 * Décimale FRANÇAISE avant toute interpolation dans une phrase : 25.9 → « 25,9 ».
 *
 * Les tableaux et les chiffres clés des decks passent par les helpers de
 * `pptx/theme` ; ces phrases-ci sont bâties à la main et sortaient donc avec un
 * point décimal anglais au milieu d'un document français remis au client.
 */
function fr(n: number): string {
  return String(n).replace(".", ",");
}

/** Justification d'un support : style de gestion, classe, SFDR, SRI, rôle, poids. */
export function fundRationale(line: AllocationLine): string {
  const parts: string[] = [];
  const cat = line.category || CLASS_LABEL[line.assetClass];
  const style =
    line.category && /etf|indiciel|tracker/i.test(line.category)
      ? "gestion indicielle à bas coût"
      : "gestion active";

  // Phrase 1 : nature + rôle dans la poche.
  parts.push(
    `${cat} retenu en ${style}. ${roleSentence(line)}`,
  );

  // Phrase 2 : couple rendement/risque observé.
  const r = pct(line.expectedReturn);
  const v = pct(line.volatility);
  if (Number.isFinite(r) && Number.isFinite(v)) {
    parts.push(
      `Rendement annualisé attendu ~${fr(r)} % pour une volatilité ~${fr(v)} %` +
        (line.sri != null ? ` (SRI ${line.sri})` : "") +
        ".",
    );
  }

  // Phrase 3 : durabilité si Article 8/9.
  if (line.sfdr === 8 || line.sfdr === 9) {
    parts.push(
      line.sfdr === 9
        ? "Classé Article 9 SFDR (objectif d'investissement durable)."
        : "Classé Article 8 SFDR (caractéristiques ESG promues).",
    );
  }

  // Phrase 3b : label(s) officiel(s) de durabilité — référentiel INDÉPENDANT de
  // l'article SFDR (un fonds peut porter l'un sans l'autre). Sans cette phrase,
  // un CGP filtrant sur « Labellisé » ne pouvait jamais expliquer à son client
  // pourquoi CE fonds a été retenu quand son SFDR seul (parfois Art. 6) ne le
  // justifie pas.
  const labels = officialLabels(line);
  if (labels.length > 0) {
    parts.push(`${labels.join(", ")}.`);
  }

  // Phrase 4 : justification du poids.
  parts.push(weightSentence(line));

  return parts.join(" ");
}

/**
 * Rôle qualitatif d'un support, en une phrase (deck PowerPoint : version courte
 * de la justification).
 *
 * Une phrase par classe, donc deux fonds actions portent la même : c'est assumé,
 * le rôle EST celui de la poche. Ce qui les distingue (catégorie, rendement
 * attendu, volatilité) est posé à côté par le deck, en chiffres. La version
 * précédente enrobait la même information de « Contribue au moteur de
 * performance actions du portefeuille », qui s'imprimait deux fois à l'identique
 * sur la même slide.
 */
export function roleSentence(line: AllocationLine): string {
  switch (line.assetClass) {
    case "fonds_euros":
      return "Socle du portefeuille : capital garanti, amortit les chocs de marché.";
    case "monetaire":
      return "Réserve de liquidité, quasi sans risque.";
    case "obligations":
      return "Portage régulier, atténue la volatilité d'ensemble.";
    case "diversifie":
      return "Le gérant ajuste l'exposition selon le cycle de marché.";
    case "actions":
      return "Moteur de performance du portefeuille.";
    case "immobilier":
      return "Rendement récurrent, peu corrélé aux marchés cotés.";
    case "crypto":
      return "Poche de dynamisation, plafonnée pour borner le risque.";
    default:
      return "Diversifie l'ensemble.";
  }
}

function weightSentence(line: AllocationLine): string {
  if (line.weight >= 15)
    return `Position de conviction (${fr(line.weight)} %), pilier du portefeuille.`;
  if (line.weight >= 7)
    return `Pondération significative (${fr(line.weight)} %) au service du couple rendement/risque.`;
  return `Pondération mesurée (${fr(line.weight)} %) pour diversifier sans concentrer le risque.`;
}

/** Distribution du poids par SRI (buckets 1–7), pour l'histogramme de risque. */
export function sriDistribution(lines: AllocationLine[]): SriBucket[] {
  const buckets: SriBucket[] = Array.from({ length: 7 }, (_, i) => ({
    sri: i + 1,
    weight: 0,
  }));
  for (const l of lines) {
    if (l.sri != null && l.sri >= 1 && l.sri <= 7) {
      buckets[l.sri - 1].weight += l.weight;
    }
  }
  return buckets.map((b) => ({ sri: b.sri, weight: Math.round(b.weight * 10) / 10 }));
}

/**
 * Répartition du poids par article SFDR. Quatre seaux possibles : 9, 8, 6 et
 * « n/a » (article inconnu).
 *
 * 🛑 Ce dernier seau existait dans le TYPE mais jamais dans les faits : la clé
 * se calculait `l.sfdr === 8 || l.sfdr === 9 ? l.sfdr : 6`, donc tout support
 * sans article renseigné était compté en « Article 6 ». Le portefeuille annonçait
 * ainsi « Art. 6 : 72 % » à l'écran et dans l'anneau du deck remis au client,
 * là où la vérité était « nous ne savons pas pour 72 % de l'encours ».
 *
 * Un article 6 se déclare (« ce produit ne poursuit aucun objectif de
 * durabilité ») ; une absence ne se déclare pas. Confondre les deux, c'est
 * documenter un recueil DDA avec une donnée que personne n'a fournie.
 */
export function sfdrDistribution(lines: AllocationLine[]): SfdrBucket[] {
  const map = new Map<number | "n/a", { weight: number; funds: number }>();
  for (const l of lines) {
    const key: number | "n/a" =
      l.sfdr === 6 || l.sfdr === 8 || l.sfdr === 9 ? l.sfdr : "n/a";
    const cur = map.get(key) ?? { weight: 0, funds: 0 };
    cur.weight += l.weight;
    cur.funds += 1;
    map.set(key, cur);
  }
  return [...map.entries()]
    .map(([article, v]) => ({
      article,
      weight: Math.round(v.weight * 10) / 10,
      funds: v.funds,
    }))
    // Articles décroissants, « n/a » en dernier. `Number("n/a")` vaut NaN et un
    // comparateur qui rend NaN laisse l'ordre au hasard de l'implémentation.
    .sort((a, b) => rangSfdr(a.article) - rangSfdr(b.article));
}

/** Rang d'affichage d'un seau SFDR : 9, 8, 6, puis l'inconnu. */
function rangSfdr(article: number | "n/a"): number {
  return article === "n/a" ? Number.POSITIVE_INFINITY : -article;
}

/** Répartition par classe d'actifs à partir des lignes (poids en %), triée par
 *  poids décroissant. Partagée par le parcours « analyser » qui reconstruit une
 *  présentation depuis un portefeuille existant (pas de résultat d'optimisation). */
export function classBreakdownFromLines(lines: AllocationLine[]): ClassBreakdownRow[] {
  const weights = new Map<AssetClass, number>();
  for (const l of lines) {
    weights.set(l.assetClass, (weights.get(l.assetClass) ?? 0) + l.weight);
  }
  return [...weights.entries()]
    .map(([assetClass, weight]) => ({
      assetClass,
      label: CLASS_LABEL[assetClass],
      weight: Math.round(weight * 10) / 10,
      role: CLASS_ROLE[assetClass],
    }))
    .sort((a, b) => b.weight - a.weight);
}

/** Une poche du portefeuille : une classe d'actifs, son poids, ses supports. */
export interface Poche<L> {
  /** Classe d'actifs, ou `autre:<catégorie>` pour une classe inconnue. */
  key: string;
  label: string;
  weight: number;
  lines: L[];
}

/**
 * Lignes du tableau rangées par poche (classe d'actifs), dans l'ordre de la
 * répartition par classe : l'allocation se lit poche par poche, du plus gros
 * poids au plus petit, comme le graphe qui la précède.
 *
 * Le poids d'une poche est celui de la répartition quand elle le porte, pour que
 * le tableau et le graphe affichent le même chiffre ; à défaut, la somme des
 * lignes. Une classe inconnue se range sous sa catégorie brute, puis « Autres ».
 * L'ordre des lignes dans une poche est celui du tableau.
 */
export function groupByPoche<
  L extends { assetClass: string; category?: string | null; weight: number },
>(table: L[], breakdown: { assetClass: string; weight: number }[] = []): Poche<L>[] {
  const known = (c: string): c is AssetClass => c in CLASS_LABEL;
  const byKey = new Map<string, Poche<L>>();
  for (const l of table) {
    const isKnown = known(l.assetClass);
    const key = isKnown ? l.assetClass : `autre:${l.category ?? ""}`;
    let poche = byKey.get(key);
    if (!poche) {
      const label = isKnown
        ? CLASS_LABEL[l.assetClass as AssetClass]
        : (l.category ?? "").trim() || "Autres";
      poche = { key, label, weight: 0, lines: [] };
      byKey.set(key, poche);
    }
    poche.lines.push(l);
    poche.weight += l.weight;
  }
  const rang = new Map(breakdown.map((b, i) => [b.assetClass, i]));
  for (const poche of byKey.values()) {
    const b = breakdown.find((r) => r.assetClass === poche.key);
    poche.weight = b ? b.weight : Math.round(poche.weight * 10) / 10;
  }
  return [...byKey.values()].sort((a, b) => {
    const ra = rang.get(a.key);
    const rb = rang.get(b.key);
    if (ra != null && rb != null) return ra - rb;
    if (ra != null) return -1;
    if (rb != null) return 1;
    return b.weight - a.weight;
  });
}

/** Construit la présentation complète à partir du résultat d'optimisation. */
export function buildPresentation(
  result: AllocationResult,
  opts: PresentationOptions,
): AllocationPresentation {
  const profileLabel = opts.profileLabel ?? profileFromSri(result.weightedSri);
  const expectedReturnPct = pct(result.expectedReturn);
  const volatilityPct = pct(result.volatility);

  // Supports réellement retenus : on exclut les poids nuls (l'optimiseur peut
  // laisser un candidat à 0,0 %, aligné sur la matrice de covariance pour les
  // curseurs, mais il ne doit ni compter comme « support » ni encombrer la
  // présentation statique — compteur, table détail, rationales, distributions).
  const lines = result.lines.filter((l) => l.weight > 0);

  // Répartition par classe, triée par poids décroissant.
  const classBreakdown: ClassBreakdownRow[] = (
    Object.entries(result.classWeights) as [AssetClass, number][]
  )
    .map(([assetClass, weight]) => ({
      assetClass,
      label: CLASS_LABEL[assetClass],
      weight: Math.round(weight * 10) / 10,
      role: CLASS_ROLE[assetClass],
    }))
    .sort((a, b) => b.weight - a.weight);

  const objectives: string[] = [
    `Performance annualisée cible : ~${expectedReturnPct} % (taux sans risque + prime de risque du portefeuille).`,
    `Volatilité attendue : ~${volatilityPct} % annualisée.`,
    result.weightedSri != null
      ? `SRI moyen pondéré : ~${round1(result.weightedSri)} / 7, profil ${profileLabel}.`
      : `Profil ${profileLabel}.`,
    // « Univers libre » / « Univers d'exemple » ne sont pas des noms de
    // contrat — le gabarit « du contrat X » les traitait comme tel
    // (« du contrat Univers libre »), grammaticalement faux.
    opts.contractName === "Univers libre" || opts.contractName === "Univers d'exemple"
      ? opts.universeSize
        ? `Univers d'investissement : ${opts.universeSize} supports (${opts.contractName}).`
        : `Univers d'investissement : ${opts.contractName}.`
      : opts.universeSize
        ? `Univers d'investissement : ${opts.universeSize} supports du contrat ${opts.contractName}.`
        : `Univers d'investissement : supports du contrat ${opts.contractName}.`,
    `Nombre de supports retenus : ${lines.length} (portefeuille resserré, 4 à 7 lignes).`,
  ];

  // Convictions = 3 lignes de plus fort poids + une conviction sur le coût moyen.
  const top = [...lines].sort((a, b) => b.weight - a.weight).slice(0, 3);
  const convictions = top.map((l) => ({
    title: `${l.name} : ${fr(l.weight)} %`,
    text: fundRationale(l),
  }));
  const { ter: avgTer, excludedWeight } = weightedTerDetail(lines);
  if (avgTer != null) {
    convictions.push({
      title: `Coût moyen ~${fr(round2(avgTer * 100))} %${excludedWeight > 0 ? " hors SCPI" : ""}`,
      text:
        excludedWeight > 0
          ? "Frais courants moyens pondérés maîtrisés, optimisés par le recours aux ETF sur les poches efficientes. " +
            "Les SCPI en sont exclues : leurs frais se prélèvent sur les loyers encaissés et le rendement publié en est déjà net."
          : "Frais courants moyens pondérés maîtrisés, optimisés par le recours aux ETF sur les poches efficientes.",
    });
  }

  return {
    title: `Portefeuille ${profileLabel}, ${opts.contractName}`,
    subtitle: `${lines.length} supports · profil ${profileLabel}`,
    advisor: opts.advisorName ?? null,
    asOf: opts.asOfLabel ?? null,
    headline: {
      supports: lines.length,
      weightedSri: result.weightedSri != null ? round1(result.weightedSri) : null,
      expectedReturnPct,
      volatilityPct,
      maxDrawdownPct:
        result.weightedMaxDrawdown != null ? round1(result.weightedMaxDrawdown * 100) : null,
      profileLabel,
    },
    objectives,
    classBreakdown,
    table: lines,
    perFundRationale: lines.map((l) => ({
      isin: l.isin,
      name: l.name,
      text: fundRationale(l),
    })),
    riskProfile: {
      sriDistribution: sriDistribution(lines),
      weightedSri: result.weightedSri != null ? round1(result.weightedSri) : null,
      profileLabel,
      sfdrDistribution: sfdrDistribution(lines),
    },
    convictions,
    disclaimers: [
      "Les performances passées ne préjugent pas des performances futures.",
      "Les unités de compte ne bénéficient pas de la garantie en capital : la valeur des placements peut évoluer à la hausse comme à la baisse.",
      "Ce document est informatif et ne constitue pas un conseil en investissement personnalisé au sens de la directive MIF II.",
      "L'investisseur est invité à lire les documents d'informations clés (DIC/DICI) avant toute souscription.",
      ...(opts.extraDisclaimers ?? []).map((d) => d.trim()).filter(Boolean),
    ],
  };
}

/**
 * Frais courants moyens pondérés, en FRACTION, **hors véhicules dont les frais
 * ne sont pas un TER** (SCPI : prélevés sur les loyers, rendement publié déjà
 * net — cf. isTerExempt). Les moyenner ensemble additionnait deux natures de
 * frais : un portefeuille à 10 % de SCPI voyait son coût moyen affiché passer de
 * ~0,5 % à ~1,3 % sans que rien ne coûte davantage au client.
 *
 * Le poids exclu est renvoyé pour que les surfaces d'affichage puissent DIRE ce
 * qui n'est pas compté (« hors SCPI »), plutôt que de publier une moyenne dont
 * le périmètre serait muet. Règle produit.
 */
export function weightedTerDetail(lines: AllocationLine[]): {
  ter: number | null;
  /** Poids cumulé (en %) des lignes détenues écartées du calcul. */
  excludedWeight: number;
} {
  let acc = 0;
  let wsum = 0;
  let excludedWeight = 0;
  for (const l of lines) {
    if (isTerExempt(l)) {
      if (l.weight > 0) excludedWeight += l.weight;
      continue;
    }
    if (l.ter != null && Number.isFinite(l.ter)) {
      acc += l.ter * l.weight;
      wsum += l.weight;
    }
  }
  return { ter: wsum > 0 ? acc / wsum : null, excludedWeight };
}

/** Frais courants moyens pondérés seuls (cf. weightedTerDetail). */
export function weightedTer(lines: AllocationLine[]): number | null {
  return weightedTerDetail(lines).ter;
}

function round1(x: number): number {
  return Math.round(x * 10) / 10;
}
function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

