import { describe, it, expect } from "vitest";
import { phraseImportVl } from "@/components/vl/ImporterVl";

describe("phrase après un import de VL", () => {
  it("un fonds, sans écart", () => {
    expect(phraseImportVl({ ecrits: [{ isin: "A", points: 1250, du: "2021-01-04", au: "2025-12-31" }], inconnus: 0, lignesIgnorees: 0 }))
      .toBe("1 250 valeurs liquidatives importées, du 04/01/2021 au 31/12/2025.");
  });
  it("plusieurs fonds, fonds inconnus et lignes illisibles", () => {
    const p = phraseImportVl({
      ecrits: [{ isin: "A", points: 1, du: "2025-01-02", au: "2025-01-02" }, { isin: "B", points: 1, du: "2024-06-03", au: "2025-02-03" }],
      inconnus: 1, lignesIgnorees: 3,
    });
    expect(p).toBe("2 valeurs liquidatives importées pour 2 fonds, du 03/06/2024 au 03/02/2025. 1 fonds absent de votre base ignoré. 3 lignes illisibles ignorées.");
  });
});
