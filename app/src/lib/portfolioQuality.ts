// Garde-fous « portefeuille présentable » — ce qui sépare une optimisation
// statistiquement correcte d'une allocation qu'un conseiller peut poser sur la
// table en rendez-vous.
//
// Le moteur moyenne-variance fait ce qu'on lui demande : il maximise le ratio de
// Sharpe sur les chiffres qu'on lui donne. Livré nu, il produit des portefeuilles
// qu'aucun CGP ne présenterait — parce que trois choses lui manquent, et qu'aucune
// n'est un réglage de l'optimiseur :
//
//   1. Il ignore ce qu'est un support. Un ETF short CAC 40, un autocall Euro Stoxx
//      et un FCPI bloqué huit ans sont, pour lui, des séries de rendements comme
//      les autres. Ils n'ont rien à faire dans une allocation construite
//      automatiquement.
//   2. Il prend la performance passée pour une espérance. Trois ans de hausse sur
//      les small caps européennes deviennent une prévision, et la ligne part à
//      25 %. C'est l'erreur classique de l'optimisation moyenne-variance sur
//      rendements réalisés : elle sur-apprend la fenêtre d'historique.
//   3. Il ne distingue pas un cœur d'un satellite. Rien ne l'empêche de bâtir
//      100 % du portefeuille avec des paris — small caps, un pays, un secteur —
//      sans une seule brique large.
//
// Ce module apporte les trois règles manquantes, en fonctions PURES et testables :
// éligibilité du support, rétrécissement des rendements attendus vers un prior de
// classe, et lecture cœur/satellite. L'optimiseur reste l'optimiseur.

import type { AssetClass, FundInput, ReturnWindow } from "./optimizer";

// ─── 1. Éligibilité à une allocation construite automatiquement ──────────────

/**
 * Familles de supports qu'on n'introduit JAMAIS de sa propre initiative dans un
 * portefeuille client. Ce n'est pas un jugement de qualité : c'est que le moteur
 * n'a pas les éléments pour les arbitrer (échéance, barrière, blocage), et que
 * leur série de rendements ment sur leur risque réel.
 *
 * Le conseiller garde la main : un support imposé (« Supports imposés ») traverse
 * ce filtre. Ce qu'on interdit, c'est de le CHOISIR à sa place.
 */
export type IneligibilityReason = "levier" | "structure" | "bloque" | "devise" | "devise_obligataire";

export const INELIGIBILITY_LABEL: Record<IneligibilityReason, string> = {
  levier: "à effet de levier ou inverse",
  structure: "produit structuré à échéance",
  bloque: "capital bloqué (non coté, avantage fiscal)",
  devise: "monétaire en devise étrangère non couverte",
  devise_obligataire: "obligataire en devise étrangère non couverte (profil prudent)",
};

/**
 * SRI moyen à partir duquel un profil n'est plus « prudent » au sens de la
 * règle obligataire ci-dessous. Plafond de 3 ou moins : Prudent, ou un profil
 * durci par la perte maximale, la réaction à la baisse ou l'horizon.
 */
export const SRI_MAX_PRUDENT = 3;

/**
 * Levier explicite : aucun émetteur ne le cache, c'est l'argument commercial.
 * « (2x) », « (-2x) », « leveraged », « apalancado », « bear », « inverse » ne
 * veulent rien dire d'autre dans un nom de fonds.
 *
 * Le multiplicateur s'écrit CHIFFRE PUIS X, jamais l'inverse : « X2 » est un
 * code de part chez iShares, BGF et Janus Henderson (« iShares World Equity
 * Index Fund (LU) X2 EUR »). Accepter « x2 » écartait ces fonds indiciels
 * larges — exactement les briques cœur qu'on cherche à privilégier.
 */
const LEVERAGE_RE = /(\bleverage[d]?\b|\blevier\b|\bapalancado\b|\bbear\b|\binverse\b|\binverso\b|-?[2-5]x\b)/i;

/**
 * « Short » est ambigu et le piège est coûteux : sur cette base, 458 des 554
 * fonds dont le nom contient « short » sont des obligataires courte durée
 * (« short duration », « ultra short credit ») et une cinquantaine sont des
 * stratégies long/short — tous parfaitement légitimes. Seul le tracker inverse
 * doit tomber, et il se signale par le mot « daily » (réinitialisation
 * quotidienne, mention réglementaire) ou « swap » : « AMUNDI ETF SHORT CAC 40
 * DAILY », « Xtrackers Euro Stoxx 50 Short Daily Swap ».
 */
const SHORT_RE = /\bshort\b/i;
const SHORT_INVERSE_CONTEXT_RE = /\b(daily|swap)\b/i;
const SHORT_LEGITIMATE_RE =
  /(long\s*[/-]?\s*short|short[- ](duration|term|dated|maturit|corporate|bond|credit|plus|inc\b)|ultra[- ]?short)/i;

/**
 * Produits structurés et titres de créance à échéance (EMTN). Les intitulés du
 * marché français sont stéréotypés : le nom porte la mécanique (autocall, phoenix,
 * mémoire, reverse, décrément) et souvent le mois d'échéance.
 */
const STRUCTURED_RE =
  /(autocall|phoenix|phénix|ath[ée]na|reverse\b|m[ée]moire|d[ée]cr[ée]ment|decrement|titre de cr[ée]ance|\bemtn\b|\bdigit\b)/i;

/** Types de produit dont le capital est bloqué ou l'échéance imposée. */
const LOCKED_PRODUCT_TYPES = new Set([
  "structuré",
  "structure",
  "fcpi",
  "fip",
  "fcpr",
  "fpci",
  "fps",
]);

/**
 * Véhicules de private equity dont le blocage du capital est LA raison d'être :
 * quand le client demande explicitement la classe alternatif, l'illiquidité
 * n'est plus un piège à écarter, c'est la prime qu'il vient chercher. FCPI/FIP
 * (produits fiscaux) et FPS restent bloqués quoi qu'il arrive.
 */
const PE_PRODUCT_TYPES = new Set(["fcpr", "fpci"]);

/**
 * Pourquoi ce support ne peut pas être choisi automatiquement, ou `null` s'il est
 * éligible. L'ordre des tests va du plus grave au moins grave : un ETF short
 * structuré est signalé comme « levier », c'est le motif qui parle au conseiller.
 *
 * `targetedClasses` : classes explicitement demandées par le client. Un FCPR/FPCI
 * n'est « bloqué » que si l'alternatif n'est PAS demandé — sinon il redevient
 * éligible (exception PE, cf. ILLIQUID_CLASSES).
 */
export function ineligibilityReason(
  f: Pick<FundInput, "name" | "productType" | "assetClass" | "euroHedged">,
  targetedClasses: ReadonlySet<AssetClass> = new Set(),
): IneligibilityReason | null {
  const name = f.name ?? "";
  // Le monétaire est la poche de sécurité d'un client en euros. Libellé dans une
  // autre devise sans couverture, il porte tout le risque de change (un dollar
  // bouge de 8 à 10 % par an face à l'euro) : ce n'est plus de la trésorerie.
  // Devise inconnue (null) : aucun signal, on ne présume pas.
  if (f.assetClass === "monetaire" && f.euroHedged === false) return "devise";
  if (LEVERAGE_RE.test(name)) return "levier";
  if (SHORT_RE.test(name) && SHORT_INVERSE_CONTEXT_RE.test(name) && !SHORT_LEGITIMATE_RE.test(name)) {
    return "levier";
  }
  const pt = (f.productType ?? "").trim().toLowerCase();
  if (pt === "structuré" || pt === "structure") return "structure";
  if (STRUCTURED_RE.test(name)) return "structure";
  if (LOCKED_PRODUCT_TYPES.has(pt)) {
    if (PE_PRODUCT_TYPES.has(pt) && targetedClasses.has(f.assetClass)) return null;
    return "bloque";
  }
  return null;
}

/**
 * Sépare l'univers en candidats retenus et écartés. Les ISIN de `keep` (supports
 * imposés par le conseiller) traversent le filtre : il a le droit de loger ce
 * qu'il veut, on ne le lui choisit simplement pas.
 */
export function filterAllocatable(
  funds: FundInput[],
  keep: Iterable<string> = [],
  targetedClasses: ReadonlySet<AssetClass> = new Set(),
  opts: { maxWeightedSri?: number | null } = {},
): { funds: FundInput[]; dropped: Partial<Record<IneligibilityReason, number>> } {
  const kept = new Set([...keep].map((s) => s.toUpperCase()));
  const dropped: Partial<Record<IneligibilityReason, number>> = {};
  let out = funds.filter((f) => {
    if (kept.has(f.isin.toUpperCase())) return true;
    const reason = ineligibilityReason(f, targetedClasses);
    if (!reason) return true;
    dropped[reason] = (dropped[reason] ?? 0) + 1;
    return false;
  });

  // Profil prudent : la poche obligataire sert à amortir. Une obligation en
  // dollars non couverte ajoute le risque de change (8 à 10 % par an face à
  // l'euro), soit deux à trois fois la volatilité d'un fonds obligataire euro :
  // ce n'est plus une poche d'amortissement. On ne l'écarte que s'il reste des
  // obligations en euros ou couvertes pour la remplacer ; sinon on garde
  // l'univers tel quel plutôt que de vider la classe.
  const prudent = opts.maxWeightedSri != null && opts.maxWeightedSri <= SRI_MAX_PRUDENT;
  if (prudent) {
    const enDevise = (f: FundInput) =>
      f.assetClass === "obligations" && f.euroHedged === false && !kept.has(f.isin.toUpperCase());
    const remplacants = out.filter((f) => f.assetClass === "obligations" && !enDevise(f)).length;
    const n = out.filter(enDevise).length;
    if (n > 0 && remplacants > 0) {
      out = out.filter((f) => !enDevise(f));
      dropped.devise_obligataire = n;
    }
  }
  return { funds: out, dropped };
}

// ─── 2. Rendement attendu : rétrécissement vers le prior de classe ───────────

/**
 * Hypothèses de rendement long terme par classe d'actifs, en fraction annuelle,
 * NETTES des frais courants du fonds (comme les performances observées, qui sont
 * publiées nettes). Ce sont des hypothèses de PLANIFICATION, pas des prévisions :
 * elles servent d'ancre, pas de promesse.
 *
 * Ordre de grandeur usuel d'un plan de financement patrimonial en euro. On les
 * garde délibérément sobres : une hypothèse trop généreuse se paie en rendez-vous
 * de suivi, pas au moment de la proposition.
 */
export const CLASS_RETURN_PRIOR: Record<AssetClass, number> = {
  actions: 0.065,
  obligations: 0.028,
  monetaire: 0.02,
  diversifie: 0.04,
  immobilier: 0.04,
  alternatif: 0.035,
  crypto: 0.06,
  fonds_euros: 0.025,
};

/**
 * Poids du prior selon la profondeur d'historique ayant produit la performance
 * observée. Trois ans de hausse ne disent presque rien des huit prochaines
 * années : on ne les efface pas, on les ramène vers la classe.
 *
 * Sans historique du tout, le prior fait seul (poids 1) — on ne fabrique pas
 * d'espérance à partir de rien.
 */
export const PRIOR_WEIGHT: Record<ReturnWindow, number> = {
  "5y": 0.4,
  "3y": 0.55,
  "1y": 0.8,
};

/**
 * Frais courants MÉDIANS par classe, en fraction annuelle — mesurés sur les
 * share-classes primaires investissables de la base (12 700 fonds renseignés).
 *
 * Ils ne servent qu'à CENTRER l'ajustement de frais ci-dessous : un fonds aux
 * frais médians de sa classe garde exactement le prior de sa classe. Le niveau
 * général des hypothèses — celui qui alimente la projection montrée au client —
 * ne bouge donc pas, seule leur DISPERSION à l'intérieur d'une classe apparaît.
 */
export const CLASS_MEDIAN_TER: Record<AssetClass, number> = {
  actions: 0.012,
  obligations: 0.0063,
  monetaire: 0.0018,
  diversifie: 0.0132,
  immobilier: 0.0225,
  alternatif: 0.016,
  crypto: 0,
  fonds_euros: 0,
};

/**
 * Écart de frais maximal, en points de rendement, que l'ajustement peut retirer
 * au prior de classe ou lui ajouter.
 *
 * Sans cette borne, une SCPI à 13 % de frais courants — prélevés sur les loyers,
 * ce qui la sort déjà de tout plafond de frais — ressortirait à −7 %/an
 * d'espérance et disparaîtrait de toute allocation immobilière. La borne joue
 * dans les deux sens : un ETF à 2 points sous la médiane de sa classe ne gagne
 * pas non plus une espérance invraisemblable.
 */
export const FEE_PRIOR_SPREAD_CAP = 0.02;

/**
 * Prior de rendement PROPRE AU FONDS : l'hypothèse de sa classe, corrigée de
 * l'écart entre ses frais courants et les frais médians de cette classe.
 *
 * C'est ce qui rend le prior DIFFÉRENCIANT à l'intérieur d'une classe, et sans
 * quoi le rétrécissement ci-dessous ne corrigeait pas ce qu'il visait. Un prior
 * uniforme fait de `plannedReturn` une transformation affine IDENTIQUE pour tous
 * les fonds d'une même classe : elle comprime les écarts de performance passée
 * sans jamais changer leur ORDRE. Le classement de la poche actions restait donc
 * intégralement piloté par les trois dernières années — précisément le biais en
 * faveur des « meilleurs fonds d'hier » que le rétrécissement devait corriger.
 *
 * Les frais sont le seul écart entre deux fonds qui soit connu D'AVANCE au lieu
 * d'être observé : un point de frais en plus est un point de rendement en moins,
 * quelle que soit la fenêtre et quel qu'ait été le passé.
 *
 * Le fonds euros est exempté : le taux servi qu'on lui connaît est déjà net des
 * frais de gestion, les déduire les compterait deux fois.
 */
export function fundReturnPrior(
  assetClass: AssetClass,
  ter: number | null | undefined,
): number {
  const prior = CLASS_RETURN_PRIOR[assetClass] ?? 0.04;
  if (ter == null || assetClass === "fonds_euros") return prior;
  const median = CLASS_MEDIAN_TER[assetClass] ?? 0;
  const spread = Math.max(-FEE_PRIOR_SPREAD_CAP, Math.min(FEE_PRIOR_SPREAD_CAP, ter - median));
  return prior - spread;
}

/**
 * Rendement attendu du moteur : moyenne pondérée entre le prior du fonds et la
 * performance observée. C'est ce chiffre, et non la performance passée, qui
 * pilote la sélection, la pondération et la projection montrée au client.
 *
 * Sans ce rétrécissement, le max-Sharpe empile ce qui vient de bien marcher :
 * l'optimisation devient un pari sur la continuation de la fenêtre d'historique.
 *
 * `ter` est EXPLICITE, sans valeur par défaut : un appelant qui l'omettrait
 * retomberait sur le prior de classe uniforme, c'est-à-dire sur le défaut que
 * `fundReturnPrior` corrige — et il y retomberait en silence, sans rien casser
 * ni rien signaler. Frais réellement inconnus → passer `null` sciemment.
 */
export function plannedReturn(
  observed: number | null,
  assetClass: AssetClass,
  window: ReturnWindow | null,
  ter: number | null,
): number {
  const prior = fundReturnPrior(assetClass, ter);
  if (observed == null || window == null) return prior;
  const w = PRIOR_WEIGHT[window];
  return w * prior + (1 - w) * observed;
}

// ─── 1 bis. Qualité du véhicule ─────────────────────────────────────────────

/**
 * Ancienneté minimale, en années, d'un fonds proposé automatiquement.
 *
 * Trois ans, parce que c'est la fenêtre sur laquelle tout le reste est mesuré :
 * en dessous, le rendement et la volatilité reposent sur un historique trop
 * court pour dire quoi que ce soit, et le fonds n'a traversé aucun régime de
 * marché. Un conseiller ne défend pas un support de dix-huit mois en rendez-vous
 * de souscription — il attend.
 */
export const MIN_TRACK_RECORD_YEARS = 3;

/**
 * Encours minimal, en euros. En dessous, trois risques concrets : la société de
 * gestion peut fermer ou fusionner le compartiment (le client subit un arbitrage
 * qu'il n'a pas demandé), les frais fixes pèsent lourd sur une petite masse, et
 * la liquidité se dégrade dès qu'un porteur important sort.
 *
 * 50 M€ est le seuil usuel des comités de sélection. Il laisse 12 100 fonds sur
 * les 17 500 optimisables de la base : contraignant sans être stérilisant.
 */
export const MIN_AUM_EUR = 50_000_000;

/**
 * Classes dont les véhicules typiques (FCPR/private equity côté alternatif,
 * SCPI/OPCI côté immobilier) n'ont structurellement NI trois ans de part cotée
 * NI volatilité publiée exploitable : valeur liquidative trimestrielle, lissée
 * par expertise, millésimes plus jeunes que la règle. Leur appliquer les
 * exigences d'un OPCVM coté vidait ces classes : une demande « 20 % private
 * equity » était servie par les fonds performance absolue, seuls survivants de
 * la classe alternatif.
 *
 * Pour ces classes : pas de rejet à la conversion (μ = hypothèse de classe,
 * σ = CLASS_VOL_PRIOR, cf. allocationInput) et pas de disqualification
 * « jeune » ici. L'encours minimal reste exigé : c'est un fait établi,
 * indépendant de la cotation.
 */
export const ILLIQUID_CLASSES: ReadonlySet<AssetClass> = new Set(["alternatif", "immobilier"]);

/**
 * Volatilité RETENUE quand aucune mesure n'existe, en fraction annuelle.
 * Distincte du plancher de plausibilité (qui corrige une mesure invraisemblable) :
 * ici c'est une hypothèse ÉCONOMIQUE — la VL lissée d'un FCPR ou d'une SCPI
 * cache un risque réel bien supérieur à sa variance publiée. Volontairement
 * haute : un fonds sans donnée ne doit jamais gagner l'optimisation par un
 * ratio de Sharpe fabriqué sur du vide.
 */
export const CLASS_VOL_PRIOR: Partial<Record<AssetClass, number>> = {
  alternatif: 0.18,
  immobilier: 0.1,
};

/**
 * Ce qui disqualifie un VÉHICULE, indépendamment de ses performances. La donnée
 * absente ne compte jamais contre le fonds (même convention que les filtres
 * d'univers) : on écarte sur un fait établi, pas sur un trou de base.
 */
export function vehicleWeakness(
  f: Pick<FundInput, "trackRecordYears" | "aum" | "assetClass">,
  seuils?: { minTrackRecordYears?: number | null; minAumEur?: number | null },
): "jeune" | "trop_petit" | null {
  // Seuils du CABINET quand il en a posé (« Mon cabinet » → Univers) : un comité
  // de sélection exige parfois cinq ans et 200 M€, un autre accepte deux ans.
  // Les planchers de place restent le défaut, jamais un minimum imposé : un
  // cabinet peut donc aussi descendre plus bas que Charlie, en le décidant.
  const minAns = seuils?.minTrackRecordYears ?? MIN_TRACK_RECORD_YEARS;
  const minEncours = seuils?.minAumEur ?? MIN_AUM_EUR;
  // Les fonds euros n'ont ni encours de compartiment ni historique de part
  // comparables : la garantie en capital tient lieu de solidité.
  if (f.assetClass === "fonds_euros") return null;
  if (
    !ILLIQUID_CLASSES.has(f.assetClass) &&
    f.trackRecordYears != null &&
    f.trackRecordYears < minAns
  ) {
    return "jeune";
  }
  if (f.aum != null && f.aum < minEncours) return "trop_petit";
  return null;
}

/**
 * Libellé d'une disqualification de véhicule, aux seuils RÉELLEMENT appliqués. La note du document dit
 * « 4 supports à moins de 3 ans d'historique » : elle a longtemps été écrite sur
 * une constante, et annonçait donc le plancher de place alors que le cabinet
 * pouvait en exiger cinq. Un chiffre de restitution se lit sur ce qui a filtré,
 * pas sur ce qui aurait pu.
 */
export function vehicleWeaknessLabel(
  k: "jeune" | "trop_petit",
  seuils?: { minTrackRecordYears?: number | null; minAumEur?: number | null },
): string {
  if (k === "jeune") {
    const ans = seuils?.minTrackRecordYears ?? MIN_TRACK_RECORD_YEARS;
    return `moins de ${String(ans).replace(".", ",")} ans d'historique`;
  }
  const eur = seuils?.minAumEur ?? MIN_AUM_EUR;
  return `encours inférieur à ${Math.round(eur / 1_000_000)} M€`;
}

/**
 * Perte maximale déclarée par le client → perte historique tolérée sur un
 * support, en fraction positive.
 *
 * Le recueil demande « quelle baisse supportez-vous ? » et la réponse ne servait
 * qu'à plafonner un SRI. Or le SRI est une échelle de volatilité, pas une perte :
 * un client qui dit « pas plus de 10 % » ne comprend pas qu'on lui réponde
 * « SRI 4 ». On confronte donc aussi la réponse à la PERTE RÉELLEMENT SUBIE par
 * chaque support sur trois ans.
 *
 * La tolérance s'applique avec une marge : un support pris isolément peut avoir
 * perdu plus que le portefeuille qui le contient (la diversification amortit).
 * Sans cette marge, une tolérance de 10 % ne laisserait que du monétaire.
 */
const DRAWDOWN_TOLERANCE_MARGIN = 1.5;

export function maxDrawdownAllowed(perteMaxPct: number | null): number | null {
  if (perteMaxPct == null || perteMaxPct <= 0) return null;
  return (perteMaxPct / 100) * DRAWDOWN_TOLERANCE_MARGIN;
}

/**
 * Vrai si la perte historique du support reste dans ce que le client a déclaré
 * supporter. Perte inconnue → conservé (on ne punit pas un trou de données).
 */
export function withinDrawdownTolerance(
  f: Pick<FundInput, "maxDrawdown">,
  allowed: number | null,
): boolean {
  if (allowed == null || f.maxDrawdown == null) return true;
  return Math.abs(f.maxDrawdown) <= allowed;
}

// ─── 2 bis. Plancher de plausibilité de la volatilité ───────────────────────

/**
 * Volatilité annuelle minimale crédible par classe d'actifs, en fraction.
 *
 * Le ratio de Sharpe divise par la volatilité : une volatilité sous-évaluée ne
 * dégrade pas doucement le classement, elle le renverse. Un fonds actions monde
 * mesuré à 3,3 %/an sort devant tout le reste et rafle 25 % du portefeuille —
 * pas parce qu'il est bon, parce que sa mesure est fausse.
 *
 * Deux causes se cumulent en base : des séries NAV lissées (VL peu réactive) et,
 * jusqu'à la correction du calcul des métriques, une annualisation hebdomadaire
 * appliquée à des séries quotidiennes (volatilité divisée par √5). Ces planchers
 * ne corrigent pas la donnée — ils empêchent une mesure invraisemblable de
 * fabriquer un ratio de Sharpe imbattable.
 *
 * Volontairement BAS : ils ne mordent que sur l'invraisemblable, pas sur un
 * fonds réellement peu volatil. Un fonds actions largement diversifié n'a jamais
 * tenu 7 %/an sur trois ans.
 */
export const CLASS_VOL_FLOOR: Record<AssetClass, number> = {
  actions: 0.07,
  obligations: 0.01,
  monetaire: 0.0005,
  diversifie: 0.02,
  immobilier: 0.02,
  alternatif: 0.015,
  crypto: 0.25,
  fonds_euros: 0, // déjà plafonnée à la source (VL annuelle, capital garanti)
};

/** Volatilité retenue par le moteur : la mesure, sans descendre sous le crédible. */
export function plausibleVolatility(volatility: number, assetClass: AssetClass): number {
  return Math.max(volatility, CLASS_VOL_FLOOR[assetClass] ?? 0);
}

// ─── 3. Cœur et satellite ────────────────────────────────────────────────────

/**
 * Un portefeuille présentable a un CŒUR : une brique large, diversifiée, dont le
 * conseiller peut expliquer l'exposition en une phrase (« les grandes valeurs
 * mondiales », « le crédit euro investment grade »). Autour, des SATELLITES :
 * des paris assumés, plus étroits, dont chacun doit rester une part accessoire.
 *
 * Sans cette distinction, le moteur peut sortir 25 % de small caps européennes,
 * 20 % d'un indice de trente valeurs industrielles américaines et 16 % d'Asie —
 * trois satellites, aucun cœur. Chaque ligne se défend seule, l'ensemble ne se
 * défend pas.
 */
export type FundBreadth = "coeur" | "satellite";

/** Régions larges : une brique cœur s'y adosse sans devenir un pari de zone. */
const BROAD_REGIONS = new Set(["world", "usa", "europe", "eurozone"]);

/** Petites et moyennes capitalisations : plus volatiles, moins représentatives. */
const SMALL_CAP_RE =
  /\b(small|smid|mid[- ]?cap|micro[- ]?cap|petites? et moyennes?|pme\b|nano[- ]?cap)\b/i;

/**
 * Indices étroits (peu de valeurs, pondération non représentative) et paris de
 * style. Le Dow Jones — trente valeurs pondérées par le prix — se présente comme
 * un indice de référence ; ce n'en est pas un pour construire un cœur actions.
 */
const NARROW_INDEX_RE = /\b(dow jones|djia|nikkei|dax|cac ?40|ibex|smi\b|titans)\b/i;

/**
 * Secteur ou thème lu DANS LE NOM. La colonne `sector` ne suffit pas : sur cette
 * base, « Xtrackers MSCI Europe Financials Screened UCITS ETF » est rangé en
 * « Multisecteur », et il partait à 22 % du portefeuille comme s'il s'agissait
 * d'une brique large. Le nom, lui, ne ment jamais sur ce point — c'est
 * l'argument de vente du produit.
 *
 * Volontairement limité aux secteurs et thèmes SANS ambiguïté. « SRI », « ESG »,
 * « sustainable », « screened » n'y figurent pas : ce sont des filtres appliqués
 * à un univers large, pas des paris sectoriels — un MSCI USA SRI reste un fonds
 * actions américaines diversifié.
 */
const THEMATIC_RE = new RegExp(
  [
    "financials?|banks?|banques?|assurance|insurance",
    "technolog(y|ie)|\\btech\\b|semiconduct|software|robotic|cyber|digital|\\bai\\b|intelligence artificielle",
    "health ?care|sant[ée]|biotech|pharma|medical|oncolog",
    "energ(y|ie)|\\boil\\b|p[ée]trole|\\bgas\\b|utilities|nucl[ée]aire",
    "industrials?|industrie|materials?|mat[ée]riaux|mining|mines",
    "consumer|consommation|luxur(y|e)|\\bluxe\\b|retail",
    "real ?estate|immobilier|infrastructure",
    "climat(e|)|carbon|environnement|\\bwater\\b|\\beau\\b|biodivers|transition",
    // « agri » exige sa suite : sans elle, il attrape « AGRICA Épargne Dynamique ».
    "smart ?cities|smart ?grid|agri(business|cultur|cole)|\\bfood\\b|aerospace|d[ée]fen[cs]e|\\bspace\\b",
    "momentum|quality factor|minimum volatility|min ?vol|equal ?weight|dividend aristocrat",
  ].join("|"),
  "i",
);

/**
 * Cœur ou satellite. Le doute profite au satellite : plafonner à tort une ligne
 * coûte quelques points de rendement espéré, la laisser filer à 25 % coûte le
 * rendez-vous.
 */
export function fundBreadth(
  f: Pick<FundInput, "name" | "assetClass" | "sector" | "region" | "managementStyle" | "category">,
): FundBreadth {
  // Classes qui sont des satellites par nature : on ne bâtit pas un cœur dessus.
  if (f.assetClass === "crypto" || f.assetClass === "alternatif") return "satellite";
  // Monétaire et fonds euros sont des poches de réserve : ni cœur ni pari, mais
  // ils ne doivent pas être plafonnés comme un satellite.
  if (f.assetClass === "monetaire" || f.assetClass === "fonds_euros") return "coeur";

  const name = f.name ?? "";
  if (SMALL_CAP_RE.test(name)) return "satellite";
  if (NARROW_INDEX_RE.test(name)) return "satellite";
  if (THEMATIC_RE.test(name)) return "satellite";
  // Gestion factorielle : un pari de style, pas une exposition de marché.
  if ((f.managementStyle ?? "").toLowerCase() === "smart_beta") return "satellite";

  // Fonds sectoriel : « Multisecteur » et l'absence de secteur valent exposition
  // large ; tout secteur nommé est un pari thématique.
  const sector = (f.sector ?? "").trim().toLowerCase();
  if (sector && sector !== "multisecteur") return "satellite";

  // Les actions se jugent aussi sur la largeur de la zone : un pays seul (France,
  // Chine, Brésil) est un pari de zone, quelle que soit la qualité du fonds. Une
  // zone NON RENSEIGNÉE ne compte pas contre le fonds : plafonner sur un trou de
  // base punirait la donnée manquante, pas le support (même convention que les
  // filtres d'univers).
  if (f.assetClass === "actions") {
    const region = (f.region ?? "").trim().toLowerCase();
    if (region && !BROAD_REGIONS.has(region)) return "satellite";
  }
  return "coeur";
}

/**
 * Part cible d'une classe à partir de laquelle elle mérite un cœur. En dessous,
 * la classe pèse trop peu pour qu'imposer une brique large ait un sens (une poche
 * de 5 % n'a pas besoin d'un cœur ET d'un satellite).
 */
export const CORE_CLASS_MIN_TARGET = 12;

/**
 * Poids maximum d'une ligne satellite, en fraction. Un pari qui dépasse un
 * sixième du portefeuille n'est plus un satellite, c'est l'allocation.
 */
export const SATELLITE_WEIGHT_CAP = 0.15;

/**
 * Poids maximum d'un pari SECTORIEL ou THÉMATIQUE (banques, technologie, santé,
 * transition…). Plus dur que le plafond satellite général, parce que le risque
 * n'est pas de même nature : un satellite de zone ou de taille reste une
 * exposition au marché découpée plus finement, là où un satellite sectoriel est
 * une conviction sur un secteur, dont rien ne dit que l'écart à son propre
 * marché se refermera.
 *
 * 8 % : dans une allocation présentée comme équilibrée, au-delà, la ligne cesse
 * d'être un accessoire et devient à elle seule le sujet du rendez-vous. C'est
 * exactement le reproche qu'un conseiller a fait à une poche actions portant
 * 10 % d'un fonds de banques européennes — sous le plafond satellite, donc
 * jamais signalée, alors que le fonds était la meilleure performance de sa
 * catégorie sur trois ans et rien d'autre.
 */
export const THEMATIC_WEIGHT_CAP = 0.08;

/**
 * Classes où un secteur nommé constitue un SOUS-pari. Ailleurs, le thème EST la
 * classe : plafonner une SCPI à 8 % parce que son nom contient « immobilier »
 * empêcherait une poche immobilière d'atteindre sa cible, et crypto comme
 * alternatif sont déjà des satellites par nature.
 */
const THEMATIC_BET_CLASSES = new Set<AssetClass>(["actions", "obligations", "diversifie"]);

/**
 * true si la ligne est un pari sectoriel ou thématique, par opposition à un
 * satellite de zone, de taille ou d'indice étroit.
 *
 * Lu sur le nom ET sur la colonne `sector`, dans cet ordre d'importance : sur
 * cette base, 5 883 des 6 976 fonds actions primaires portent un secteur
 * « Multisecteur » ou vide — y compris le fonds de banques européennes cité
 * ci-dessus. C'est donc le nom qui tranche presque toujours.
 */
export function isThematicBet(
  f: Pick<FundInput, "name" | "assetClass" | "sector">,
): boolean {
  if (!THEMATIC_BET_CLASSES.has(f.assetClass)) return false;
  if (THEMATIC_RE.test(f.name ?? "")) return true;
  const sector = (f.sector ?? "").trim().toLowerCase();
  return sector !== "" && sector !== "multisecteur";
}

/**
 * Plafond de poids ligne par ligne : le plafond général du conseiller pour les
 * cœurs, le plus contraignant pour les satellites, plus dur encore pour les
 * paris sectoriels. Jamais au-dessus de ce que le conseiller a posé.
 */
export function weightCaps(funds: FundInput[], maxPerFund: number): number[] {
  return funds.map((f) => {
    if (isThematicBet(f)) return Math.min(maxPerFund, THEMATIC_WEIGHT_CAP);
    return fundBreadth(f) === "satellite" ? Math.min(maxPerFund, SATELLITE_WEIGHT_CAP) : maxPerFund;
  });
}

/**
 * Malus de score d'un pari sectoriel ou thématique : le seul terme du score de
 * sélection qui ne regarde pas le passé. La nature sectorielle d'un fonds est
 * une propriété de son mandat, lisible avant toute performance.
 *
 * Il existe parce que la passe « cœur d'abord » de l'optimiseur ne protège que
 * la PREMIÈRE ligne d'une classe pesant au moins 12 % : tout le reste du
 * remplissage se fait au Sharpe historique, qui favorise mécaniquement le pari
 * le plus étroit de la fenêtre écoulée — celui dont la dispersion a joué dans le
 * bon sens sur ces trois années-là, sans que rien ne dise qu'elle continuera.
 *
 * Il ne vise QUE le pari sectoriel. Un satellite de zone ou de taille n'est pas
 * concerné : le pénaliser reviendrait à préférer deux fonds monde à un fonds
 * monde plus un fonds Asie, c'est-à-dire à combattre la diversification au nom
 * de la diversification.
 *
 * Modeste, de l'ordre du départage comme la notation Morningstar : un fonds
 * sectoriel nettement supérieur reste sélectionnable. Il ne l'est simplement
 * plus par défaut.
 */
export const THEMATIC_SCORE_PENALTY = 0.08;

export function thematicPenalty(
  f: Pick<FundInput, "name" | "assetClass" | "sector">,
): number {
  return isThematicBet(f) ? THEMATIC_SCORE_PENALTY : 0;
}

// ─── 4. Concentration : ne pas empiler deux fois le même pari ────────────────

/**
 * Pénalité de redondance appliquée au score d'un candidat qui reproduit une
 * exposition déjà présente : même zone géographique ou même secteur qu'une ligne
 * du panier, dans la même classe d'actifs.
 *
 * La pénalité de corrélation ne suffit pas : elle retombe sur un prior de CLASSE
 * quand l'historique commun manque, et ce prior ne fait aucune différence entre
 * « actions Royaume-Uni » et « actions États-Unis ». D'où cette lecture directe
 * des expositions, qui, elle, ne dépend d'aucune série.
 */
export const REDUNDANCY_PENALTY = 0.35;

export function redundancyPenalty(
  candidate: Pick<FundInput, "assetClass" | "region" | "sector">,
  basket: Pick<FundInput, "assetClass" | "region" | "sector">[],
): number {
  const region = (candidate.region ?? "").trim().toLowerCase();
  const sector = (candidate.sector ?? "").trim().toLowerCase();
  let hits = 0;
  for (const held of basket) {
    if (held.assetClass !== candidate.assetClass) continue;
    const hRegion = (held.region ?? "").trim().toLowerCase();
    const hSector = (held.sector ?? "").trim().toLowerCase();
    if (region && hRegion === region) hits += 1;
    else if (sector && sector !== "multisecteur" && hSector === sector) hits += 1;
  }
  return REDUNDANCY_PENALTY * hits;
}

/**
 * Pénalité de concentration sur la SOCIÉTÉ DE GESTION. Quatre lignes sur sept
 * chez le même gérant, cela se voit à la première diapositive : le client a payé
 * pour une allocation, pas pour une gamme maison. C'est aussi une concentration
 * de risque opérationnel et de gouvernance qu'aucune matrice de corrélation ne
 * capte.
 *
 * Plus douce que la redondance d'exposition : deux bons fonds du même gérant
 * restent deux bons fonds, ce n'est pas rédhibitoire, c'est un départage.
 */
export const HOUSE_PENALTY = 0.2;

export function housePenalty(
  candidate: Pick<FundInput, "gestionnaire">,
  basket: Pick<FundInput, "gestionnaire">[],
): number {
  const house = (candidate.gestionnaire ?? "").trim().toLowerCase();
  if (!house) return 0;
  const hits = basket.filter((h) => (h.gestionnaire ?? "").trim().toLowerCase() === house).length;
  return HOUSE_PENALTY * hits;
}

/**
 * Bonus de notation Morningstar, ajouté au score de sélection.
 *
 * C'est le premier critère qu'un conseiller regarde et le premier qu'un client
 * connaît : l'ignorer alors qu'on l'affiche dans le tableau serait incohérent.
 * Mais la notation regarde le passé, comme la performance : le bonus reste
 * MODESTE (0,06 par étoile au-dessus de 3, soit 0,12 au maximum), de l'ordre du
 * départage entre deux fonds proches. Non noté → neutre, jamais pénalisé (SCPI,
 * fonds récents, classes hors périmètre Morningstar).
 */
export const RATING_BONUS_PER_STAR = 0.06;

export function ratingBonus(rating: number | null | undefined): number {
  if (rating == null || rating <= 3) return 0;
  return RATING_BONUS_PER_STAR * (rating - 3);
}
