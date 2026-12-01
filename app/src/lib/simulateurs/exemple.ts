// L'exemple affiché dans la zone « décrire pour pré-remplir », au-dessus du
// formulaire d'un simulateur.
//
// 🛑 IL EST DÉRIVÉ DU SIMULATEUR OUVERT, ET IL DOIT LE RESTER. La zone portait un
// exemple ÉCRIT EN DUR — « Résidence 450 000 €, crédit restant 120 000 €, livrets
// 60 000 €, assurance-vie 140 000 € » — sur les quarante-six simulateurs. C'est une
// situation de bilan patrimonial : sous le PER ou sous le crédit, elle propose de
// décrire des grandeurs que le formulaire en dessous ne porte pas. Le conseiller qui la recopie obtient un pré-remplissage vide, et rien à
// l'écran ne lui dit pourquoi.
//
// La règle de `lib/promptExamples` s'applique ici comme ailleurs : un exemple est une
// PROMESSE, on n'écrit que des demandes que l'écran sait réellement lire. C'est
// précisément ce que garantit la dérivation : le modèle d'extraction reçoit les CHAMPS
// de ce simulateur (cf. `buildSystemPromptFor`), et l'exemple est fait de ces mêmes
// champs, avec les valeurs que le formulaire propose déjà. Aucun exemple écrit à la main
// ne pourrait être plus sûrement lisible — et quarante-six exemples écrits à la main
// auraient dérivé au premier champ renommé.

import type { SimulateurDef, FieldDef } from "./types";

/** Combien de grandeurs on cite. Au-delà, l'exemple devient un formulaire en prose. */
const MAX_GRANDEURS = 3;

/**
 * La valeur par défaut, écrite comme le conseiller l'écrirait.
 *
 * Les espaces des montants sont des FINES INSÉCABLES (U+202F), la règle de `design.md` :
 * « 50 000 € » ne se coupe pas en fin de ligne. Elles sont écrites ` ` — à l'œil,
 * U+202F et une espace ordinaire sont identiques, et un diff ne les distingue pas.
 */
function valeurEcrite(f: FieldDef): string | null {
  if (typeof f.default !== "number" || f.default === 0) return null;
  const n = f.default.toLocaleString("fr-FR").replace(/ /gu, " ");
  if (f.type === "eur") return `${n} €`;
  if (f.type === "pct") return `${n} %`;
  if (f.type === "int") return n;
  return null;
}

/**
 * Le libellé au fil de la phrase : minuscule initiale, sauf s'il commence par un sigle
 * (« PER », « TMI », « SCPI », « LMNP »…) ou par un nom propre déjà capitalisé au-delà de
 * sa première lettre. On ne réécrit pas les libellés, on ne fait que les enchaîner.
 */
function libelleEnchaine(label: string, premier: boolean): string {
  if (premier) return label;
  const mot = label.split(/\s/u)[0] ?? "";
  const sigle = mot.length >= 2 && mot === mot.toUpperCase();
  return sigle ? label : label.charAt(0).toLowerCase() + label.slice(1);
}

/**
 * Un exemple de description pour ce simulateur, ou `null` s'il n'a aucune grandeur
 * chiffrée à montrer — auquel cas l'appelant n'affiche pas d'exemple plutôt que d'en
 * inventer un.
 *
 * Ce qui est retenu : les champs CHIFFRÉS, non conditionnels, dont le formulaire propose
 * déjà une valeur non nulle. Les champs conditionnels sont écartés parce qu'ils dépendent
 * d'une réponse qu'on ne donne pas dans l'exemple ; un défaut à zéro l'est parce que
 * « 0 enfant à charge » n'apprend rien à qui cherche ce qu'il peut écrire.
 */
export function exempleDescription(def: SimulateurDef): string | null {
  const parts: string[] = [];
  for (const f of def.fields) {
    if (f.showIf) continue;
    const v = valeurEcrite(f);
    if (v === null) continue;
    parts.push(`${libelleEnchaine(f.label, parts.length === 0)} ${v}`);
    if (parts.length === MAX_GRANDEURS) break;
  }
  return parts.length > 0 ? parts.join(", ") : null;
}
