import { describe, it, expect } from "vitest";
import { isProfileActive, horizonSriCap, EMPTY_PROFILE } from "../lib/clientProfile";

// Garanties du profil client : activité du profil et plafond SRI par horizon.
// L'échelle risque→SRI du produit est unique : celle du moteur (`RISK_MAX_SRI`,
// équilibré = 4).

// Régression : un profil ne portant QUE les assureurs du cabinet doit être considéré
// actif (pastille « Profil actif » + application du filtre de référencement), même
// sans aucun critère client renseigné.
describe("isProfileActive — assureurs du cabinet", () => {
  it("est actif si seuls des assureurs sont sélectionnés", () => {
    expect(isProfileActive({ ...EMPTY_PROFILE, insurers: ["Suravenir"] })).toBe(true);
  });

  it("reste inactif pour un profil entièrement vide", () => {
    expect(isProfileActive(EMPTY_PROFILE)).toBe(false);
  });
});

// Plafond de SRI de CAPACITÉ : distinct de la tolérance (le profil de risque).
// Un horizon court limite ce qu'on peut supporter, quelle que soit l'appétence.
// Seule échelle risque→SRI qui subsiste avec celle du moteur.
describe("horizonSriCap — la capacité, pas l'appétence", () => {
  it("plafonne d'autant plus que l'horizon est court", () => {
    expect(horizonSriCap(2)).toBe(2);
    expect(horizonSriCap(5)).toBe(4);
    expect(horizonSriCap(10)).toBe(6);
  });

  it("ne plafonne plus au-delà de dix ans", () => {
    expect(horizonSriCap(11)).toBeNull();
    expect(horizonSriCap(25)).toBeNull();
  });
});
