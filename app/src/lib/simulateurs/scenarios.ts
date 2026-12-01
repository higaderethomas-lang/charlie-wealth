// Scénarios de marché déterministes.
//
// Une projection à rendement unique laisse croire à une trajectoire certaine.
// Le conseiller le sait, le client non : il retient le chiffre du bas de page et
// le prend pour une promesse. Ces scénarios donnent la fourchette sans basculer
// dans le Monte-Carlo, dont les tirages aléatoires rendraient deux exports du
// même dossier différents et le discours invérifiable en rendez-vous.
//
// MÉTHODE. Les rendements composés suivent approximativement une loi
// log-normale : si le rendement annuel espéré est `mu` et la volatilité `sigma`,
// le log-rendement annuel a pour moyenne `ln(1+mu) − sigma²/2` et pour
// écart-type `sigma`. Sur `n` années, la dispersion du rendement ANNUALISÉ se
// resserre en `sigma / √n` — c'est l'effet du temps, et c'est exactement ce que
// le conseiller veut montrer.
//
// 🛑 Ce que ces scénarios NE SONT PAS : des quantiles exacts de la valeur finale
// d'un plan à versements programmés. Chaque scénario applique un rendement
// annuel CONSTANT sur toute la période, celui qu'un décile de marché
// justifierait. C'est une hypothèse lisible et reproductible, pas une
// distribution — et les simulateurs le disent en note plutôt que de laisser
// croire à une probabilité.

/** Quantile de la loi normale centrée réduite au décile (10 % / 90 %). */
const Z_DECILE = 1.2816;

export interface Scenario {
  /** « Défavorable », « Central », « Favorable ». */
  nom: string;
  /** Rendement annuel constant retenu pour ce scénario, en fraction. */
  rendement: number;
}

/**
 * Trois rendements annuels encadrant une hypothèse centrale.
 *
 * `volatilite` nulle rend trois fois le même rendement : sans hypothèse de
 * risque, il n'y a pas de fourchette à montrer, et en inventer une serait pire
 * que de n'en montrer aucune.
 *
 * Le scénario défavorable peut être NÉGATIF, et doit pouvoir l'être : une
 * projection actions à horizon court dont le bas de fourchette resterait
 * positif ne dirait rien du risque réellement pris.
 */
export function scenarios(mu: number, volatilite: number, annees: number): Scenario[] {
  const central: Scenario = { nom: "Central", rendement: mu };
  if (volatilite <= 0 || annees <= 0) {
    return [
      { nom: "Défavorable", rendement: mu },
      central,
      { nom: "Favorable", rendement: mu },
    ];
  }
  // Moyenne du log-rendement annuel, corrigée du drain de volatilité.
  const m = Math.log(1 + mu) - (volatilite * volatilite) / 2;
  const dispersion = (volatilite * Z_DECILE) / Math.sqrt(annees);
  return [
    { nom: "Défavorable", rendement: Math.exp(m - dispersion) - 1 },
    central,
    { nom: "Favorable", rendement: Math.exp(m + dispersion) - 1 },
  ];
}
