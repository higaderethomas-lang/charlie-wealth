import { describe, it, expect } from "vitest";
import { isProfileActive, EMPTY_PROFILE } from "../lib/clientProfile";

// La recherche ne lit pas le profil client : seul `isProfileActive` est vérifié ici.

describe("isProfileActive — nouveaux critères", () => {
  it("est actif dès qu'un nouveau critère est renseigné", () => {
    expect(isProfileActive({ ...EMPTY_PROFILE, income_need: "ponctuel" })).toBe(true);
    expect(isProfileActive({ ...EMPTY_PROFILE, reaction_baisse: "conserver" })).toBe(true);
    expect(isProfileActive({ ...EMPTY_PROFILE, geographies: ["monde"] })).toBe(true);
    expect(isProfileActive({ ...EMPTY_PROFILE, versements: "mensuel" })).toBe(true);
  });

  it("reste inactif pour un profil vide", () => {
    expect(isProfileActive(EMPTY_PROFILE)).toBe(false);
  });
});
