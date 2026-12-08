import { describe, it, expect } from "vitest";
import { phraseComplement } from "@/components/fund/CompleterDici";

describe("phrase après le dépôt d'un DICI", () => {
  it("accord et liste", () => {
    expect(phraseComplement(["SRI"])).toBe("SRI ajouté depuis le DICI.");
    expect(phraseComplement(["SRI", "frais d'entrée", "frais de sortie"])).toBe("SRI, frais d'entrée et frais de sortie ajoutés depuis le DICI.");
    expect(phraseComplement(["frais courants"])).toBe("Frais courants ajoutés depuis le DICI.");
    expect(phraseComplement(["date de création"])).toBe("Date de création ajoutée depuis le DICI.");
    expect(phraseComplement([])).toMatch(/déjà renseignées/);
  });
});
