import { describe, it, expect } from "vitest";
import { rebase100, donutSegments } from "../lib/pdf/chartMath";

describe("rebase100", () => {
  it("rebase sur la première valeur positive", () => {
    expect(rebase100([50, 75, 100])).toEqual([100, 150, 200]);
  });
  it("ignore les têtes nulles / négatives pour choisir la base", () => {
    const out = rebase100([0, 200, 400]);
    // base = 200 → 0→100 (non-fini protégé), 200→100, 400→200
    expect(out[1]).toBe(100);
    expect(out[2]).toBe(200);
  });
  it("retombe à 100 partout si aucune base positive", () => {
    expect(rebase100([0, 0])).toEqual([100, 100]);
  });
});

describe("donutSegments", () => {
  it("produit un segment par valeur positive, part = fraction du total", () => {
    const segs = donutSegments([75, 25], { cx: 50, cy: 50, rOuter: 50, rInner: 30 });
    expect(segs.length).toBe(2);
    expect(segs[0].share).toBeCloseTo(0.75, 5);
    expect(segs[1].share).toBeCloseTo(0.25, 5);
    expect(segs[0].d).toContain("A 50 50");
  });
  it("ignore les valeurs nulles / négatives", () => {
    const segs = donutSegments([100, 0, -5], { cx: 0, cy: 0, rOuter: 10, rInner: 6 });
    expect(segs.length).toBe(1);
  });
  it("renvoie [] si total nul", () => {
    expect(donutSegments([0, 0], { cx: 0, cy: 0, rOuter: 10, rInner: 6 })).toEqual([]);
  });
});
