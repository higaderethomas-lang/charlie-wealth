// Fragments de classes partagés par les champs de saisie.
//
// `NUM_INPUT` était déclaré à l'identique dans `simulator/parts` et dans
// `existant/AnalyseExistantContext` : deux sources pour une constante. Il vit ici
// plutôt que dans l'un des deux, pour qu'aucun module métier n'ait à dépendre de
// l'autre juste pour une chaîne CSS.

/**
 * Masque les flèches d'incrément d'un `input[type=number]`. Elles incrémentent
 * de 1 sur des montants à plusieurs chiffres et n'offrent qu'une cible à cliquer
 * par erreur. (Les champs euro, eux, ne sont pas des inputs numériques du tout :
 * voir `ui/EurField`.)
 */
export const NUM_INPUT =
  "[-moz-appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";
