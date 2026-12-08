// Profil client → contraintes du moteur d'allocation. Traduit un profil (niveau
// de risque, classes d'actifs souhaitées, tolérance) en répartition cible par
// classe + plafond de SRI. Fonction pure et testable — le cœur du « je saisis le
// client, ça génère l'allocation ».

import { horizonSriCap, RISK_PROFILE_DEFAUT, type RiskProfile, type RichClientProfile } from "./clientProfile";
import type { AssetClass, OptimizerConstraints, FundInput } from "./optimizer";

// Répartition cible par défaut selon le niveau de risque (profil MIF).
const RISK_TARGETS: Record<RiskProfile, Partial<Record<AssetClass, number>>> = {
  prudent: { obligations: 55, monetaire: 20, diversifie: 15, actions: 10 },
  modere: { obligations: 45, actions: 25, diversifie: 20, monetaire: 10 },
  equilibre: { actions: 45, obligations: 30, diversifie: 20, monetaire: 5 },
  dynamique: { actions: 65, diversifie: 20, obligations: 15 },
  offensif: { actions: 80, diversifie: 15, obligations: 5 },
};

// SRI moyen pondéré plafond, par niveau de risque.
//
// L'offensif est plafonné à 6, pas 7 : un portefeuille offensif atteint 4,55 en
// pratique, jamais 7. Le plafond sert de garde de sécurité, mais il s'affiche au
// client comme une PROMESSE — « SRI 5-7 » sur une pastille, pour un portefeuille
// qui sort à 4,5, serait trompeur. 6 laisse largement de quoi respirer si le
// client demande explicitement des classes agressives, sans annoncer un niveau
// que le moteur ne produit pas. (Ce plafond porte sur la MOYENNE pondérée ; il
// n'écarte aucun fonds SRI 7 de l'univers, c'est `sriMax` qui fait ça.)
const RISK_MAX_SRI: Record<RiskProfile, number> = {
  prudent: 3,
  modere: 4,
  equilibre: 4,
  dynamique: 5,
  offensif: 6,
};

// SRI moyen pondéré PLANCHER, par niveau de risque — le bas de la bande
// affichée au client (ClientProfileForm : prudent 1-3 … offensif 4-7). Sans
// plancher, l'optimiseur Sharpe atterrit vers SRI 4 quel que soit le profil
// (les fonds actions classiques sont SRI 4) : un « offensif » sortait à 4,3.
// Le plancher reste TOUJOURS clampé au plafond effectif (perte_max / horizon
// peuvent rabaisser le plafond sous le plancher d'appétence : la CAPACITÉ
// prime sur l'appétence, la bande se referme par le haut).
//
// 🛑 CHAQUE PLANCHER DOIT ÊTRE ATTEIGNABLE AVEC LES CIBLES DE SA PROPRE LIGNE.
// Les deux tables doivent rester cohérentes : mesuré sur les SRI typiques de la
// base (actions large 5, flexible 3, obligations 2, monétaire 1), le maximum
// atteignable vaut 2,25 / 2,85 / 3,50 / 4,15 / 4,55. Un plancher offensif à 5
// ferait sortir chaque dossier offensif sous sa bande, avec un avertissement
// permanent : il est donc à 4,5 (règle produit).
//
// Monter plus haut n'est pas un réglage mais un CHOIX DE GESTION : les seuls
// supports en SRI 6-7 de la base sont sectoriels (finance, techno, santé,
// matériaux). Les faire entrer contredirait la règle « cœur d'abord », qui
// existe pour éviter un portefeuille où chaque ligne se défend seule et
// l'ensemble non. Ne pas relever ces chiffres sans rouvrir cette question.
const RISK_MIN_SRI: Record<RiskProfile, number> = {
  prudent: 1,
  modere: 2,
  equilibre: 3,
  dynamique: 4,
  offensif: 4.5,
};

/**
 * Bande de SRI ANNONCÉE au client, sur la pastille du profil — DÉRIVÉE des
 * contraintes du moteur, jamais réécrite à la main.
 *
 * 🛑 C'est le nerf de l'affaire. Les bandes vivaient en dur dans le formulaire
 * et promettaient « Équilibré 3-5 », « Dynamique 4-6 », « Offensif 5-7 » quand
 * le moteur produisait 3,50 / 4,15 / 4,55. Deux tables écrites séparément, donc
 * libres de dériver — et elles ont dérivé jusqu'à ce qu'un dossier offensif
 * sorte à 4,2 sous une bande qui annonçait 5. Le client lit désormais la
 * contrainte que le moteur applique VRAIMENT.
 *
 * Le plancher est arrondi à l'entier INFÉRIEUR (4,5 → « 4 ») : une pastille de
 * 92 px ne tient pas une décimale, et arrondir vers le bas annonce moins que ce
 * qui est tenu — jamais l'inverse.
 */
export function sriBandLabel(risk: RiskProfile): string {
  return `SRI ${Math.floor(RISK_MIN_SRI[risk])}–${RISK_MAX_SRI[risk]}`;
}

/**
 * Bornes NUMÉRIQUES de la même bande, pour qui doit comparer un SRI mesuré à la
 * cible d'un profil (R6 de l'analyse de l'existant).
 *
 * 🛑 Passe par ici, ne recopie pas les bornes. C'est exactement le défaut que
 * `sriBandLabel` a corrigé : les bandes vivaient en dur dans le formulaire et
 * promettaient « Équilibré 3-5 » quand le moteur produisait 3,50. Deux tables
 * écrites séparément finissent par se contredire, et c'est le client qui lit
 * la contradiction.
 */
export function sriBandFor(risk: RiskProfile): { min: number; max: number } {
  return { min: RISK_MIN_SRI[risk], max: RISK_MAX_SRI[risk] };
}

// Classes du profil (valeurs du formulaire) → classes canoniques du moteur.
const PROFILE_CLASS_TO_BUCKET: Record<string, AssetClass> = {
  actions: "actions",
  obligations: "obligations",
  scpi: "immobilier",
  immobilier: "immobilier",
  monetaire: "monetaire",
  multi_actifs: "diversifie",
  private_equity: "alternatif",
};

/** Renormalise une table de cibles pour que la somme fasse 100. */
export function renormalize(
  targets: Partial<Record<AssetClass, number>>,
): Partial<Record<AssetClass, number>> {
  const entries = Object.entries(targets).filter(([, v]) => (v ?? 0) > 0);
  const sum = entries.reduce((s, [, v]) => s + (v as number), 0);
  if (sum <= 0) return {};
  const out: Partial<Record<AssetClass, number>> = {};
  for (const [k, v] of entries) out[k as AssetClass] = Math.round(((v as number) / sum) * 1000) / 10;
  return out;
}

/**
 * Cibles par classe pour un profil : part de la répartition type du niveau de
 * risque, restreinte aux classes souhaitées si le client en a coché (renormalisé).
 */
export function targetsForProfile(
  risk: RiskProfile,
  chosenClasses: string[] = [],
): Partial<Record<AssetClass, number>> {
  const base = { ...RISK_TARGETS[risk] };

  const buckets = chosenClasses
    .map((c) => PROFILE_CLASS_TO_BUCKET[c])
    .filter((b): b is AssetClass => !!b);

  if (buckets.length === 0) return renormalize(base);

  // Restreint aux classes choisies : on garde leur poids de base, et on donne un
  // poids plancher aux classes choisies absentes de la répartition type.
  const wanted = new Set(buckets);
  const restricted: Partial<Record<AssetClass, number>> = {};
  for (const b of wanted) restricted[b] = base[b] ?? 10;
  return renormalize(restricted);
}

// ─── Ajustement des cibles par l'HORIZON (capacité vs appétence) ──────────────
// Le niveau de risque (RISK_TARGETS) traduit l'APPÉTENCE ; l'horizon traduit la
// CAPACITÉ. Un horizon court doit défendre le capital quelle que soit
// l'appétence ; un horizon long autorise plus de croissance. On applique un
// décalage BORNÉ entre poches croissance et défensives, en points de la
// répartition — jamais une refonte, juste un cran.
const GROWTH_CLASSES: AssetClass[] = ["actions", "alternatif", "crypto"];
const DEFENSIVE_CLASSES: AssetClass[] = ["obligations", "monetaire", "fonds_euros"];

/** Points de répartition à déplacer selon l'horizon : > 0 = vers défensif
 *  (horizon court), < 0 = vers croissance (horizon long), 0 = neutre. */
export function horizonShiftPoints(horizonYears: number): number {
  if (horizonYears <= 3) return 15;
  if (horizonYears <= 5) return 8;
  if (horizonYears <= 8) return 0;
  if (horizonYears <= 12) return -6;
  return -12;
}

// Déplace `points` de poids des classes `from` vers les classes `to`
// (proportionnellement aux poids présents), avec repli sur `fallbackTo` si
// aucune classe cible n'est présente. Ne crée jamais de poids négatif.
function shiftBetween(
  targets: Partial<Record<AssetClass, number>>,
  from: AssetClass[],
  to: AssetClass[],
  points: number,
  fallbackTo: AssetClass,
): Partial<Record<AssetClass, number>> {
  const t: Partial<Record<AssetClass, number>> = { ...targets };
  const fromTotal = from.reduce((s, k) => s + (t[k] ?? 0), 0);
  const move = Math.min(points, fromTotal);
  if (move <= 0) return t;
  for (const k of from) if (t[k]) t[k] = (t[k] as number) - move * ((t[k] as number) / fromTotal);
  const toTotal = to.reduce((s, k) => s + (t[k] ?? 0), 0);
  if (toTotal > 0) {
    for (const k of to) t[k] = (t[k] ?? 0) + move * ((t[k] ?? 0) / toTotal);
  } else {
    t[fallbackTo] = (t[fallbackTo] ?? 0) + move;
  }
  return t;
}

/**
 * Incline une répartition cible selon l'horizon de placement. `null` ou horizon
 * neutre (6–8 ans) → cibles inchangées. Renormalise à 100. Pure et testable.
 */
export function tiltTargetsForHorizon(
  targets: Partial<Record<AssetClass, number>>,
  horizonYears: number | null | undefined,
): Partial<Record<AssetClass, number>> {
  if (horizonYears == null) return targets;
  const shift = horizonShiftPoints(horizonYears);
  if (shift === 0) return targets;
  const tilted =
    shift > 0
      ? shiftBetween(targets, GROWTH_CLASSES, DEFENSIVE_CLASSES, shift, "obligations")
      : shiftBetween(targets, DEFENSIVE_CLASSES, GROWTH_CLASSES, -shift, "actions");
  return renormalize(tilted);
}

// Plafond de SRI moyen induit par la tolérance à la perte maximale déclarée.
const PERTE_MAX_SRI: Record<string, number> = {
  "5": 3,
  "10": 4,
  "20": 5,
  "30": 6,
  // "illimitee" → aucun plafond additionnel
};

/**
 * Plafond de SRI induit par la RÉACTION DÉCLARÉE à une forte baisse. Le
 * questionnaire d'adéquation pose la question depuis toujours ; le moteur ne la
 * lisait pas. Or c'est le meilleur prédicteur de comportement dont on dispose :
 * un client qui déclare vendre en cas de baisse liquidera au pire moment, quel
 * que soit le profil qu'il a coché par ailleurs.
 *
 * « Je renforce » ne RELÈVE aucun plafond : on ne prend jamais plus de risque
 * qu'un client n'en a coché, sur la foi d'une intention déclarée à froid.
 */
const REACTION_SRI: Record<string, number> = {
  vendre: 3,
  conserver: 5,
  // "renforcer" → aucun plafond additionnel
};

/**
 * Plafond de SRI induit par l'EXPÉRIENCE des marchés. Un client novice ne se
 * voit pas proposer d'emblée les supports les plus risqués de l'univers : c'est
 * une exigence d'adéquation (connaissance et expérience, MIF II), pas une
 * préférence. Un client informé ou expérimenté n'est pas plafonné ici.
 */
const EXPERIENCE_SRI: Record<string, number> = {
  novice: 4,
};

/**
 * Traduit un profil client complet en contraintes d'optimisation partielles
 * (cibles de classe + plafond SRI). Profil de risque absent → « equilibre » par
 * défaut (choix prudent et neutre). La tolérance à la perte, si renseignée,
 * DURCIT le plafond de SRI (on prend le plus contraignant des deux). Les autres
 * réglages (min/max lignes, plafond par fonds) restent aux valeurs par défaut du
 * moteur, surchargeables par l'UI.
 */
export function profileToConstraints(
  profile: Pick<RichClientProfile, "risk_profile" | "asset_classes"> &
    Partial<
      Pick<
        RichClientProfile,
        "max_ter" | "perte_max" | "horizon_years" | "reaction_baisse" | "experience"
      >
    >,
): Partial<OptimizerConstraints> {
  const risk: RiskProfile = profile.risk_profile ?? RISK_PROFILE_DEFAUT;
  let maxSri = RISK_MAX_SRI[risk];
  const perteCap = profile.perte_max ? PERTE_MAX_SRI[profile.perte_max] : undefined;
  if (perteCap != null) maxSri = Math.min(maxSri, perteCap);
  // Comportement déclaré et expérience : deux volets du recueil d'adéquation que
  // le formulaire posait sans que rien ne les lise. On garde toujours le plus
  // contraignant — aucun de ces signaux ne peut RELEVER le plafond.
  const reactionCap = profile.reaction_baisse ? REACTION_SRI[profile.reaction_baisse] : undefined;
  if (reactionCap != null) maxSri = Math.min(maxSri, reactionCap);
  const expCap = profile.experience ? EXPERIENCE_SRI[profile.experience] : undefined;
  if (expCap != null) maxSri = Math.min(maxSri, expCap);
  // Capacité : un horizon court plafonne le SRI moyen (même barème que le
  // screener, source unique horizonSriCap) — on garde le plus contraignant.
  const horizon = profile.horizon_years ?? null;
  const horizonCap = horizon != null ? horizonSriCap(horizon) : null;
  if (horizonCap != null) maxSri = Math.min(maxSri, horizonCap);

  // Cibles par classe : répartition type du risque, restreinte aux classes
  // choisies le cas échéant. L'horizon incline la répartition (croissance vs
  // défensif) UNIQUEMENT quand le client n'a pas imposé ses propres classes —
  // un choix explicite prime sur le nudge d'horizon.
  const chosen = profile.asset_classes ?? [];
  let classTargets = targetsForProfile(risk, chosen);
  if (chosen.length === 0) classTargets = tiltTargetsForHorizon(classTargets, horizon);

  // Plancher d'appétence, jamais au-dessus du plafond de capacité.
  const minSri = Math.min(RISK_MIN_SRI[risk], maxSri);

  return { classTargets, maxWeightedSri: maxSri, minWeightedSri: minSri };
}

// Zones géographiques du profil (vocabulaire UI) → valeurs region_normalized de
// la base. Une zone du profil couvre plusieurs régions fines de la taxonomie.
export const GEO_TO_REGIONS: Record<string, string[]> = {
  monde: ["world"],
  europe: ["europe", "eurozone", "france", "germany", "switzerland", "uk"],
  zone_euro: ["eurozone", "france", "germany"],
  amerique_nord: ["usa"],
  emergents: ["emerging", "china", "india", "brazil"],
  asie: ["asia", "japan", "china", "india"],
  france: ["france"],
};

/** Régions de la base autorisées par les zones du profil (null = pas de contrainte). */
export function regionsForGeographies(geographies: string[]): Set<string> | null {
  const out = new Set<string>();
  for (const g of geographies) for (const r of GEO_TO_REGIONS[g] ?? []) out.add(r);
  return out.size > 0 ? out : null;
}

// ─── Exclusions sectorielles ESG du profil (tabac, armes, fossiles…) ──────────
// Deux modes, trois sources de preuve. Contrainte de MANDAT, pas une préférence :
// jamais assouplie par le service.
//
// Mode PAR DÉFAUT (toujours actif) — on n'écarte que le PROUVÉ-INCOMPATIBLE :
//   • donnée EET documentée négative (le fonds déclare ne PAS exclure le
//     secteur, passesSectorExclusions) ;
//   • mandat du fonds dédié au thème exclu (mots-clés/secteur,
//     ethicalExclusionViolation).
//   Sans donnée, le fonds est conservé (best-effort, on ne pénalise pas un trou
//   de données).
//
// Mode STRICT (tenté d'abord par le service quand l'univers le permet) — chaque
// exclusion doit être PROUVÉE par l'une des sources (satisfiesDeclaredExclusions) :
//   • donnée EET documentée positive (le fonds déclare exclure) ;
//   • tag de politique déclarée excl-* (annexe SFDR) ;
//   • label officiel dont le référentiel GARANTIT l'exclusion (isr → tabac/armes,
//     greenfin → fossiles).
//   Les classes structurellement non exposées (monétaire, fonds euros,
//   immobilier, crypto) sont exemptées de preuve.

/** Exclusions sectorielles proposées par le profil client (recueil DDA). */
const SECTOR_EXCLUSIONS = ["tabac", "armes", "fossiles", "jeux", "alcool"] as const;
export type SectorExclusion = (typeof SECTOR_EXCLUSIONS)[number];

// Clés de la donnée esg_exclusions (EET, FinDatEx) couvrant chaque exclusion du
// profil. « armes » : l'exclusion des armes controversées (standard PAB/CTB)
// suffit ; une exclusion armement TOTALE (weapons) la couvre a fortiori.
// « fossiles » exige la clé fossil — l'exclusion du seul charbon thermique
// n'exclut pas les fossiles.
const EXCLUSION_DATA_KEYS: Record<SectorExclusion, string[]> = {
  tabac: ["tobacco"],
  armes: ["controversial_weapons", "weapons"],
  fossiles: ["fossil"],
  jeux: ["gambling"],
  alcool: ["alcohol"],
};

/**
 * Proxy « labels » : labels officiels dont le RÉFÉRENTIEL garantit l'exclusion,
 * accepté comme PREUVE en mode strict quand la donnée esg_exclusions manque.
 * — Label ISR (référentiel V3, en vigueur mars 2025) : exclusion des armes
 *   controversées et des producteurs de tabac. Son exclusion fossile est
 *   PARTIELLE (charbon thermique + hydrocarbures non conventionnels) → non
 *   retenue comme garantie « fossiles ».
 * — Greenfin : exclusion des énergies fossiles.
 * — Aucun label français ne garantit jeux/alcool → tableau vide.
 */
const EXCLUSION_GUARANTEE_LABELS: Record<SectorExclusion, string[]> = {
  tabac: ["isr"],
  armes: ["isr"],
  fossiles: ["greenfin"],
  jeux: [],
  alcool: [],
};

/**
 * Couche « documenté-négatif » du mode par défaut : un fonds n'est écarté que si
 * la donnée EET (esgExclusions) documente qu'il n'exclut PAS un secteur demandé
 * (toutes les clés couvrantes à false). Documenté positif → conforme ; absence
 * de donnée → conservé (best-effort : on ne pénalise pas un trou de données, le
 * mode strict — satisfiesDeclaredExclusions — exige la preuve, lui).
 */
function passesSectorExclusions(
  f: Pick<FundInput, "esgExclusions" | "labels">,
  exclusions: SectorExclusion[],
): boolean {
  for (const ex of exclusions) {
    const data = f.esgExclusions;
    const documented = EXCLUSION_DATA_KEYS[ex]
      .map((k) => data?.[k])
      .filter((v): v is boolean => v !== undefined);
    if (documented.length > 0 && !documented.some((v) => v)) {
      return false; // documenté : le fonds n'exclut pas ce secteur
    }
  }
  return true;
}

/** Restreint une liste libre aux exclusions sectorielles connues. */
export function toSectorExclusions(raw: string[] | null | undefined): SectorExclusion[] {
  return (raw ?? []).filter((e): e is SectorExclusion =>
    (SECTOR_EXCLUSIONS as readonly string[]).includes(e),
  );
}

// Limite assumée du filtre de mandat : sans inventaires ligne à ligne, on
// écarte les fonds DONT LE MANDAT MÊME porte sur le thème exclu (secteur
// normalisé, nom, catégorie) — un fonds généraliste peut détenir une position
// marginale ; la revue IA et le look-through servent de contrôles complémentaires.

/** Vocabulaire d'exclusion du profil client (cf. EXCLUSION_OPTIONS du formulaire). */
const ETHICAL_EXCLUSIONS = ["tabac", "armes", "fossiles", "jeux", "alcool"] as const;
export type EthicalExclusion = (typeof ETHICAL_EXCLUSIONS)[number];

// Mots-clés par thème, appliqués au nom + catégorie du fonds (français/anglais).
// Volontairement CIBLÉS pour ne pas écarter à tort : « gaming » (jeux vidéo)
// n'est pas « gambling » ; « energy transition »/« renewables » n'est pas du
// pétrole — mais le SECTEUR normalisé « Énergie » (qui couvre l'énergie classique)
// tombe avec « fossiles », comme dans le screener.
const ETHICAL_KEYWORDS: Record<EthicalExclusion, RegExp> = {
  tabac: /tabac|tobacco/i,
  armes: /d[ée]fen[cs]e|armement|\bmilitary\b|weapon|aerospace/i,
  fossiles: /p[ée]trole|petroleum|\boil\b|\bgas\b|fossil|charbon|\bcoal\b/i,
  jeux: /casino|gambling|betting|jeux\s+d['’]argent/i,
  alcool: /alcool|alcohol|spirits|brewer|\bwines?\b|\bvins?\b/i,
};

// Secteur normalisé de la base → thème exclu (fonds sectoriels dédiés).
const ETHICAL_SECTOR: Partial<Record<EthicalExclusion, string>> = {
  fossiles: "Énergie",
};

/** Exclusion du profil → tag de politique déclarée (labels du fonds). */
const EXCLUSION_TO_POLICY_TAG: Record<EthicalExclusion, string> = {
  tabac: "excl-tabac",
  armes: "excl-armes",
  fossiles: "excl-fossiles",
  jeux: "excl-jeux",
  alcool: "excl-alcool",
};

// Classes d'actifs structurellement NON exposées aux thèmes éthiques (pas
// d'entreprises en portefeuille) : le mode « politique déclarée » ne leur
// demande pas d'annexe — un fonds monétaire n'a pas à déclarer qu'il exclut
// le tabac pour être conforme.
const POLICY_EXEMPT_CLASSES = new Set(["monetaire", "fonds_euros", "immobilier", "crypto"]);

/**
 * Mode STRICT : true si le fonds PROUVE chaque exclusion demandée — donnée EET
 * documentée positive (esgExclusions), tag de politique déclarée excl-* (annexe
 * SFDR), ou label officiel garant (isr → tabac/armes, greenfin → fossiles) — ou
 * n'a structurellement pas besoin de preuve (classe non exposée). Fonction pure.
 */
export function satisfiesDeclaredExclusions(
  fund: Pick<FundInput, "assetClass" | "exclusionPolicies" | "esgExclusions" | "labels">,
  exclusions: string[] | null | undefined,
): boolean {
  if (!exclusions?.length) return true;
  if (POLICY_EXEMPT_CLASSES.has(fund.assetClass)) return true;
  const declared = new Set(fund.exclusionPolicies ?? []);
  const labels = fund.labels ?? [];
  return exclusions.every((e) => {
    const excl = e as EthicalExclusion;
    const tag = EXCLUSION_TO_POLICY_TAG[excl];
    if (!tag) return true; // valeur inconnue : pas d'exigence
    // Preuve 1 : donnée EET documentée (elle prime — un documenté-négatif ne
    // peut pas être « rattrapé » par un tag ou un label).
    const documented = (EXCLUSION_DATA_KEYS[excl] ?? [])
      .map((k) => fund.esgExclusions?.[k])
      .filter((v): v is boolean => v !== undefined);
    if (documented.length > 0) return documented.some((v) => v);
    // Preuve 2 : politique déclarée (tag excl-* d'annexe SFDR).
    if (declared.has(tag)) return true;
    // Preuve 3 : label officiel dont le référentiel garantit l'exclusion.
    return (EXCLUSION_GUARANTEE_LABELS[excl] ?? []).some((l) => labels.includes(l));
  });
}

/**
 * Thème d'exclusion violé par le MANDAT du fonds (secteur, nom ou catégorie),
 * ou null si le fonds est compatible. Fonction pure (testable).
 */
export function ethicalExclusionViolation(
  fund: Pick<FundInput, "name" | "category" | "sector">,
  exclusions: string[] | null | undefined,
): EthicalExclusion | null {
  if (!exclusions?.length) return null;
  const text = `${fund.name ?? ""} ${fund.category ?? ""}`;
  for (const raw of exclusions) {
    const excl = raw as EthicalExclusion;
    const re = ETHICAL_KEYWORDS[excl];
    if (!re) continue; // valeur inconnue : ignorée (pas de sur-exclusion)
    if (ETHICAL_SECTOR[excl] && fund.sector === ETHICAL_SECTOR[excl]) return excl;
    if (re.test(text)) return excl;
  }
  return null;
}

/** Labels officiels de durabilité acceptés par la préférence « labellisé ».
 *  Comparés SANS TENIR COMPTE DE LA CASSE : la base porte les deux graphies
 *  selon la source d'enrichissement (« isr » et « ISR »), et une comparaison
 *  exacte écartait à tort les fonds venus de la seconde. */
export const OFFICIAL_LABEL_KEYS = ["isr", "greenfin", "finansol"];

/**
 * Véhicules dont les « frais courants » ne se comparent pas au TER d'un fonds :
 * ceux d'une SCPI se prélèvent sur les LOYERS encaissés (8 à 13 % des loyers,
 * soit 2,25 à 13,2 % rapportés à l'encours selon les sociétés de gestion), quand
 * le TER d'un OPCVM se prélève sur l'encours. Surtout, le rendement publié d'une
 * SCPI (TDVM) est déjà NET de ces frais : le conseiller qui pose « frais < 2 % »
 * parle des frais de gestion d'un fonds, et les juger au même mètre condamnait
 * TOUTE la pierre-papier dès qu'un plafond était posé — y compris des SCPI dont
 * le rendement net soutient la comparaison.
 *
 * Règle produit. L'exemption est délibérément PLUS ÉTROITE que
 * `isPropertyVehicle` (lib/format), qui range scpi/opci/sci ensemble pour
 * intituler la ligne de frais : un OPCI et une SCI publient des frais courants
 * au format PRIIPS, prélevés sur l'actif et déjà comparables à un TER. Seule la
 * SCPI prélève sur les loyers. Élargir ce set se décide, il ne se déduit pas.
 */
const TER_EXEMPT_PRODUCT_TYPES = new Set(["scpi"]);

/** Ce support échappe-t-il au plafond de frais ? cf. TER_EXEMPT_PRODUCT_TYPES. */
export function isTerExempt(f: Pick<FundInput, "productType">): boolean {
  return TER_EXEMPT_PRODUCT_TYPES.has((f.productType ?? "").trim().toLowerCase());
}

export interface UniverseFilterOptions {
  /** Frais courants maximum, en pourcentage (0.5 = 0,5 %). Ne s'applique PAS
   *  aux véhicules dont les frais ne sont pas un TER (SCPI — cf. isTerExempt). */
  maxTer?: number | null;
  /** Préférence ESG (art8 → SFDR 8/9 ; art9 → SFDR 9 ; labelise → label
   *  officiel ISR/Greenfin/Finansol ; sinon tout). */
  esg?: string | null;
  /** Styles de gestion admis (« actif », « passif »). Vide/absent = tous. Un
   *  fonds sans style renseigné n'est PAS écarté (trou de données). */
  managementStyles?: string[] | null;
  /** Exclusions éthiques du client (tabac, armes, fossiles, jeux, alcool) —
   *  contrainte de mandat, jamais assouplie. */
  exclusions?: string[] | null;
  /** Mode STRICT des exclusions éthiques : en plus d'écarter les mandats
   *  contraires et les documentés-négatifs, exige que les fonds exposés
   *  (actions, obligations, diversifié, alternatif) PROUVENT chaque exclusion
   *  demandée (donnée EET positive, tag excl-*, ou label garant — cf.
   *  satisfiesDeclaredExclusions). À n'activer que si l'univers restant le
   *  permet — le service essaie strict d'abord, puis retombe sur le mode
   *  par défaut. */
  declaredPolicyStrict?: boolean;
  /** Zones géographiques du profil (vocabulaire UI, cf. GEO_TO_REGIONS). */
  geographies?: string[] | null;
  /** Plafond SRI par fonds (adéquation MIF : jamais plus risqué que la tolérance). */
  sriMax?: number | null;
  /** ISIN écartés à la main par le conseiller (« jeter un fonds »). */
  exclude?: string[] | null;
}

/**
 * Restreint l'univers selon les préférences « dures » (frais max, ESG, zones
 * géographiques, plafond SRI, exclusions manuelles, exclusions sectorielles).
 * Un fonds dont la donnée est absente n'est PAS écarté (on ne pénalise pas un
 * trou de données) — sauf pour les exclusions manuelles, toujours appliquées.
 * Les exclusions sectorielles écartent le prouvé-incompatible (mandat contraire,
 * donnée EET documentée négative) ; en mode strict (declaredPolicyStrict), la
 * PREUVE de chaque exclusion est en plus exigée (cf. bandeau en tête de section).
 * Renvoie l'univers filtré + le nombre de fonds retirés.
 *
 * Les zones géographiques ne contraignent QUE la classe actions : quand un
 * client demande une exposition « monde + Asie », il parle de ses actions — pas
 * d'écarter sa SCPI française, ses obligations euro ou son fonds monétaire, dont
 * la « région » relève d'une autre logique (immobilier physique, devise…).
 */
export function filterUniverse(
  funds: FundInput[],
  opts: UniverseFilterOptions,
): { funds: FundInput[]; dropped: number } {
  const { maxTer, esg, sriMax } = opts;
  const regions = regionsForGeographies(opts.geographies ?? []);
  const excluded = new Set((opts.exclude ?? []).map((s) => s.toUpperCase()));
  const sectorExclusions = toSectorExclusions(opts.exclusions);
  const styles = new Set((opts.managementStyles ?? []).map((s) => s.toLowerCase()));
  const kept = funds.filter((f) => {
    if (excluded.has(f.isin.toUpperCase())) return false;
    if (ethicalExclusionViolation(f, opts.exclusions) !== null) return false;
    if (opts.declaredPolicyStrict && !satisfiesDeclaredExclusions(f, opts.exclusions)) return false;
    if (maxTer != null && f.ter != null && !isTerExempt(f) && f.ter * 100 > maxTer + 1e-9) return false;
    if (esg === "art8" && !(f.sfdr === 8 || f.sfdr === 9)) return false;
    if (esg === "art9" && f.sfdr !== 9) return false;
    if (
      esg === "labelise" &&
      !(f.labels ?? []).some((l) => OFFICIAL_LABEL_KEYS.includes(l.toLowerCase()))
    ) {
      return false;
    }
    // Style de gestion : contrainte du conseiller (« que des ETF »). Un fonds
    // dont le style n'est pas renseigné passe — écarter sur une donnée absente
    // reviendrait à punir un trou de base, pas un fonds inadapté.
    if (styles.size > 0 && f.managementStyle != null && !styles.has(f.managementStyle.toLowerCase())) {
      return false;
    }
    if (regions && f.assetClass === "actions" && f.region != null && !regions.has(f.region)) return false;
    if (sriMax != null && f.sri != null && f.sri > sriMax) return false;
    if (sectorExclusions.length > 0 && !passesSectorExclusions(f, sectorExclusions)) return false;
    return true;
  });
  return { funds: kept, dropped: funds.length - kept.length };
}


/**
 * Pourquoi un portefeuille sort sans actions alors que le profil en prévoit :
 * l'horizon court a déplacé la part actions vers les classes défensives
 * (tiltTargetsForHorizon). Le moteur applique la règle sans rien dire ; le
 * conseiller voyait un profil Prudent à 0 % d'actions et ne savait pas pourquoi.
 * Rend la phrase à afficher, ou null quand l'horizon n'y est pour rien.
 */
export function noteHorizonSansActions(args: {
  risk: RiskProfile | null | undefined;
  chosenClasses?: string[];
  horizonYears: number | null | undefined;
  poidsActions: number;
}): string | null {
  const { horizonYears, poidsActions } = args;
  if (horizonYears == null || poidsActions > 0) return null;
  if ((args.chosenClasses ?? []).length > 0) return null;
  const risk = args.risk ?? RISK_PROFILE_DEFAUT;
  const prevu = RISK_TARGETS[risk].actions ?? 0;
  const apres = tiltTargetsForHorizon(RISK_TARGETS[risk], horizonYears).actions ?? 0;
  if (prevu <= 0 || apres > 0.5) return null;
  const ans = horizonYears <= 1 ? "1 an" : `${horizonYears} ans`;
  return (
    `Aucune action : sur un horizon de ${ans}, la part actions prévue par le profil (${prevu} %) ` +
    "est reportée sur les obligations et le monétaire, faute de temps pour se remettre d'une baisse. " +
    "Allongez l'horizon ou fixez une part d'actions dans le cahier des charges pour en garder."
  );
}
