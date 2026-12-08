import { describe, it, expect } from "vitest";
import { arrondirPoids } from "@/lib/optimizer";

// Cas réel (portefeuille Prudent, 12/2026) : six poids arrondis un à un au
// dixième sommaient 100,1 %, et l'écran annonçait « Art. 8 : 100,1 % ».
describe("arrondirPoids", () => {
  it("rend des dixièmes de pour cent dont la somme fait exactement 100", () => {
    const w = [0.35, 0.23052, 0.16652, 0.14452, 0.07752, 0.03092];
    const s = w.reduce((a, b) => a + b, 0);
    const r = arrondirPoids(w.map((x) => x / s));
    expect(Math.round(r.reduce((a, b) => a + b, 0) * 10)).toBe(1000);
    r.forEach((x) => expect(Math.round(x * 10)).toBeCloseTo(x * 10, 9));
  });

  it("ne déplace aucun poids de plus d'un dixième", () => {
    const w = [1 / 3, 1 / 3, 1 / 3];
    const r = arrondirPoids(w);
    expect(r.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 9);
    r.forEach((x) => expect(Math.abs(x - 33.333)).toBeLessThanOrEqual(0.1));
  });

  it("laisse un poids nul à zéro", () => {
    expect(arrondirPoids([0.5, 0.5, 0])).toEqual([50, 50, 0]);
  });
});
