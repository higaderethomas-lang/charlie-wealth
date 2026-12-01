// Demande écrite du CGP → profil client ET réglages du portefeuille, SANS modèle.
//
// L'atelier Portefeuille était le seul onglet à ne rien savoir faire seul : la
// landing lui passait la phrase, il la confiait au modèle, et une clé absente ou
// un quota atteint rendaient les deux blocs vides — « Analyse indisponible »
// devant un CGP qui venait précisément d'écrire son dossier. La recherche et les
// simulateurs, eux, tranchent d'abord au lexique et n'appellent le modèle que
// s'ils hésitent. Ce module met le portefeuille à la même doctrine : ce qui est
// EXPLICITEMENT écrit se lit sans réseau, en une milliseconde, gratuitement.
//
// Il ne REMPLACE pas le modèle, il lui sert de plancher : `runBrief` applique
// d'abord cette lecture, puis laisse la réponse du modèle écraser champ par
// champ ce qu'il a réellement lu (il comprend des tournures qu'aucune expression
// régulière n'attrapera). Le modèle enrichit ; son absence ne vide plus l'écran.
//
// Règle de conduite, héritée de `intentValues` : NE RIEN EXTRAIRE VAUT MIEUX
// QU'EXTRAIRE FAUX. Chaque motif exige sa formulation complète — une unité, un
// nom de classe, un marqueur d'exclusion. On ne devine jamais qu'un nombre nu
// est un capital, ni qu'un secteur cité est un secteur exclu.
//
// La sortie passe par `sanitizeClientProfile` / `sanitizePortfolioSpec`, les
// validateurs qui gardent déjà la sortie du modèle : une seule frontière de
// validation pour les deux chemins, donc un seul jeu de bornes à maintenir.

import { sanitizeClientProfile } from "./profileParse";
import { sanitizePortfolioSpec } from "./portfolioSpec";
import type { PortfolioBrief } from "./portfolioBrief";

// ─── Préparation ──────────────────────────────────────────────────────────────

/**
 * Minuscules, sans accent, ponctuation ramenée à des espaces — mais « € », « %
 * » et la virgule décimale sont conservés : ce sont eux qui distinguent un
 * capital d'un nombre de lignes, et « 0,8 % » de « 8 % ».
 */
function prepare(text: string): string {
  return ` ${text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    // Espaces fines et insécables des montants français (« 300 000 € ») : sans
    // ça le séparateur de milliers coupe le nombre en deux.
    .replace(/[   ]/g, " ")
    .replace(/[^a-z0-9€%,.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()} `;
}

/** « 1 234,5 » → 1234.5 (milliers en espace, décimale en virgule). */
function toNumber(raw: string): number {
  return Number(raw.replace(/ /g, "").replace(",", "."));
}

/**
 * Nombres écrits en toutes lettres, jusqu'à douze.
 *
 * Une taille de portefeuille s'écrit aussi souvent en lettres qu'en chiffres —
 * « avec quatre fonds bien diversifiés » est la formulation la plus naturelle, et
 * elle ne portait aucun nombre pour le lexique.
 */
const NOMBRES_LETTRES: Record<string, number> = {
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6,
  sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12,
};

/** Alternance « 12 | douze » pour les motifs qui comptent des lignes. */
const NOMBRE = `(?:\\d{1,2}|${Object.keys(NOMBRES_LETTRES).join("|")})`;

/** « quatre » → 4, « 4 » → 4, le reste → NaN. */
function nombreDe(raw: string): number {
  return NOMBRES_LETTRES[raw] ?? toNumber(raw);
}

/** Mot entier dans la phrase préparée. */
function mot(t: string, ...mots: string[]): boolean {
  return new RegExp(`\\b(?:${mots.join("|")})\\b`).test(t);
}

// ─── Vocabulaire des classes d'actifs ─────────────────────────────────────────
// Les clés sont celles de `SPEC_CLASSES` ; les synonymes, ceux qu'un CGP écrit.
// « fonds euros » avant « fonds » : un motif plus court avalerait le plus long.

const CLASSES: { key: string; mots: string[] }[] = [
  { key: "fonds_euros", mots: ["fonds euros", "fonds euro", "fonds en euros", "fonds en euro"] },
  { key: "actions", mots: ["actions", "action"] },
  // « taux » désigne bien la classe obligataire dans le métier, mais il désigne
  // aussi un taux d'intérêt, de rendement ou de frais : « taux à 3 % » serait lu
  // « 3 % d'obligations ». Le mot est trop chargé pour être un synonyme ici.
  { key: "obligations", mots: ["obligations", "obligation", "obligataire", "obligataires"] },
  { key: "monetaire", mots: ["monetaire", "monetaires", "liquidites", "cash", "tresorerie"] },
  { key: "diversifie", mots: ["diversifie", "diversifies", "multi actifs", "flexible", "flexibles"] },
  { key: "immobilier", mots: ["immobilier", "immobiliere", "scpi", "opci", "pierre papier"] },
  {
    key: "alternatif",
    mots: ["alternatif", "alternatifs", "private equity", "non cote", "capital investissement", "performance absolue"],
  },
];

/** Alternative d'expression régulière reconnaissant n'importe quelle classe. */
const CLASSE_ALT = CLASSES.flatMap((c) => c.mots)
  .sort((a, b) => b.length - a.length)
  .join("|");

/** Libellé rencontré → clé de classe. */
function classeDe(libelle: string): string | undefined {
  const l = libelle.trim();
  return CLASSES.find((c) => c.mots.includes(l))?.key;
}

// ─── Zones géographiques ──────────────────────────────────────────────────────
// Clés de `SPEC_GEO_ZONES`. « zone euro » est cherchée avant « europe », qui la
// contiendrait ; les deux restent des zones distinctes du référentiel.
//
// Les ADJECTIFS de nationalité sont volontairement absents : ils décrivent bien
// plus souvent le client que le portefeuille. « Un client français » n'est pas
// une demande d'exposition à la France, et « un couple européen » n'est pas un
// biais Europe. Seuls les noms de lieux, qu'on écrit pour désigner un marché,
// sont retenus.

const ZONES: { key: string; mots: string[] }[] = [
  { key: "zone_euro", mots: ["zone euro"] },
  { key: "amerique_nord", mots: ["amerique du nord", "amerique nord", "etats unis", "usa"] },
  { key: "emergents", mots: ["emergents", "emergentes", "emergent"] },
  { key: "asie", mots: ["asie", "chine", "japon", "inde"] },
  { key: "france", mots: ["france", "hexagone"] },
  { key: "europe", mots: ["europe"] },
  { key: "monde", mots: ["monde", "mondial", "mondiale", "international", "internationale"] },
];

// ─── Exclusions sectorielles ──────────────────────────────────────────────────
// Un secteur CITÉ n'est pas un secteur EXCLU : « investir dans le pétrole » et
// « sans pétrole » nomment le même secteur pour l'inverse exact. On exige donc
// un marqueur de négation dans ce qui précède immédiatement le mot.

const EXCLUSIONS: { key: string; mots: string[] }[] = [
  { key: "tabac", mots: ["tabac", "cigarette", "cigarettes"] },
  { key: "armes", mots: ["armes", "armement", "armements", "arme"] },
  { key: "fossiles", mots: ["fossiles", "fossile", "charbon", "petrole", "petrolier", "petrolieres", "energies fossiles"] },
  { key: "jeux", mots: ["jeux", "jeu d argent", "casino", "casinos", "paris sportifs"] },
  { key: "alcool", mots: ["alcool", "alcools", "spiritueux"] },
];

/** Marqueur d'exclusion cherché dans les ~28 caractères qui précèdent. */
const MARQUEUR_EXCLUSION = /\b(?:sans|exclure|exclus|exclues|exclusion|exclusions|hors|pas de|pas d|aucun|aucune|ni|eviter|proscrire|interdire)\b[^.;]{0,28}$/;

// ─── Lecture ──────────────────────────────────────────────────────────────────

/**
 * Grandeurs d'une demande de construction. Rend les DEUX moitiés attendues par
 * l'atelier : ce qui décrit le client, ce qui décrit le portefeuille.
 *
 * Répartition des champs jumeaux (durabilité, exclusions, zones, frais, style) :
 * ils vont dans les RÉGLAGES et non dans le profil. La règle de préséance du
 * projet veut qu'un réglage renseigné prime sur le profil ; les écrire des deux
 * côtés donnerait deux fois la même contrainte, et l'écrire côté profil seul la
 * rendrait silencieusement écrasable. Une demande de construction décrit le
 * portefeuille voulu : c'est là que la contrainte doit vivre.
 */
export function lexicalBrief(text: string): PortfolioBrief {
  const t = prepare(text);
  const profile: Record<string, unknown> = {};
  const spec: Record<string, unknown> = {};

  // ── Nombre de lignes ───────────────────────────────────────────────────────
  // Lu AVANT les pourcentages : « pas plus de 6 lignes » et « pas plus de 20 %
  // par ligne » partagent leur amorce, et seule l'unité les sépare.
  const LIGNES = "(?:lignes?|supports?|fonds|positions?)";
  const entre = t.match(new RegExp(`\\bentre (${NOMBRE}) et (${NOMBRE}) ${LIGNES}\\b`));
  if (entre) {
    spec.minAssets = nombreDe(entre[1]);
    spec.maxAssets = nombreDe(entre[2]);
  } else {
    // Le qualificatif suit tout aussi souvent le nom qu'il ne le précède :
    // « 5 supports maximum » s'écrit autant que « maximum 5 supports », et seule
    // la première forme est venue de la landing dans les essais.
    const maxL =
      t.match(new RegExp(`\\b(?:pas plus de|au plus|maximum|max|maxi|jusqu a) (${NOMBRE}) ${LIGNES}\\b`)) ??
      t.match(new RegExp(`\\b(${NOMBRE}) ${LIGNES} (?:au plus|maximum|max|maxi)\\b`));
    if (maxL) spec.maxAssets = nombreDe(maxL[1]);
    const minL =
      t.match(new RegExp(`\\b(?:au moins|minimum|mini|au minimum) (${NOMBRE}) ${LIGNES}\\b`)) ??
      t.match(new RegExp(`\\b(${NOMBRE}) ${LIGNES} (?:au moins|minimum|mini)\\b`));
    if (minL) spec.minAssets = nombreDe(minL[1]);
    // « un portefeuille de 6 lignes », sans qualificatif : c'est un plafond.
    // Le prendre aussi comme plancher figerait la taille alors que le moteur
    // doit rester libre de faire plus court s'il fait mieux.
    //
    // « avec » / « en » / « composé de » disent la même chose que « de » : c'est
    // même la tournure qui vient en premier quand on décrit ce qu'on veut
    // construire (« un portefeuille avec 4 fonds bien diversifiés »). Sans elles,
    // la taille demandée était perdue — pire, « avec 4 fonds » repartait en NOM
    // D'ASSUREUR (cf. `nomsCites`) et bornait l'univers à un partenaire inexistant.
    if (!maxL && !minL) {
      const nu = t.match(
        new RegExp(`\\b(?:de|d|a|sur|avec|en|comprenant|compose de|composee de) (${NOMBRE}) ${LIGNES}\\b`),
      );
      if (nu) spec.maxAssets = nombreDe(nu[1]);
    }
  }

  // ── Poids maximum par ligne ────────────────────────────────────────────────
  const perFund = t.match(
    new RegExp(`(\\d{1,3})\\s*%[^.;]{0,18}?\\bpar ${LIGNES}\\b|\\bpar ${LIGNES}[^.;]{0,18}?(\\d{1,3})\\s*%`),
  );
  if (perFund) {
    const v = toNumber(perFund[1] ?? perFund[2]);
    if (Number.isFinite(v)) spec.maxPerFund = v;
  }

  // ── SRI ────────────────────────────────────────────────────────────────────
  // Le mot est exigé : un « 4 » nu, ou « 4 sur 7 » sans contexte, n'est pas un
  // indicateur de risque tant que la phrase ne le nomme pas.
  const sri = t.match(/\b(?:sri|srri)\b[^.;]{0,14}?(\d)\b|\b(\d)\s*(?:sur 7)?[^.;]{0,10}?\b(?:sri|srri)\b/);
  if (sri) {
    const v = toNumber(sri[1] ?? sri[2]);
    if (Number.isFinite(v)) spec.sriMax = v;
  }

  // ── Frais maximum ──────────────────────────────────────────────────────────
  // « frais » ou « TER » exigé : un pourcentage seul est bien plus souvent une
  // répartition ou un rendement qu'un plafond de frais.
  const ter = t.match(
    /\b(?:frais|ter)\b[^.;]{0,26}?(\d{1,2}(?:,\d+)?)\s*%|(\d{1,2}(?:,\d+)?)\s*%[^.;]{0,14}?\bde frais\b/,
  );
  if (ter) {
    const v = toNumber(ter[1] ?? ter[2]);
    if (Number.isFinite(v)) spec.terMax = v;
  }

  // ── Bandes par classe ──────────────────────────────────────────────────────
  // Lues avant les cibles : « au moins 20 % d'obligations » est une BORNE, pas
  // une répartition voulue, et la prendre pour cible fixerait le portefeuille à
  // son plancher.
  const bands: Record<string, { min?: number; max?: number }> = {};
  const consomme = new Set<number>();
  const BORNE = new RegExp(
    `\\b(au moins|minimum|mini|au minimum|pas moins de|au maximum|maximum|maxi|pas plus de|au plus|plafonner a|plafond de) (\\d{1,3})\\s*%\\s*(?:d[e']?\\s*|en\\s+|sur\\s+)?(${CLASSE_ALT})\\b`,
    "g",
  );
  for (const m of t.matchAll(BORNE)) {
    const cle = classeDe(m[3]);
    const v = toNumber(m[2]);
    if (!cle || !Number.isFinite(v)) continue;
    const bas = /moins|minimum|mini/.test(m[1]);
    bands[cle] = { ...bands[cle], [bas ? "min" : "max"]: v };
    consomme.add(m.index ?? -1);
  }
  if (Object.keys(bands).length) spec.classBands = bands;

  // ── Répartition cible ──────────────────────────────────────────────────────
  // Les deux ordres d'écriture : « 60 % actions » et « actions 60 % ».
  const targets: Record<string, number> = {};
  const AVANT = new RegExp(`(\\d{1,3})\\s*%\\s*(?:d[e']?\\s*|en\\s+|sur\\s+)?(${CLASSE_ALT})\\b`, "g");
  for (const m of t.matchAll(AVANT)) {
    // Une borne déjà lue ne doit pas repartir en cible : « au moins 20 %
    // d'obligations » contient « 20 % obligations ».
    const debut = (m.index ?? 0) - 1;
    if ([...consomme].some((i) => debut >= i && debut <= i + 30)) continue;
    const cle = classeDe(m[2]);
    const v = toNumber(m[1]);
    if (cle && Number.isFinite(v) && v > 0 && v <= 100) targets[cle] ??= v;
  }
  const APRES = new RegExp(`\\b(${CLASSE_ALT})\\s*(?:a|:)?\\s*(\\d{1,3})\\s*%`, "g");
  for (const m of t.matchAll(APRES)) {
    const cle = classeDe(m[1]);
    const v = toNumber(m[2]);
    if (cle && Number.isFinite(v) && v > 0 && v <= 100) targets[cle] ??= v;
  }
  if (Object.keys(targets).length) spec.classTargets = targets;

  // ── Zones à couvrir ────────────────────────────────────────────────────────
  const zones = ZONES.filter((z) => mot(t, ...z.mots)).map((z) => z.key);
  if (zones.length) spec.geoTargets = zones;

  // ── Exclusions ─────────────────────────────────────────────────────────────
  const exclusions: string[] = [];
  for (const e of EXCLUSIONS) {
    for (const m of t.matchAll(new RegExp(`\\b(?:${e.mots.join("|")})\\b`, "g"))) {
      if (MARQUEUR_EXCLUSION.test(t.slice(0, m.index ?? 0))) {
        exclusions.push(e.key);
        break;
      }
    }
  }
  if (exclusions.length) spec.exclusions = exclusions;

  // ── Durabilité ─────────────────────────────────────────────────────────────
  // Signaux EXPLICITES uniquement. « durable », « responsable », « vert »
  // ne posent rien : « un investisseur responsable » ou « un patrimoine
  // durable » dans un brief suffirait sinon à filtrer tout l'univers sur le
  // SFDR sans que rien ne l'affiche (contrainte fantôme).
  if (mot(t, "article 9", "impact")) spec.esg = "art9";
  else if (mot(t, "labellise", "labellises", "labellisee", "label", "greenfin", "finansol")) spec.esg = "labelise";
  else if (mot(t, "isr", "esg", "article 8", "sfdr")) spec.esg = "art8";

  // ── Style de gestion ───────────────────────────────────────────────────────
  const passif = mot(t, "etf", "etfs", "indiciel", "indicielle", "passif", "passive", "tracker", "trackers");
  const actif = mot(t, "gestion active", "actives", "conviction", "convictions", "stock picking");
  const styles = [passif ? "passif" : null, actif ? "actif" : null].filter(Boolean);
  if (styles.length) spec.managementStyles = styles;

  // ── Divers réglages ────────────────────────────────────────────────────────
  if (mot(t, "couvert en euro", "couverte en euro", "couvertes en euro", "hedge", "hedgee", "hedgees", "couverture de change")) {
    spec.preferHedged = true;
  }
  if (mot(t, "hrp", "parite de risque", "parite des risques", "budget de risque", "budgets de risque")) {
    spec.method = "hrp";
  }

  // ── Assureurs et contrats cités ────────────────────────────────────────────
  // On rend les noms TELS QUE CITÉS, comme le modèle : c'est l'écran qui les
  // confronte au référentiel (`resolveInsurerNames`), et un nom qui n'y
  // correspond à rien est abandonné. Le filet est en aval, on peut donc
  // proposer sans risque d'inventer un assureur.
  //
  // On propose le nom NU et le nom de deux mots (« generali » et « generali
  // vie ») : la ponctuation disparaît à la préparation, donc « chez Generali,
  // profil équilibré » donne « generali profil », qui ne correspond à rien. Le
  // nom court rattrape ce cas, le nom long distingue « Generali Vie » de
  // « Generali Retraite » quand il est vraiment écrit.
  const nomsCites = (re: RegExp): string[] => {
    const out: string[] = [];
    for (const m of t.matchAll(re)) {
      const court = (m[1] ?? "").trim();
      const long = (m[0].match(/\s([a-z0-9]+(?:\s+[a-z0-9]+)?)\s*$/)?.[1] ?? "").trim();
      for (const n of [court, long]) {
        if (n.length >= 3 && estNomPossible(n) && !out.includes(n)) out.push(n);
      }
    }
    return out;
  };
  const insurers = nomsCites(/\b(?:chez|sur du|avec)\s+([a-z0-9]+)(?:\s+[a-z0-9]+)?/g);
  if (insurers.length) spec.insurers = insurers;
  const contracts = nomsCites(/\bcontrats?\s+([a-z0-9]+)(?:\s+[a-z0-9]+)?/g);
  if (contracts.length) spec.contracts = contracts;

  // ── Profil client : montants ───────────────────────────────────────────────
  const MONTANT = /(\d+(?: \d{3})*(?:,\d+)?)\s*(k|m)?\s*(?:€|euros?\b|eur\b)/g;
  for (const m of t.matchAll(MONTANT)) {
    const mult = m[2] === "k" ? 1_000 : m[2] === "m" ? 1_000_000 : 1;
    const v = toNumber(m[1]) * mult;
    if (!Number.isFinite(v) || v <= 0) continue;
    const suite = t.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 26);
    const avant = t.slice(Math.max(0, (m.index ?? 0) - 34), m.index ?? 0);
    // Un versement périodique n'est pas le capital de départ. Le MONTANT
    // compte autant que la fréquence : il alimente la projection (capital +
    // annuités) — le parseur le détectait puis le jetait.
    if (/^\s*(?:\/|par |chaque |tous les )?\s*mois|^\s*mensuel/.test(suite) || /par mois|mensuel|chaque mois/.test(avant)) {
      profile.versements ??= "mensuel";
      profile.monthly_eur ??= v;
      continue;
    }
    if (/^\s*(?:\/|par |chaque )?\s*an\b|^\s*annuel/.test(suite)) {
      profile.versements ??= "annuel";
      continue;
    }
    if (/^\s*(?:\/|par |chaque )?\s*trimestre|^\s*trimestriel/.test(suite)) {
      profile.versements ??= "trimestriel";
      continue;
    }
    profile.amount_eur ??= v;
  }
  if (mot(t, "versements trimestriels", "trimestriellement")) profile.versements ??= "trimestriel";

  // Investissement progressif : « 100 k€ étalés sur 10 mois », « lissé sur 6 mois ».
  const etal = t.match(/(?:etale|etales|etalee|lisse|lissee|progressif) sur (\d{1,3}) mois/);
  if (etal) {
    const n = Number(etal[1]);
    if (Number.isFinite(n) && n >= 2 && n <= 120) profile.spread_months ??= n;
  }

  // ── Âge et horizon ─────────────────────────────────────────────────────────
  // L'âge exige un porteur (« couple de 52 ans ») : « sur 10 ans » est un
  // horizon, et les deux s'écrivent avec le même « N ans ».
  //
  // « qui a » / « qui ont » font partie des porteurs : « mon client qui a 50
  // ans » est la tournure la plus naturelle, et « client » y est séparé du
  // nombre par le relatif — la liste ne l'attrapait donc pas.
  const age = t.match(
    /\b(?:client|cliente|couple|monsieur|madame|personne|age|agee?|il a|elle a|ils ont|qui a|qui ont|ayant)\s+(?:de\s+|d\s+)?(\d{1,3})\s*ans\b/,
  );
  if (age) profile.age = toNumber(age[1]);
  // Marqueurs d'horizon. Le « a » nu en a été retiré : il attrapait « mon client
  // qui a 50 ans » et en faisait un horizon de placement de 50 ans, chez un
  // client de 50 ans. Les tournures qui portent réellement un horizon se disent
  // toutes autrement, et « horizon » couvre le « à 10 ans » du métier.
  const horizon = t.match(
    /\b(?:sur|pendant|dans|horizon|horizon de|horizon a|duree|duree de|placer sur)\s+(?:de\s+|a\s+)?(\d{1,2})\s*ans?\b/,
  );
  if (horizon) profile.horizon_years = toNumber(horizon[1]);

  // ── Profil de risque et comportement ───────────────────────────────────────
  // Le rapport au risque s'écrit bien plus souvent en clair (« averse au
  // risque », « ne veut pas prendre de risque ») qu'avec l'étiquette MIF, que
  // seul un conseiller qui remplit déjà un questionnaire emploie. N'attraper que
  // « prudent » laissait le profil vide sur la formulation la plus naturelle,
  // et le moteur retombait alors sur « équilibré » — l'inverse de la demande.
  //
  // Les tournures négatives sont écrites en entier plutôt que réduites à
  // « risque » : « prend des risques » et « ne prend pas de risques » partagent
  // le même mot pour dire l'inverse.
  if (mot(t, "offensif", "offensive", "agressif", "agressive")) profile.risk_profile = "offensif";
  else if (
    mot(
      t,
      "dynamique", "dynamiques",
      "pret a prendre des risques", "prete a prendre des risques",
      "accepte le risque", "accepte les risques",
      "recherche la performance", "recherche de performance",
    )
  ) {
    profile.risk_profile = "dynamique";
  } else if (mot(t, "equilibre", "equilibree", "equilibres")) profile.risk_profile = "equilibre";
  else if (mot(t, "modere", "moderee", "moderes")) profile.risk_profile = "modere";
  else if (
    mot(
      t,
      "prudent", "prudente", "prudents", "securitaire", "defensif", "defensive",
      "averse au risque", "averses au risque", "aversion au risque", "aversion aux risques",
      "reticent au risque", "reticente au risque", "frileux", "frileuse",
      "ne veut pas prendre de risque", "ne veut pas prendre de risques",
      "ne veut pas de risque", "ne veut pas de risques",
      "sans prendre de risque", "sans prendre de risques", "sans risque",
      "capital garanti", "securiser son capital", "preserver son capital",
    )
  ) {
    profile.risk_profile = "prudent";
  }

  if (mot(t, "novice", "novices", "debutant", "debutante", "aucune experience")) profile.experience = "novice";
  else if (mot(t, "experimente", "experimentee", "aguerri", "aguerrie", "expert", "experte")) {
    profile.experience = "experimente";
  } else if (mot(t, "informe", "informee", "averti", "avertie", "initie", "initiee")) profile.experience = "informe";

  if (mot(t, "vend", "vendre", "vendrait", "vends", "panique", "paniquerait", "sortirait")) {
    profile.reaction_baisse = "vendre";
  } else if (mot(t, "renforce", "renforcerait", "renforcer", "rachete a la baisse")) {
    profile.reaction_baisse = "renforcer";
  } else if (mot(t, "conserve", "conserverait", "conserver", "garde le cap", "ne bouge pas")) {
    profile.reaction_baisse = "conserver";
  }

  // Perte maximale : seules les valeurs du barème sont retenues. « ne veut pas
  // perdre plus de 15 % » ne correspond à aucun palier, et arrondir au palier
  // voisin trahirait ce que le client a dit.
  const perte = t.match(/\b(?:perdre|perte|pertes|baisse)\b[^.;]{0,24}?(\d{1,3})\s*%|(\d{1,3})\s*%[^.;]{0,16}?\bde perte\b/);
  if (perte) {
    const v = String(toNumber(perte[1] ?? perte[2]));
    if (["5", "10", "20", "30"].includes(v)) profile.perte_max = v;
  }

  // ── Objectif, revenus, fiscalité, enveloppes ───────────────────────────────
  if (mot(t, "retraite", "retraites")) profile.objectif = "retraite";
  else if (mot(t, "transmission", "transmettre", "succession", "leguer")) profile.objectif = "transmission";
  else if (mot(t, "defiscalisation", "defiscaliser", "reduire ses impots", "reduction d impot")) {
    profile.objectif = "defiscalisation";
  } else if (mot(t, "revenus complementaires", "complement de revenus", "rente", "rentes")) {
    profile.objectif = "revenus";
  } else if (mot(t, "capitalisation", "capitaliser", "faire fructifier", "valoriser")) {
    profile.objectif = "capitalisation";
  }

  if (mot(t, "revenus reguliers", "rente", "rentes", "revenus complementaires")) profile.income_need = "regulier";
  else if (mot(t, "revenus ponctuels", "retraits ponctuels")) profile.income_need = "ponctuel";

  const tmi = t.match(/\btmi\b[^.;]{0,14}?(\d{1,2})\s*%?|\b(\d{1,2})\s*%[^.;]{0,14}?\btmi\b/);
  if (tmi) {
    const v = String(toNumber(tmi[1] ?? tmi[2]));
    if (["0", "11", "30", "41", "45"].includes(v)) profile.tmi = v;
  }

  const envelopes: string[] = [];
  if (mot(t, "pea pme")) envelopes.push("PEA-PME");
  if (mot(t, "pea")) envelopes.push("PEA");
  if (mot(t, "per", "plan epargne retraite")) envelopes.push("PER");
  if (mot(t, "assurance vie", "av", "contrat d assurance vie")) envelopes.push("AV-FR");
  if (mot(t, "luxembourgeois", "luxembourgeoise", "luxembourg")) envelopes.push("AV-LUX");
  if (mot(t, "cto", "compte titres")) envelopes.push("CTO");
  if (envelopes.length) profile.envelopes = envelopes;

  // Les deux moitiés passent par les validateurs qui gardent déjà la sortie du
  // modèle : bornes, vocabulaires, cohérence min/max.
  return {
    profile: sanitizeClientProfile(profile),
    portfolio: sanitizePortfolioSpec(spec),
  };
}

/** Mots qui suivent « chez »/« contrat » sans nommer d'entité du référentiel. */
const MOTS_OUTILS =
  /^(?:mon|ma|mes|son|sa|ses|le|la|les|un|une|des|du|de|d|lui|elle|eux|client|cliente|clients|nous|vous|qui|que|quoi|dont|avec|pour|sur|dans|par|est|sont|ce|cet|cette|leur|leurs|plusieurs|quelques|beaucoup|environ|autant|moins|plus)\b/;

/**
 * Vocabulaire du métier : il décrit CE QU'ON VEUT, jamais QUI le porte.
 *
 * « avec » introduit aussi bien un partenaire (« avec Generali ») que la matière
 * du portefeuille (« avec 4 fonds diversifiés », « avec 200 000 € à placer ») —
 * et la seconde lecture était prise pour la première : la demande la plus
 * ordinaire de la landing fabriquait un assureur nommé « 4 fonds » ou « 200 000 ».
 * Un nom qui ne correspond à rien est certes abandonné plus loin
 * (`resolveInsurerNames`), mais l'abandon est SILENCIEUX, et un nom qui touche
 * par hasard borne l'univers à un partenaire que personne n'a demandé.
 */
const MOTS_METIER =
  /^(?:fonds?|supports?|lignes?|positions?|actions?|obligations?|obligataires?|etf|etfs|trackers?|sicav|opcvm|scpi|opci|parts?|titres?|euros?|pourcents?|profils?|portefeuilles?|allocations?|repartitions?|capital|capitaux|enveloppes?|contrats?|assurance|placements?|versements?|epargne|risques?|frais|rendements?|performances?)\b/;

/**
 * Ce jeton peut-il nommer un assureur ou un contrat ?
 *
 * Trois refus, dans l'ordre de fréquence constatée : un nombre (aucune entité du
 * référentiel ne commence par un chiffre), un mot du métier, un mot outil.
 */
function estNomPossible(n: string): boolean {
  if (/^\d/.test(n)) return false;
  if (n.split(" ").some((w) => MOTS_METIER.test(w) || NOMBRES_LETTRES[w] !== undefined)) return false;
  return !MOTS_OUTILS.test(n);
}

/**
 * Fusion plancher + modèle. Le modèle a le dernier mot sur les champs qu'il a
 * RÉELLEMENT renseignés : il lit des tournures que le lexique n'attrape pas, et
 * ses sorties passent la même validation. Les champs qu'il n'a pas vus gardent
 * la lecture déterministe, qui vaut mieux qu'un formulaire vide.
 */
export function mergeBriefs(plancher: PortfolioBrief, modele: PortfolioBrief): PortfolioBrief {
  return {
    profile: { ...plancher.profile, ...modele.profile },
    portfolio: { ...plancher.portfolio, ...modele.portfolio },
  };
}
