// ─────────────────────────────────────────────────────────────────────────────
// Mathématiques pures des graphiques (aucun JSX, entièrement testable).
// Rebase une série sur base 100 et calcule les segments d'un donut (chemins SVG).
// Consommé par les decks PowerPoint (fondsPptx) et les donuts d'exposition.
// ─────────────────────────────────────────────────────────────────────────────

export type Pt = { t: number; v: number };
type XY = { x: number; y: number };
/** Tranche de composition (libellé + poids) — partagée donut/barres/données. */
export type Slice = { label: string; weight: number };

/**
 * Rebase une série de valeurs sur base 100 (première valeur strictement positive).
 * Convention factsheet : compare des trajectoires d'échelles différentes.
 */
export function rebase100(values: number[]): number[] {
  const base = values.find((v) => Number.isFinite(v) && v > 0);
  if (base == null) return values.map(() => 100);
  return values.map((v) => (Number.isFinite(v) ? (v / base) * 100 : 100));
}

function round(n: number): number {
  return Math.round(n * 10) / 10;
}

// ─── Donut ───────────────────────────────────────────────────────────────────

function polar(cx: number, cy: number, r: number, angleDeg: number): XY {
  const a = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
}

type DonutSeg = { d: string; value: number; share: number };

/**
 * Segments d'anneau (donut) à partir de valeurs positives. `share` = fraction du
 * total (0-1). Le reliquat (100 % − somme) n'est pas dessiné : l'anneau peut être
 * partiel, ce qui est honnête quand la ventilation est incomplète.
 */
export function donutSegments(
  values: number[],
  opts: { cx: number; cy: number; rOuter: number; rInner: number; gap?: number },
): DonutSeg[] {
  const { cx, cy, rOuter, rInner, gap = 1.5 } = opts;
  const total = values.reduce((a, v) => a + (v > 0 ? v : 0), 0);
  if (total <= 0) return [];
  let angle = 0;
  const segs: DonutSeg[] = [];
  for (const v of values) {
    if (v <= 0) continue;
    const sweep = (v / total) * 360;
    const a0 = angle + (sweep > gap ? gap / 2 : 0);
    const a1 = angle + sweep - (sweep > gap ? gap / 2 : 0);
    const large = a1 - a0 > 180 ? 1 : 0;
    const p0 = polar(cx, cy, rOuter, a0);
    const p1 = polar(cx, cy, rOuter, a1);
    const p2 = polar(cx, cy, rInner, a1);
    const p3 = polar(cx, cy, rInner, a0);
    segs.push({
      d:
        `M ${round(p0.x)} ${round(p0.y)} ` +
        `A ${rOuter} ${rOuter} 0 ${large} 1 ${round(p1.x)} ${round(p1.y)} ` +
        `L ${round(p2.x)} ${round(p2.y)} ` +
        `A ${rInner} ${rInner} 0 ${large} 0 ${round(p3.x)} ${round(p3.y)} Z`,
      value: v,
      share: v / total,
    });
    angle += sweep;
  }
  return segs;
}
