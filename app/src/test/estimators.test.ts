import { describe, it, expect } from "vitest";
import {
  shrinkCorrelation,
  drawdownPenalty,
  aumBonus,
  CORR_OBSERVED_WEIGHT,
  DD_PENALTY_THRESHOLD,
  DD_PENALTY_SLOPE,
  AUM_BONUS_MAX,
} from "@/lib/estimators";

// Estimateurs robustes complémentaires : shrinkage des
// corrélations vers les priors de classe et pénalité de drawdown à la sélection.
// (Le shrinkage des μ et les planchers de σ vivent dans portfolioQuality.)

describe("shrinkCorrelation", () => {
  it("mélange observation et prior selon CORR_OBSERVED_WEIGHT", () => {
    const rho = shrinkCorrelation(0.2, 0.75);
    expect(rho).toBeCloseTo(CORR_OBSERVED_WEIGHT * 0.2 + (1 - CORR_OBSERVED_WEIGHT) * 0.75, 12);
  });
  it("sans observation (null) : prior plein — comportement historique inchangé", () => {
    expect(shrinkCorrelation(null, 0.35)).toBeCloseTo(0.35, 12);
  });
  it("une corrélation observée nulle entre deux fonds actions ne passe plus pour de la diversification parfaite", () => {
    // ρ_obs = 0 sur 3 ans de données bruitées entre deux fonds actions : le
    // prior (0.75) tire vers le comportement de crise.
    expect(shrinkCorrelation(0, 0.75)).toBeGreaterThan(0.2);
  });
  it("observation = prior → identité (point fixe)", () => {
    expect(shrinkCorrelation(0.5, 0.5)).toBeCloseTo(0.5, 12);
  });
});

describe("aumBonus — préférence flagship (log, plafonné)", () => {
  it("barème : 100 M€ → 0 ; 1 Md€ → mi-bonus ; ≥ 10 Md€ → bonus max", () => {
    expect(aumBonus(100_000_000)).toBe(0);
    expect(aumBonus(1_000_000_000)).toBeCloseTo(AUM_BONUS_MAX / 2, 12);
    expect(aumBonus(10_000_000_000)).toBeCloseTo(AUM_BONUS_MAX, 12);
    // Plafonné : un mastodonte de 100 Md€ ne gagne pas plus que 10 Md€.
    expect(aumBonus(100_000_000_000)).toBeCloseTo(AUM_BONUS_MAX, 12);
  });
  it("sous le plancher ou inconnu : 0 (ni bonus ni pénalité)", () => {
    expect(aumBonus(50_000_000)).toBe(0);
    expect(aumBonus(null)).toBe(0);
    expect(aumBonus(undefined)).toBe(0);
  });
  it("reste un DÉPARTAGE : le bonus max = l'ordre du bonus frais, pas plus", () => {
    expect(AUM_BONUS_MAX).toBeLessThanOrEqual(0.15);
  });
});

describe("drawdownPenalty", () => {
  it("nulle sous le seuil de perte « normale » et pour l'inconnu", () => {
    expect(drawdownPenalty(null)).toBe(0);
    expect(drawdownPenalty(undefined)).toBe(0);
    expect(drawdownPenalty(0.05)).toBe(0);
    expect(drawdownPenalty(DD_PENALTY_THRESHOLD)).toBe(0);
  });
  it("linéaire au-delà du seuil (pente DD_PENALTY_SLOPE)", () => {
    expect(drawdownPenalty(0.4)).toBeCloseTo(DD_PENALTY_SLOPE * (0.4 - DD_PENALTY_THRESHOLD), 12);
  });
  it("accepte la fraction SIGNÉE de FundInput.maxDrawdown (|-35 %| = 35 %)", () => {
    expect(drawdownPenalty(-0.35)).toBeCloseTo(drawdownPenalty(0.35), 12);
  });
  it("reste douce : −40 % coûte ~0,15 point de score (l'ordre du bonus frais)", () => {
    expect(drawdownPenalty(0.4)).toBeGreaterThan(0.1);
    expect(drawdownPenalty(0.4)).toBeLessThan(0.2);
  });
});
