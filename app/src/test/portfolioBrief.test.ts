import { describe, it, expect } from "vitest";
import {
  buildBriefSystemPrompt,
  isBriefEmpty,
  sanitizePortfolioBrief,
} from "@/lib/portfolioBrief";

describe("buildBriefSystemPrompt", () => {
  it("demande les deux moitiés du dossier, séparées", () => {
    const p = buildBriefSystemPrompt();
    expect(p).toContain('"profile"');
    expect(p).toContain('"portfolio"');
    // Les vocabulaires exacts doivent voyager avec le prompt, sinon le modèle
    // invente ses propres valeurs et tout se fait écarter à la validation.
    expect(p).toContain("risk_profile");
    expect(p).toContain("classTargets");
    expect(p).toContain("fonds_euros");
  });
});

describe("sanitizePortfolioBrief", () => {
  it("range chaque moitié dans son bloc", () => {
    const b = sanitizePortfolioBrief({
      profile: { age: 52, risk_profile: "prudent", horizon_years: 10 },
      portfolio: { maxAssets: 6, exclusions: ["fossiles"], insurers: ["Generali"] },
    });
    expect(b.profile.age).toBe(52);
    expect(b.profile.risk_profile).toBe("prudent");
    expect(b.portfolio.maxAssets).toBe(6);
    expect(b.portfolio.exclusions).toEqual(["fossiles"]);
    expect(b.portfolio.insurers).toEqual(["Generali"]);
  });

  it("écarte les valeurs hors vocabulaire des deux côtés", () => {
    const b = sanitizePortfolioBrief({
      profile: { risk_profile: "turbo", age: 900 },
      portfolio: { method: "magique", sriMax: 12 },
    });
    expect(b.profile).toEqual({});
    expect(b.portfolio).toEqual({});
  });

  it("accepte une demande qui ne parle que du portefeuille", () => {
    const b = sanitizePortfolioBrief({ portfolio: { classTargets: { actions: 70 } } });
    expect(b.profile).toEqual({});
    expect(b.portfolio.classTargets).toEqual({ actions: 70 });
    expect(isBriefEmpty(b)).toBe(false);
  });

  it("accepte une demande qui ne parle que du client", () => {
    const b = sanitizePortfolioBrief({ profile: { objectif: "retraite" } });
    expect(b.profile.objectif).toBe("retraite");
    expect(b.portfolio).toEqual({});
    expect(isBriefEmpty(b)).toBe(false);
  });

  it("ne lève jamais sur une réponse illisible", () => {
    expect(sanitizePortfolioBrief(null)).toEqual({ profile: {}, portfolio: {} });
    expect(sanitizePortfolioBrief("bonjour")).toEqual({ profile: {}, portfolio: {} });
    expect(isBriefEmpty(sanitizePortfolioBrief({}))).toBe(true);
  });
});
