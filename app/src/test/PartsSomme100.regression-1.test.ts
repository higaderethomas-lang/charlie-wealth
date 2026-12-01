import { describe, it, expect } from "vitest";

// La décomposition de la rémunération cabinet ne doit pas afficher
// 87 % + 10 % + 4 % = 101 % sous un même total (26 754 € + 3 000 € + 1 088 € =
// 30 842 €). Arrondir chaque part dans son coin donne trois nombres justes qui, mis
// côte à côte, se contredisent, sur un écran dont tout l'objet est de rendre les
// frais lisibles.
//
// Méthode du plus fort reste : parties entières, puis les points manquants aux
// plus grosses décimales. La somme vaut 100 par construction.

import { sharesTo100 } from "@/lib/format";

describe("répartition en pourcentages entiers", () => {
  it("somme à 100 sur le cas qui affichait 101", () => {
    const p = sharesTo100([26_754, 3_000, 1_088]);
    expect(p.reduce((a, b) => a + b, 0)).toBe(100);
    expect(p).toEqual([87, 10, 3]);
  });

  it("somme à 100 sur un cas qui affichait 99", () => {
    // Trois tiers : 33,33 chacun. Arrondis séparément → 33+33+33 = 99.
    const p = sharesTo100([1, 1, 1]);
    expect(p.reduce((a, b) => a + b, 0)).toBe(100);
    expect(p).toEqual([34, 33, 33]);
  });

  it("somme à 100 sur des jeux quelconques", () => {
    const jeux = [
      [1, 2, 3, 4, 5, 6, 7],
      [0.1, 0.2, 0.7],
      [999_999, 1],
      [5, 5, 5, 5, 5, 5],
      [12_345, 67, 890, 4_321],
    ];
    for (const j of jeux) {
      expect(sharesTo100(j).reduce((a, b) => a + b, 0)).toBe(100);
    }
  });

  it("donne le point manquant à la plus grosse décimale, pas au premier venu", () => {
    // 16,67 / 33,33 / 50,00 → entiers 16/33/50 = 99, le point va au 16,67.
    expect(sharesTo100([1, 2, 3])).toEqual([17, 33, 50]);
  });

  it("rend des zéros sur un total nul plutôt que des NaN", () => {
    expect(sharesTo100([0, 0, 0])).toEqual([0, 0, 0]);
    expect(sharesTo100([])).toEqual([]);
  });

  it("rend 100 sur une part unique", () => {
    expect(sharesTo100([42])).toEqual([100]);
  });
});
