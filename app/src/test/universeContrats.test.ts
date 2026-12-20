import { describe, it, expect } from "vitest";
import { aplatirContrats } from "@/components/portfolio/UniversePicker";

describe("aplatirContrats : chaque contrat se choisit, variantes comprises", () => {
  it("ajoute les variantes d'un groupe sous leur propre clé, avec le même nombre de fonds", () => {
    const r = aplatirContrats([
      {
        key: "Acme Vie::Options Vie",
        company: "Acme Vie",
        contract: "Options Vie",
        funds: 120,
        variants: [{ contract: "PER Assurance Retraite", key: "Acme Vie::PER Assurance Retraite" }],
      },
      { key: "Beta::Solo", company: "Beta", contract: "Solo", funds: 10 },
    ]);
    expect(r.map((c) => c.key)).toEqual([
      "Acme Vie::Options Vie",
      "Acme Vie::PER Assurance Retraite",
      "Beta::Solo",
    ]);
    expect(r[1]).toMatchObject({ company: "Acme Vie", contract: "PER Assurance Retraite", funds: 120 });
  });
  it("n'ajoute pas deux fois une clé", () => {
    const r = aplatirContrats([
      { key: "A::X", company: "A", contract: "X", variants: [{ contract: "X", key: "A::X" }] },
    ]);
    expect(r).toHaveLength(1);
  });
});
