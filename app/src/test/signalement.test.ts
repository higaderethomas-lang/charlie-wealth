import { describe, it, expect } from "vitest";
import { lienSignalement } from "@/lib/signalement";

describe("lienSignalement", () => {
  it("fiche du dépôt du club, version et écran pré-remplis", () => {
    const u = new URL(lienSignalement({ version: "8d8d976", ecran: "/portefeuille" }));
    expect(u.origin + u.pathname).toBe("https://github.com/higaderethomas-lang/charlie-wealth/issues/new");
    expect(u.searchParams.get("template")).toBe("probleme.yml");
    expect(u.searchParams.get("version")).toBe("8d8d976");
    expect(u.searchParams.get("ecran")).toBe("/portefeuille");
  });
  it("sans contexte : la fiche seule", () => {
    expect(new URL(lienSignalement()).searchParams.has("version")).toBe(false);
  });
});
