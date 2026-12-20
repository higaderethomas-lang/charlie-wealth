import { describe, it, expect } from "vitest";
import { normaliserNom } from "@/lib/gamme/noms";

describe("normaliserNom", () => {
  it("ignore la casse, les espaces et la ponctuation", () => {
    expect(normaliserNom("Swiss Life ")).toBe(normaliserNom("swisslife"));
    expect(normaliserNom("Linxea-Spirit 2")).toBe(normaliserNom("linxea spirit2"));
  });
  it("ignore les accents", () => {
    expect(normaliserNom("Générali")).toBe(normaliserNom("GENERALI"));
  });
  it("distingue deux noms différents", () => {
    expect(normaliserNom("Spirica")).not.toBe(normaliserNom("Suravenir"));
  });
});
