import { describe, it, expect } from "vitest";
import { insecables } from "@/lib/format";
import { deEnveloppe } from "@/lib/insurer-envelope";
import {
  EXEMPLES_RECHERCHE, EXEMPLES_PORTEFEUILLE, EXEMPLES_SIMULATEURS, EXEMPLES_FRAIS, EXEMPLES_PARTENAIRES,
} from "@/lib/promptExamples";

// Regression: QA Charlie Wealth du 24/11/2026.

describe("insecables", () => {
  it("lie les milliers, les unités et la ponctuation double à ce qui les précède", () => {
    expect(insecables("Mon client verse 5 000 € sur son PER, TMI 41 %. Combien ?")).toBe(
      "Mon client verse 5 000 € sur son PER, TMI 41 %. Combien ?",
    );
    expect(insecables("300 k€ ou 2 M€ ; reste : 1 Md€ !")).toBe(
      "300 k€ ou 2 M€ ; reste : 1 Md€ !",
    );
  });

  it("ne touche ni aux nombres voisins qui ne sont pas des milliers, ni aux mots", () => {
    expect(insecables("Sur 10 ans, 100 % en UC, 2 enfants")).toBe("Sur 10 ans, 100 % en UC, 2 enfants");
    expect(insecables("Un ETF monde capitalisant")).toBe("Un ETF monde capitalisant");
  });

  it("ne laisse plus aucune espace ordinaire avant % € ? ! ; : dans les exemples affichés", () => {
    const tous = [
      ...EXEMPLES_RECHERCHE, ...EXEMPLES_PORTEFEUILLE, ...EXEMPLES_SIMULATEURS, ...EXEMPLES_FRAIS, ...EXEMPLES_PARTENAIRES,
    ];
    for (const ex of tous) {
      expect(insecables(ex), ex).not.toMatch(/ [%€?!;:]| (?:k|M|Md)€|\d \d{3}(?!\d)/);
    }
  });
});

describe("deEnveloppe", () => {
  it("élide devant une voyelle : « d'assurance vie », jamais « de assurance vie »", () => {
    expect(deEnveloppe("av")).toBe("d'assurance vie");
    expect(deEnveloppe("capi")).toBe("de capitalisation");
    expect(deEnveloppe("per")).toBe("de PER");
    expect(deEnveloppe("pea")).toBe("de PEA");
  });
});
