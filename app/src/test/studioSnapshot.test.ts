import { describe, it, expect } from "vitest";
import {
  serializeSnapshot,
  parseSnapshot,
  STUDIO_SNAPSHOT_VERSION,
  type StudioSnapshot,
} from "@/lib/studioSnapshot";
import { EMPTY_SPEC } from "@/lib/portfolioSpec";

// Instantané minimal mais complet : un résultat + une présentation suffisent à
// la restitution ; le reste porte les réglages.
function makeSnapshot(): StudioSnapshot {
  return {
    result: { lines: [{ isin: "FR0000000000", name: "Fonds Test", weight: 100 }] } as unknown as StudioSnapshot["result"],
    presentation: { headline: { profileLabel: "Équilibré" } } as unknown as StudioSnapshot["presentation"],
    presOpts: null,
    corr: null,
    source: "api",
    summary: "Profil Équilibré",
    amountEur: 100000,
    horizon: 10,
    simWeights: null,
    pockets: {},
    aiReview: null,
    profile: {} as unknown as StudioSnapshot["profile"],
    spec: { ...EMPTY_SPEC, insurers: ["Generali"], contracts: ["Generali::Himalia"], maxAssets: 6 },
    brief: "Client prudent, 300 k€ sur 10 ans.",
    excluded: [],
    included: [],
    advisor: "",
    aiVerify: true,
  };
}

describe("studioSnapshot", () => {
  it("fait un aller-retour fidèle (serialize → parse)", () => {
    const snap = makeSnapshot();
    const restored = parseSnapshot(serializeSnapshot(snap));
    expect(restored).not.toBeNull();
    expect(restored!.amountEur).toBe(100000);
    expect(restored!.horizon).toBe(10);
    expect(restored!.source).toBe("api");
    expect(restored!.result.lines[0].isin).toBe("FR0000000000");
  });

  it("renvoie null pour une entrée absente (null)", () => {
    expect(parseSnapshot(null)).toBeNull();
  });

  it("renvoie null pour un JSON illisible", () => {
    expect(parseSnapshot("{pas du json")).toBeNull();
  });

  it("renvoie null quand la version ne correspond pas", () => {
    const raw = JSON.stringify({ ...makeSnapshot(), v: STUDIO_SNAPSHOT_VERSION + 1 });
    expect(parseSnapshot(raw)).toBeNull();
  });

  it("renvoie null quand le résultat est absent (rien à restituer)", () => {
    const { result: _drop, ...rest } = makeSnapshot();
    void _drop;
    const raw = JSON.stringify({ v: STUDIO_SNAPSHOT_VERSION, ...rest });
    expect(parseSnapshot(raw)).toBeNull();
  });

  it("ne conserve pas le champ de version dans l'objet restitué", () => {
    const restored = parseSnapshot(serializeSnapshot(makeSnapshot())) as unknown as Record<string, unknown>;
    expect(restored.v).toBeUndefined();
  });

  // Un instantané écrit avant l'ajout d'un champ au profil n'en a pas. Les vues
  // comptent sur la forme complète (le type ne les rend pas optionnels) : un
  // tableau absent y planterait un `.map` / `.reduce` à l'affichage.
  it("complète un profil incomplet des valeurs vides", () => {
    const restored = parseSnapshot(serializeSnapshot(makeSnapshot()));
    expect(restored!.profile.goals).toEqual([]);
    expect(restored!.profile.envelopes).toEqual([]);
    expect(restored!.profile.exclusions).toEqual([]);
    expect(restored!.profile.esg).toBe("indifferent");
  });

  it("préserve les réglages du portefeuille et la demande", () => {
    const restored = parseSnapshot(serializeSnapshot(makeSnapshot()));
    expect(restored!.spec.contracts).toEqual(["Generali::Himalia"]);
    expect(restored!.spec.maxAssets).toBe(6);
    expect(restored!.brief).toContain("300 k€");
  });

  it("complète des réglages incomplets des valeurs par défaut", () => {
    const { spec: _drop, brief: _drop2, ...rest } = makeSnapshot();
    void _drop;
    void _drop2;
    const raw = JSON.stringify({ v: STUDIO_SNAPSHOT_VERSION, ...rest });
    const restored = parseSnapshot(raw);
    expect(restored!.spec).toEqual(EMPTY_SPEC);
    expect(restored!.brief).toBe("");
  });

  it("préserve ce que le profil enregistré contient", () => {
    const snap = makeSnapshot();
    snap.profile = {
      ...snap.profile,
      amount_eur: 250_000,
      horizon_years: 12,
      goals: [{ id: "g1", label: "Retraite", target_eur: 500_000, horizon_years: 20, initial_eur: null, monthly_eur: 400, priority: "important" }],
    };
    const restored = parseSnapshot(serializeSnapshot(snap));
    expect(restored!.profile.amount_eur).toBe(250_000);
    expect(restored!.profile.horizon_years).toBe(12);
    expect(restored!.profile.goals).toHaveLength(1);
    expect(restored!.profile.goals[0].monthly_eur).toBe(400);
  });
});
