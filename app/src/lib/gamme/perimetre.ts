// Périmètre d'un portefeuille quand le conseiller n'a choisi aucun contrat.
//
// Le contrat est le point de départ : un portefeuille se loge dans un contrat. Sans
// choix explicite, on construit dans la gamme du cabinet (les contrats qu'il
// distribue), jamais dans toute la base, sauf s'il n'a encore déclaré aucun contrat.
// L'ancien réglage « Mon cabinet » (navigateur), quand il existe, reste prioritaire :
// c'est un choix que le conseiller a fait lui-même.

type Perimetre = { insurers: string[]; contracts: string[] };
export type OriginePerimetre = "choix" | "cabinet" | "gamme" | "base";

export function perimetreParDefaut(
  spec: Perimetre,
  cabinet: Perimetre,
  gamme: string[],
): Perimetre & { origine: OriginePerimetre } {
  if (spec.contracts.length > 0 || spec.insurers.length > 0)
    return { insurers: spec.insurers, contracts: spec.contracts, origine: "choix" };
  if (cabinet.contracts.length > 0 || cabinet.insurers.length > 0)
    return { insurers: cabinet.insurers, contracts: cabinet.contracts, origine: "cabinet" };
  if (gamme.length > 0) return { insurers: [], contracts: gamme, origine: "gamme" };
  return { insurers: [], contracts: [], origine: "base" };
}
