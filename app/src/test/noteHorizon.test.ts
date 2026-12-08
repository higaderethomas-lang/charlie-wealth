import { describe, it, expect } from "vitest";
import { noteHorizonSansActions } from "@/lib/profileToConstraints";

describe("noteHorizonSansActions", () => {
  it("Prudent sur 3 ans, sans actions : l'horizon l'explique", () => {
    const n = noteHorizonSansActions({ risk: "prudent", horizonYears: 3, poidsActions: 0 });
    expect(n).toContain("horizon de 3 ans");
    expect(n).toContain("(10 %)");
    expect(n).not.toContain("—");
  });
  it("des actions dans le résultat : rien à expliquer", () => {
    expect(noteHorizonSansActions({ risk: "prudent", horizonYears: 3, poidsActions: 5 })).toBeNull();
  });
  it("horizon long ou absent : ce n'est pas l'horizon", () => {
    expect(noteHorizonSansActions({ risk: "prudent", horizonYears: 10, poidsActions: 0 })).toBeNull();
    expect(noteHorizonSansActions({ risk: "prudent", horizonYears: null, poidsActions: 0 })).toBeNull();
  });
  it("profil dont l'horizon court ne vide pas les actions : rien", () => {
    expect(noteHorizonSansActions({ risk: "equilibre", horizonYears: 3, poidsActions: 0 })).toBeNull();
  });
  it("classes choisies par le client : l'horizon ne s'applique pas", () => {
    expect(noteHorizonSansActions({ risk: "prudent", chosenClasses: ["obligations"], horizonYears: 3, poidsActions: 0 })).toBeNull();
  });
});
