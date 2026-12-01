// Lecture du SUPERLATIF d'une demande écrite : « le moins cher », « le plus de
// supports », « le meilleur contrat », « qui sert le taux le plus élevé ».
//
// C'est la moitié générique de la question calculée. Elle ne dit PAS de quoi on
// parle — ça, c'est le registre de critères du domaine (cf. `partnerCriteria`) —
// elle dit seulement dans quel SENS classer, et si la demande veut un objet ou
// plusieurs. Aucun modèle, aucun réseau : une phrase se lit en une milliseconde.
//
// Le sens ne se déduit pas d'un seul mot. « Le plus bas » et « le moins élevé »
// disent la même chose avec des mots opposés : c'est le produit de la DIRECTION
// (plus / moins) par l'ORIENTATION de l'adjectif (haut / bas). On lit donc les
// deux, et on multiplie.

import { normalize } from "./simulateurs/match";

/** Sens du classement demandé. */
export type Sens = "min" | "max";

export interface Superlatif {
  /**
   * Sens explicite de la phrase, ou `null` quand elle dit seulement « le
   * meilleur » : le mot ne veut rien dire seul — le meilleur taux est le plus
   * haut, les meilleurs frais les plus bas. Le sens vient alors du critère
   * (`meilleurEst` du registre), jamais d'ici.
   */
  sens: Sens | null;
  /** La demande réclame plusieurs objets (« quels sont… », « top 5 »). */
  plusieurs: boolean;
}

/** Motif cherché en mots entiers dans la phrase normalisée et encadrée d'espaces. */
function mot(padded: string, motif: string): boolean {
  return padded.includes(` ${motif} `);
}

/**
 * Adjectifs orientés vers le BAS. Multipliés par la direction, ils donnent le
 * sens : « le plus bas » (plus × bas) = min, « le moins bas » (moins × bas) = max.
 */
const VERS_LE_BAS = [
  "bas", "basse", "basses", "faible", "faibles", "petit", "petite", "petits", "petites",
  "court", "courte",
  // « Le plus accessible » demande le seuil le plus BAS, pas le plus haut : sans
  // ces deux-là, la demande sortait le contrat au ticket d'entrée le plus élevé.
  "accessible", "accessibles", "abordable", "abordables",
];

/** Adjectifs orientés vers le HAUT — « le plus cher », « le plus élevé ». */
const VERS_LE_HAUT = ["eleve", "elevee", "eleves", "elevees", "haut", "haute", "hautes", "cher", "chere", "chers", "cheres", "couteux", "couteuse", "grand", "grande", "grands", "grandes", "gros", "grosse", "fort", "forte", "longue", "long"];

/**
 * Formulations qui réclament plusieurs objets. Le pluriel du NOM d'entité
 * (« les contrats ») appartient au domaine, qui connaît ses entités ; ici on ne
 * lit que ce qui est vrai partout.
 */
const PLUSIEURS = [
  "quels sont", "quelles sont", "lesquels", "lesquelles",
  "classement", "classer", "palmares", "liste moi", "liste les", "donne moi les",
];

/** « top 5 », « les 3 premiers », « les 4 meilleurs ». */
const PLUSIEURS_CHIFFRE = /\b(?:top\s*\d+|les\s+\d+\s+(?:premiers|premieres|meilleurs|meilleures|moins|plus))\b/;

/**
 * Neutralise les « plus » et « moins » qui COMPARENT au lieu de classer.
 *
 * « un contrat avec plus de 500 fonds » pose une borne, « au moins 100 000 € »
 * aussi : ce sont des filtres, et les lire comme un superlatif classerait toute
 * la base sur un critère que personne n'a demandé de classer — avec, en prime,
 * l'aplomb d'un « 1er sur 733 ». Le mot est donc retiré avant lecture, jamais la
 * phrase entière : « les contrats à plus de 500 fonds les moins chers » garde
 * son superlatif.
 */
function sansComparaisons(padded: string): string {
  return padded
    // 🛑 Seulement devant une QUANTITÉ. « Au moins 100 000 € » pose une borne,
    // mais « les fonds au plus long historique » et « le contrat au plus haut
    // rendement » sont des superlatifs on ne peut plus ordinaires : la règle les
    // décapitait, et la phrase entière cessait de classer quoi que ce soit.
    .replace(/ au (?:plus|moins) (?=\d)/g, " ")
    .replace(/ (?:plus|moins) (?:de|d|que|qu) (?=\d)/g, " ");
}

/**
 * Superlatif d'une demande, ou `null` si elle n'en porte aucun.
 *
 * Une négation devant le superlatif rend `null` plutôt qu'un sens inversé :
 * « pas le plus cher » ne demande PAS le moins cher, il exclut un extrême sans
 * en désigner un autre. Classer là-dessus donnerait une réponse que personne n'a
 * demandée, et elle aurait l'aplomb d'un chiffre.
 */
export function readSuperlatif(text: string): Superlatif | null {
  const padded = sansComparaisons(` ${normalize(text)} `);

  // « le plus / le moins » portent la direction. On les cherche en mots entiers :
  // « surplus » contient « plus », et « moinsonner » n'existe pas mais « moins »
  // collé à un chiffre (« 10 % de moins ») ne dit pas non plus un superlatif.
  const nie = / (?:pas|jamais|sans|hormis|sauf) (?:le |la |les |l )?(?:plus|moins|meilleur|meilleure|meilleurs|meilleures|pire|pires) /.test(padded);
  if (nie) return null;

  const plus = mot(padded, "plus") || mot(padded, "maximum") || mot(padded, "max");
  const moins = mot(padded, "moins") || mot(padded, "minimum") || mot(padded, "min");
  const meilleur = ["meilleur", "meilleure", "meilleurs", "meilleures", "mieux", "top"].some((m) => mot(padded, m));
  const pire = ["pire", "pires"].some((m) => mot(padded, m));

  const plusieurs =
    PLUSIEURS.some((m) => padded.includes(` ${m} `)) || PLUSIEURS_CHIFFRE.test(padded);

  // Direction seule : +1 vers le haut, -1 vers le bas. « le plus » et « le
  // moins » dans la même phrase (« le contrat qui coûte le moins avec le plus de
  // supports ») décrivent deux critères : on ne tranche pas, le domaine
  // rattrapera sur le critère nommé.
  if (plus && moins) return null;

  if (plus || moins) {
    const direction = plus ? 1 : -1;
    const orientation = VERS_LE_BAS.some((a) => mot(padded, a))
      ? -1
      : VERS_LE_HAUT.some((a) => mot(padded, a))
        ? 1
        : 0;
    // Aucun adjectif : « le plus de supports », « le moins de frais ». La
    // direction suffit — c'est la quantité elle-même qu'on veut haute ou basse.
    const produit = direction * (orientation === 0 ? 1 : orientation);
    return { sens: produit > 0 ? "max" : "min", plusieurs };
  }

  // « le pire » est un superlatif inversé sans direction propre : c'est le
  // contraire du meilleur, donc lui aussi tributaire du critère. On le renvoie
  // au domaine, qui saura l'inverser.
  if (pire) return { sens: null, plusieurs };
  if (meilleur) return { sens: null, plusieurs };

  return null;
}

/**
 * `true` quand la phrase demande le PIRE, ce qui inverse le sens naturel du
 * critère. Séparé de `readSuperlatif` parce que seul le domaine, une fois le
 * critère connu, sait ce que « pire » veut dire pour lui.
 */
export function demandeLePire(text: string): boolean {
  const padded = ` ${normalize(text)} `;
  return ["pire", "pires"].some((m) => mot(padded, m));
}
