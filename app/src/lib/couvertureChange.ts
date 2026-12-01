// Couverture de change d'une part, telle que la fiche fonds peut l'AFFIRMER.
//
// 🛑 La colonne `hedged` n'est pas une source. Mesuré sur la base : 882 parts à
// `true`, dont 878 sans le moindre marqueur de couverture dans leur nom (HSBC
// French Government Bonds, Carmignac Patrimoine A EUR Acc…), toutes héritées
// d'une migration qui a recopié la provenance de la ligne (`amf-geco`,
// `yahoo-finance`, `unavailable`) sur ce champ ; aucun écrivain actuel ne la
// remplit. À l'inverse, 690 parts NOMMÉES « Hedged » y portent `false`. La lire
// afficherait « Couvert » sur Carmignac Patrimoine A EUR (FR0010135103), une
// part en euro sans couverture déclarée.
//
// La seule preuve disponible est la convention de nommage des parts : une part
// couverte le dit dans son nom (« EUR Hedged », « USD H », « Hdg », « (H) »).
// D'où la règle : « Couvert » quand le nom le dit, rien sinon. « Non couvert »
// ne s'affirme pas non plus : la colonne qui le portait est démentie 690 fois.

/** Couverture de TAUX (duration), pas de change : « Interest Rate Hedged ». */
const COUVERTURE_DE_TAUX = /\b(interest[\s-]*rate|duration|rate)[\s-]*hedged\b/i;

/**
 * Marqueurs d'une part couverte en devise. « Hedge » seul est exclu : il désigne
 * une stratégie (« Hedge Fund »), pas une couverture de change.
 */
const COUVERTURE_DE_CHANGE =
  /\bhedged\b|\bhdg\b|\(h\)|\b(eur|usd|chf|gbp|jpy|sek|nok)[\s-]?h\b|\bh[\s-](eur|usd|chf|gbp|jpy|sek|nok)\b/i;

/** Le nom de la part déclare-t-il une couverture de change ? */
export function couverteSelonLeNom(name: string | null | undefined): boolean {
  const n = name ?? "";
  if (!n) return false;
  return COUVERTURE_DE_CHANGE.test(n.replace(COUVERTURE_DE_TAUX, " "));
}

/**
 * Valeur à afficher sur la fiche : `true` (« Couvert ») si le nom de la part le
 * déclare, `null` (ligne masquée) sinon. La colonne `hedged` est ignorée tant
 * qu'aucune source ne la remplit (cf. en-tête).
 */
export function couvertureDeChange(name: string | null | undefined): true | null {
  return couverteSelonLeNom(name) ? true : null;
}
