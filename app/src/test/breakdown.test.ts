import { describe, it, expect } from "vitest";
import { normalizeBreakdown } from "../lib/breakdown";

// Ventilations secteurs/géo de la fiche fonds.
describe("normalizeBreakdown", () => {
  it("renvoie la tranche « Autre » en fin de liste, quel que soit son poids (F3)", () => {
    // Cas Vanguard World : « Autre » 39,4 % remontait en tête d'un tri par poids.
    const out = normalizeBreakdown([
      { label: "Autre", weight: 0.3938 },
      { label: "Technologie", weight: 0.264 },
      { label: "Services financiers", weight: 0.1417 },
      { label: "Industrie", weight: 0.1071 },
      { label: "Biens de consommation cycliques", weight: 0.0934 },
    ]);
    expect(out[0].label).toBe("Technologie");
    expect(out[out.length - 1].label).toBe("Autres");
    // La donnée n'est pas altérée : le résidu vaut toujours 39,4 %.
    expect(out[out.length - 1].weight).toBeCloseTo(0.3938, 4);
  });

  it("complète par « Autres » quand la source est tronquée et somme < 100 % (F5)", () => {
    // Cas géo justETF : US + Japon + Canada = 73 %, Europe absente.
    const out = normalizeBreakdown([
      { label: "États-Unis", weight: 0.6362 },
      { label: "Japon", weight: 0.0637 },
      { label: "Canada", weight: 0.0306 },
    ]);
    expect(out).toHaveLength(4);
    expect(out[out.length - 1].label).toBe("Autres");
    expect(out[out.length - 1].weight).toBeCloseTo(0.2695, 4);
    // La ventilation ferme désormais à 100 %.
    expect(out.reduce((s, x) => s + x.weight, 0)).toBeCloseTo(1, 4);
  });

  it("n'ajoute pas de résidu quand la ventilation est déjà complète", () => {
    const out = normalizeBreakdown([
      { label: "Actions", weight: 0.6 },
      { label: "Obligations", weight: 0.4 },
    ]);
    expect(out).toHaveLength(2);
    expect(out.some((x) => x.label === "Autres")).toBe(false);
  });

  it("fusionne un résidu déclaré et le reste non ventilé", () => {
    const out = normalizeBreakdown([
      { label: "Actions", weight: 0.5 },
      { label: "Autres", weight: 0.1 }, // déclaré
      // reste non ventilé : 0,4
    ]);
    const residual = out[out.length - 1];
    expect(residual.label).toBe("Autres");
    expect(residual.weight).toBeCloseTo(0.5, 4); // 0,1 déclaré + 0,4 de reste
  });

  it("laisse une liste vide inchangée", () => {
    expect(normalizeBreakdown([])).toEqual([]);
  });
});
