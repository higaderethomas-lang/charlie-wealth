// Routage DÉTERMINISTE d'une demande vers un simulateur : mots de la phrase
// confrontés au registre (alias, titre, description). Sert de FILET à la couche
// IA (`parse.ts`) — quand le service d'analyse est indisponible, saturé ou muet,
// le CGP doit quand même arriver sur un simulateur, jamais sur un cul-de-sac
// « choisissez ci-dessous » qui lui fait refaire à la main ce qu'il vient
// d'écrire. Aucun appel réseau, aucun modèle : fonction pure et testable.
//
// Ce routage NE PRÉ-REMPLIT RIEN. Deviner un montant sans modèle produirait des
// valeurs fausses sans provenance, ce que la charte interdit (on ne pré-remplit
// jamais en silence) : on ouvre le bon formulaire, vide, et on le dit.

import { SIMULATEURS } from "./registry";
import { horsCatalogue } from "./horsCatalogue";

/**
 * Mots trop courants pour discriminer un simulateur (bruit de phrase).
 *
 * La liste descend jusqu'à trois lettres parce que le vocabulaire du métier y
 * descend aussi : PER, PEA, TMI, CTO, SAS sont des mots pleins ici. Filtrer
 * sur la longueur aurait jeté exactement les termes les plus discriminants.
 */
const STOPWORDS = new Set([
  "avec", "pour", "dans", "sans", "sous", "cette", "leur", "leurs",
  "mon", "mes", "son", "ses", "notre", "nos", "votre", "vos", "les", "des",
  "une", "aux", "par", "pas", "sur", "est", "ont", "fait", "cela", "donc",
  "que", "qui", "quoi", "dont", "sont", "etre", "avoir", "faire",
  "plus", "moins", "tout", "tous", "toute", "toutes", "combien", "quel", "quelle",
  "client", "clients", "euros", "euro", "ans", "annee", "annees", "calcul",
  "calculer", "simuler", "simulation", "veux", "voudrais", "souhaite", "peux",
  "aide", "besoin", "cas", "situation", "montant", "somme",
]);

/** Minuscules, sans accent ni ponctuation. */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Mots signifiants d'un texte, au singulier grossier (pluriel « s » retiré).
 *
 * Les nombres sont écartés : « 500 000 € à mes deux enfants » ne dit rien du
 * simulateur cherché, et les laisser passer faisait remonter des defs sans
 * rapport dont la description contenait le même montant d'exemple.
 */
export function keywords(s: string): string[] {
  return normalize(s)
    .split(" ")
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w) && !/^\d+$/.test(w))
    .map((w) => (w.endsWith("s") && w.length > 4 ? w.slice(0, -1) : w));
}

/**
 * Rareté d'un mot dans le catalogue : 1 s'il n'apparaît que dans un simulateur,
 * et de moins en moins à mesure qu'il est partagé.
 *
 * Sans elle, « impôt » — présent dans une quinzaine de defs — pesait autant que
 * « PER », qui n'en désigne qu'une. « Il verse sur son PER, combien d'impôt en
 * moins » sortait alors le simulateur d'impôt sur le revenu devant celui du PER.
 * Le mot le plus courant du métier ne doit pas commander le routage.
 */
const WORD_SPREAD: Map<string, number> = (() => {
  const spread = new Map<string, number>();
  for (const def of SIMULATEURS) {
    const mots = new Set([...keywords(def.title), ...keywords(def.description)]);
    for (const w of mots) spread.set(w, (spread.get(w) ?? 0) + 1);
  }
  return spread;
})();

function rarity(word: string): number {
  return 1 / (WORD_SPREAD.get(word) ?? 1);
}

export interface SimMatch {
  id: string;
  score: number;
}

// Poids : un alias est une formulation métier entière (« économie d'impôt PER »),
// il vaut plus qu'un mot de titre, qui vaut plus qu'un mot de description.
const ALIAS_WEIGHT = 4;
const TITLE_WEIGHT = 2;
const DESC_WEIGHT = 0.5;
/** La description est bavarde : sa contribution est bornée pour ne pas faire
 *  gagner un simulateur au seul motif qu'il a le texte le plus long. */
const DESC_CAP = 2;

/**
 * Simulateurs les plus proches d'une demande en langage naturel, du plus au
 * moins probable. Liste vide si rien ne ressort. Départage par id à score égal
 * (résultat stable d'un appel à l'autre).
 */
export function matchSimulateurs(text: string, limit = 3): SimMatch[] {
  const flat = normalize(text);
  if (!flat || horsCatalogue(text)) return [];
  const words = new Set(keywords(text));
  if (words.size === 0) return [];

  // Alias cherchés en MOTS ENTIERS (texte encadré d'espaces) : « PER » ne doit
  // pas se déclencher sur « performance », qui le contient pourtant.
  const padded = ` ${flat} `;
  const scored: SimMatch[] = [];
  for (const def of SIMULATEURS) {
    let score = 0;

    for (const alias of def.aliases ?? []) {
      const a = normalize(alias);
      if (a && padded.includes(` ${a} `)) score += ALIAS_WEIGHT;
    }
    // Titre et description : chaque mot pèse en proportion de sa RARETÉ dans le
    // catalogue. Un terme qui ne désigne qu'un simulateur vaut le poids plein,
    // un terme partagé par quinze n'en vaut qu'une fraction.
    for (const w of new Set(keywords(def.title))) {
      if (words.has(w)) score += TITLE_WEIGHT * rarity(w);
    }
    let desc = 0;
    for (const w of new Set(keywords(def.description))) {
      if (words.has(w)) desc += DESC_WEIGHT * rarity(w);
    }
    score += Math.min(desc, DESC_CAP);

    if (score > 0) scored.push({ id: def.id, score });
  }

  return scored
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, limit);
}

/**
 * Verdict du routage déterministe pour l'écran de demande :
 *  - `id` : un simulateur se détache (score net devant le suivant) → on l'ouvre ;
 *  - `candidates` : plusieurs se valent → on les propose ;
 *  - les deux vides : la demande ne ressemble à rien de connu.
 *
 * Le seuil de détachement évite d'ouvrir autoritairement un simulateur quand
 * deux répondent aussi bien : mieux vaut un choix à un clic qu'un mauvais
 * formulaire ouvert d'office.
 *
 * Il est haut (le double) parce que ce routage ne comprend PAS l'intention, et
 * ne doit pas prétendre le contraire. « Il verse sur son PER, combien d'impôt
 * en moins ? » nourrit autant le simulateur d'impôt sur le revenu (« TMI »,
 * « combien d'impôt » sont ses alias) que celui du PER : seul « en moins » les
 * départage, et ça, c'est le travail du modèle. Un seuil bas ouvrait le mauvais
 * formulaire d'office ; celui-ci propose les deux, le bon est à un clic.
 */
const DETACHMENT = 2;

export function routeQuery(text: string): { id: string | null; candidates: string[] } {
  // Sujet hors périmètre (lib/simulateurs/horsCatalogue) : `matchSimulateurs`
  // ne rend rien, aucun formulaire ne s'ouvre. Sans cette garde, « IFI d'un
  // patrimoine immobilier » ouvrirait d'office le crédit, qui partage
  // « immobilier ».
  const hits = matchSimulateurs(text);
  if (hits.length === 0) return { id: null, candidates: [] };
  const [first, second] = hits;
  if (!second || first.score >= second.score * DETACHMENT) {
    return { id: first.id, candidates: [] };
  }
  return { id: null, candidates: hits.map((h) => h.id) };
}
