import { describe, it, expect } from "vitest";
import { sourceParDefaut } from "@/components/reglages/ApercuDepot";

describe("champ ajouté à la main dans l'aperçu", () => {
  it("nature par défaut selon le champ", () => {
    expect(sourceParDefaut("ongoing_charges")).toBe("pourcent");
    expect(sourceParDefaut("performance_3y")).toBe("pourcent");
    expect(sourceParDefaut("sharpe_1y")).toBe("nombre");
    expect(sourceParDefaut("sri")).toBe("entier");
    expect(sourceParDefaut("pea_eligible")).toBe("booleen");
    expect(sourceParDefaut("name")).toBe("texte");
  });
});
