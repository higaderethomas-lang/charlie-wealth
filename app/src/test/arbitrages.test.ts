import { describe, it, expect } from "vitest";
import { arbitrages, seuilMouvement } from "@/lib/arbitrages";

describe("arbitrages vers le portefeuille proposé", () => {
  const detenus = [
    { isin: "A", name: "Fonds A", amount: 60_000 },
    { isin: "B", name: "Fonds B", amount: 30_000 },
    { isin: "C", name: "Fonds C", amount: 10_000 },
  ];

  it("vendre, réduire, renforcer, acheter, dans cet ordre ; ventes = achats", () => {
    const r = arbitrages(detenus, [
      { isin: "A", name: "Fonds A", weight: 40 },
      { isin: "C", name: "Fonds C", weight: 30 },
      { isin: "D", name: "Fonds D", weight: 30 },
    ]);
    expect(r.total).toBe(100_000);
    expect(r.lignes.map((l) => [l.isin, l.sens, l.mouvement])).toEqual([
      ["B", "vendre", -30_000],
      ["A", "reduire", -20_000],
      ["C", "renforcer", 20_000],
      ["D", "acheter", 30_000],
    ]);
    expect(r.ventes).toBe(50_000);
    expect(r.achats).toBe(50_000);
  });

  it("petit écart : conservé, sans mouvement", () => {
    const r = arbitrages(detenus, [
      { isin: "A", name: "Fonds A", weight: 60.2 },
      { isin: "B", name: "Fonds B", weight: 29.8 },
      { isin: "C", name: "Fonds C", weight: 10 },
    ]);
    expect(r.lignes.every((l) => l.sens === "conserver" && l.mouvement === 0)).toBe(true);
  });

  it("poids proposés qui ne font pas 100 % : renormalisés", () => {
    const r = arbitrages([{ isin: "A", name: "A", amount: 1000 }], [
      { isin: "A", name: "A", weight: 49.95 },
      { isin: "B", name: "B", weight: 49.95 },
    ]);
    expect(r.lignes.find((l) => l.isin === "B")?.cible).toBe(500);
  });

  it("aucune proposition : tout est à vendre ; aucun détenu : rien", () => {
    expect(arbitrages(detenus, []).lignes.every((l) => l.sens === "vendre")).toBe(true);
    expect(arbitrages([], [{ isin: "A", name: "A", weight: 100 }]).lignes).toEqual([
      { isin: "A", nom: "A", actuel: 0, cible: 0, mouvement: 0, sens: "conserver" },
    ]);
  });

  it("seuil : 50 € ou 0,5 % de l'encours", () => {
    expect(seuilMouvement(1000)).toBe(50);
    expect(seuilMouvement(100_000)).toBe(500);
  });
});
