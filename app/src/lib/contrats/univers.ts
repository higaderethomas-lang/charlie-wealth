// Lecture de l'univers d'unités de compte d'un contrat : classes présentes, meilleurs
// supports par classe au Sharpe, tri du tableau. Pur, partagé par la fiche et ses tests.
import type { Support } from "./donnees";
import { NON_CLASSE, libelleClasse } from "./libelles";

export type TriSupport = "sharpe3" | "perf1" | "perf3" | "perf5" | "vol3" | "perteMax3" | "frais" | "retro" | "sri";

/** Sens « meilleur d'abord » de chaque colonne : une volatilité ou des frais se lisent du plus bas au plus haut. */
export const SENS_TRI: Record<TriSupport, "haut" | "bas"> = {
  sharpe3: "haut",
  perf1: "haut",
  perf3: "haut",
  perf5: "haut",
  vol3: "bas",
  // Pertes négatives : la meilleure est la plus proche de zéro, donc la plus haute.
  perteMax3: "haut",
  frais: "bas",
  retro: "haut",
  sri: "bas",
};

/** Tri d'une colonne ; une valeur manquante va toujours en fin. `inverse` retourne le sens. */
export function trierSupports(s: Support[], tri: TriSupport, inverse = false): Support[] {
  const sens = (SENS_TRI[tri] === "haut") !== inverse ? -1 : 1;
  return [...s].sort((a, b) => {
    const va = a[tri];
    const vb = b[tri];
    if (va === null && vb === null) return a.nom.localeCompare(b.nom, "fr");
    if (va === null) return 1;
    if (vb === null) return -1;
    return (va - vb) * sens || a.nom.localeCompare(b.nom, "fr");
  });
}

/** Classes présentes, de la plus fournie à la moins fournie. */
export function classesPresentes(s: Support[]): { classe: string; n: number }[] {
  const n = new Map<string, number>();
  for (const x of s) {
    const c = libelleClasse(x.classe);
    n.set(c, (n.get(c) ?? 0) + 1);
  }
  return [...n.entries()].map(([classe, k]) => ({ classe, n: k })).sort((a, b) => b.n - a.n || a.classe.localeCompare(b.classe, "fr"));
}

/**
 * Les meilleurs supports au Sharpe 3 ans, par classe. Un Sharpe se compare dans une
 * même classe : un monétaire à 3 de Sharpe ne dit rien de mieux qu'une action à 0,8.
 * Seules les classes d'au moins `minParClasse` supports notés sont retenues.
 */
export function meilleursParClasse(
  s: Support[],
  { parClasse = 3, classes = 4, minParClasse = 3 } = {},
): { classe: string; supports: Support[] }[] {
  const groupes = new Map<string, Support[]>();
  for (const x of s) {
    if (x.sharpe3 === null) continue;
    const c = libelleClasse(x.classe);
    // « Non classé » n'est pas une classe : y comparer des Sharpe n'a pas de sens.
    if (c === NON_CLASSE) continue;
    groupes.set(c, [...(groupes.get(c) ?? []), x]);
  }
  return [...groupes.entries()]
    .filter(([, l]) => l.length >= minParClasse)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "fr"))
    .slice(0, classes)
    .map(([classe, l]) => ({ classe, supports: trierSupports(l, "sharpe3").slice(0, parClasse) }));
}

/** Médiane d'une série, valeurs manquantes ignorées. */
export function mediane(v: (number | null)[]): number | null {
  const x = v.filter((n): n is number => n !== null).sort((a, b) => a - b);
  if (x.length === 0) return null;
  const m = Math.floor(x.length / 2);
  return x.length % 2 ? x[m] : (x[m - 1] + x[m]) / 2;
}

/** Les colonnes qui portent au moins une valeur : une colonne vide sur toute sa hauteur se retire. */
export function colonnesRenseignees<T extends TriSupport>(s: Support[], colonnes: T[]): T[] {
  return colonnes.filter((c) => s.some((x) => x[c] !== null));
}

/** Nombre d'unités de compte présentes dans TOUS les contrats comparés. */
export function supportsCommuns(univers: Support[][]): number {
  if (univers.length === 0) return 0;
  const [premier, ...autres] = univers.map((u) => new Set(u.map((s) => s.isin)));
  let n = 0;
  for (const isin of premier) if (autres.every((a) => a.has(isin))) n++;
  return n;
}
