import { describe, it, expect } from "vitest";
import { libelleUnivers } from "@/lib/portfolioSpec";

describe("libelleUnivers : le nom du périmètre sur le document remis au client", () => {
  it("un contrat : son nom et son assureur", () => {
    expect(libelleUnivers(["ACM Vie::PER Assurance Retraite"], [])).toBe("PER Assurance Retraite (ACM Vie)");
  });
  it("plusieurs contrats, assureurs, ou rien", () => {
    expect(libelleUnivers(["A::X", "B::Y"], [])).toBe("2 contrats");
    expect(libelleUnivers([], ["Generali"])).toBe("Generali");
    expect(libelleUnivers([], ["A", "B"])).toBe("2 assureurs");
    expect(libelleUnivers([], [])).toBe("Univers libre");
  });
});
