import { describe, it, expect } from "vitest";
import { projectWithContributions } from "@/lib/projection";

// Une seule formule pour l'écran, les extras et le deck : la projection
// affichée est la projection exportée. Capitalisation MENSUELLE au taux
// équivalent ; versements en fin de mois (convention prudente).

const rm = (r: number) => Math.pow(1 + r, 1 / 12) - 1;

describe("projectWithContributions", () => {
  it("capital seul à t0 : capitalisation composée classique", () => {
    // Le taux mensuel équivalent redonne exactement (1+r)^années.
    expect(projectWithContributions(100_000, 0, 0.05, 10)).toBeCloseTo(100_000 * 1.05 ** 10, 6);
  });

  it("versements mensuels seuls : annuités de fin de mois", () => {
    const m = rm(0.05);
    const attendu = 500 * ((Math.pow(1 + m, 120) - 1) / m);
    expect(projectWithContributions(0, 500, 0.05, 10)).toBeCloseTo(attendu, 6);
  });

  it("capital + mensualités : la somme des deux composantes", () => {
    const m = rm(0.05);
    const capital = 100_000 * 1.05 ** 10;
    const annuites = 500 * ((Math.pow(1 + m, 120) - 1) / m);
    expect(projectWithContributions(100_000, 500, 0.05, 10)).toBeCloseTo(capital + annuites, 6);
  });

  it("étalement : N tranches en fin de mois, somme brute inchangée, capitalisation moindre", () => {
    const m = rm(0.05);
    // 100 000 € en 10 tranches de 10 000 €, fin des mois 1 à 10, horizon 10 ans.
    const attendu = 10_000 * Math.pow(1 + m, 110) * ((Math.pow(1 + m, 10) - 1) / m);
    const etale = projectWithContributions(100_000, 0, 0.05, 10, 10);
    expect(etale).toBeCloseTo(attendu, 5);
    // Étaler retarde la mise au travail du capital : projection strictement
    // inférieure au versement en une fois, mais du même ordre.
    const dUnCoup = projectWithContributions(100_000, 0, 0.05, 10);
    expect(etale).toBeLessThan(dUnCoup);
    expect(etale).toBeGreaterThan(dUnCoup * 0.95);
  });

  it("étalement borné par l'horizon, étalement de 1 mois ≈ versement à t0", () => {
    // 240 mois demandés sur un horizon de 12 mois : borné à 12.
    const borne = projectWithContributions(12_000, 0, 0.05, 1, 240);
    const douze = projectWithContributions(12_000, 0, 0.05, 1, 12);
    expect(borne).toBeCloseTo(douze, 9);
    // N ≤ 1 : pas d'étalement, le capital part à t0.
    expect(projectWithContributions(100_000, 0, 0.05, 10, 1)).toBeCloseTo(
      projectWithContributions(100_000, 0, 0.05, 10),
      9,
    );
  });

  it("rendement nul : somme simple, sans division par zéro", () => {
    expect(projectWithContributions(10_000, 100, 0, 5)).toBeCloseTo(10_000 + 100 * 60, 9);
    expect(projectWithContributions(10_000, 100, 0, 5, 6)).toBeCloseTo(10_000 + 100 * 60, 9);
  });

  it("bornes : années et montants négatifs neutralisés", () => {
    expect(projectWithContributions(10_000, 0, 0.05, 0)).toBeCloseTo(10_000, 9);
    expect(projectWithContributions(-5, -10, 0.05, 10)).toBe(0);
  });
});
