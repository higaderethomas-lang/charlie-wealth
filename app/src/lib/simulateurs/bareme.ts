// Barème progressif générique : une base, des tranches, un taux par tranche.
// Sert à l'impôt sur le revenu (fiscal.ts). Tout ce qui change chaque année
// reste dans le millésime de fiscal.ts, jamais une constante ici.

import { eur } from "./types";

export interface Tranche {
  /** Borne haute de la tranche (Infinity pour la dernière). */
  jusqua: number;
  taux: number; // fraction (0.20 = 20 %)
}

interface TrancheDetail {
  /** « 11 600 € à 29 579 € » */
  tranche: string;
  taux: number;
  assiette: number;
  droits: number;
}

export interface BaremeResult {
  droits: number;
  detail: TrancheDetail[];
}

/** Applique un barème progressif à une base taxable ; détail tranche par tranche. */
export function applyBareme(tranches: Tranche[], base: number): BaremeResult {
  const detail: TrancheDetail[] = [];
  let droits = 0;
  let plancher = 0;
  for (const t of tranches) {
    if (base <= plancher) break;
    const assiette = Math.min(base, t.jusqua) - plancher;
    const d = assiette * t.taux;
    detail.push({
      tranche:
        t.jusqua === Infinity
          ? `Au-delà de ${eur(plancher)}`
          : `${eur(plancher)} à ${eur(t.jusqua)}`,
      taux: t.taux,
      assiette,
      droits: d,
    });
    droits += d;
    plancher = t.jusqua;
  }
  return { droits, detail };
}
