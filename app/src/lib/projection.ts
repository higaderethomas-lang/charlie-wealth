// Projection indicative d'un capital avec versements réguliers. Une seule
// formule pour l'écran (PortfolioSummary), les extras du document et le deck :
// la projection affichée est la projection exportée, jamais deux calculs.

/**
 * Valeur projetée d'un plan d'investissement, capitalisation MENSUELLE au taux
 * équivalent du rendement annuel du portefeuille.
 *
 * Trois flux (spécification produit) :
 *  - le versement initial, posé à t0 — ou ÉTALÉ en tranches égales sur
 *    `spreadMonths` mois (investissement progressif) s'il est renseigné ;
 *  - le versement mensuel récurrent, sur tout l'horizon.
 *
 * Convention prudente : toute tranche et toute mensualité est versée en FIN de
 * mois (elle ne capitalise pas le mois de son versement). Le capital non étalé,
 * lui, est présent dès t0 et capitalise sur tout l'horizon. Rendement quasi nul :
 * sommes simples, les formules d'annuités divisent par le taux.
 */
export function projectWithContributions(
  amountEur: number,
  monthlyEur: number,
  annualReturn: number,
  years: number,
  spreadMonths = 0,
): number {
  const M = Math.round(Math.max(0, years) * 12);
  const amount = Math.max(0, amountEur);
  const monthly = Math.max(0, monthlyEur);
  // L'étalement ne peut pas dépasser l'horizon : au-delà, les tranches
  // restantes n'auraient pas le temps d'être versées.
  const N = Math.min(Math.max(0, Math.round(spreadMonths)), M);
  const rm = Math.pow(1 + annualReturn, 1 / 12) - 1;

  if (Math.abs(rm) < 1e-12) return amount + monthly * M;

  const g = Math.pow(1 + rm, M);
  // Capital : à t0 en une fois, ou N tranches égales en fin de mois 1..N.
  const capital =
    N > 1
      ? (amount / N) * (Math.pow(1 + rm, M - N) * ((Math.pow(1 + rm, N) - 1) / rm))
      : amount * g;
  // Mensualités récurrentes en fin de mois 1..M.
  const mensualites = monthly * ((g - 1) / rm);
  return capital + mensualites;
}
