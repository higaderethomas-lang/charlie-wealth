import { describe, it, expect } from "vitest";
import { perimetreParDefaut } from "@/lib/gamme/perimetre";

const vide = { insurers: [] as string[], contracts: [] as string[] };

describe("perimetreParDefaut : de quoi le portefeuille est fait quand rien n'est choisi", () => {
  it("un contrat choisi l'emporte", () => {
    expect(perimetreParDefaut({ insurers: [], contracts: ["A::X"] }, vide, ["B::Y"])).toEqual({
      insurers: [],
      contracts: ["A::X"],
      origine: "choix",
    });
  });
  it("rien de choisi : la gamme du cabinet", () => {
    expect(perimetreParDefaut(vide, vide, ["B::Y", "C::Z"])).toEqual({
      insurers: [],
      contracts: ["B::Y", "C::Z"],
      origine: "gamme",
    });
  });
  it("l'ancien réglage « Mon cabinet », s'il existe, garde la main sur la gamme", () => {
    expect(perimetreParDefaut(vide, { insurers: ["Acme"], contracts: [] }, ["B::Y"])).toEqual({
      insurers: ["Acme"],
      contracts: [],
      origine: "cabinet",
    });
  });
  it("ni choix ni gamme : toute la base", () => {
    expect(perimetreParDefaut(vide, vide, [])).toEqual({ insurers: [], contracts: [], origine: "base" });
  });
});
