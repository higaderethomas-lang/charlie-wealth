import { describe, it, expect } from "vitest";
import { estFondsEurosContrat, fondsEurosDesContrats, idFondsEuros } from "@/lib/fondsEurosContrat";

const T = (o: Record<string, unknown>) => ({
  key: "ACM Vie::Options Vie",
  fonds_euros_nom: "Euro Plus",
  fonds_euros_taux_pct: 2.5,
  fonds_euros_annee: 2025,
  confidence: "curated",
  as_of: "2026-01-01",
  ...o,
});

describe("fonds euros du contrat, d'après ses conditions", () => {
  it("une ligne par contrat choisi, avec son nom, son taux servi et la classe fonds euros", () => {
    const [f] = fondsEurosDesContrats([T({})], ["ACM Vie::Options Vie"]);
    expect(f).toMatchObject({
      isin: idFondsEuros("ACM Vie::Options Vie"),
      name: "Euro Plus (ACM Vie)",
      product_type: "fonds_euros",
      asset_class_broad: "fonds_euros",
      category_normalized: "Fonds Euros",
      performance_1y: 2.5,
      volatility_3y: 1,
      currency: "EUR",
    });
    // 3 ans cumulés au taux servi : 1,025³ - 1.
    expect(f.performance_3y).toBeCloseTo(7.69, 2);
    expect(estFondsEurosContrat(f.isin)).toBe(true);
    expect(estFondsEurosContrat("FR0010135103")).toBe(false);
  });
  it("identifiant stable, distinct par contrat, accepté là où passent les ISIN", () => {
    const a = idFondsEuros("ACM Vie::Options Vie");
    expect(a).toBe(idFondsEuros("ACM Vie::Options Vie"));
    expect(a).not.toBe(idFondsEuros("ACM Vie::PER Assurance Retraite"));
    expect(a).toMatch(/^[A-Z0-9][A-Z0-9_]{1,29}$/);
  });
  it("garde les conditions les plus sûres puis les plus récentes ; sans taux, rien", () => {
    const r = fondsEurosDesContrats(
      [
        T({ fonds_euros_taux_pct: 2.0, confidence: "estimated", as_of: "2026-06-01" }),
        T({ fonds_euros_taux_pct: 2.8, confidence: "scraped", as_of: "2025-01-01" }),
        T({ key: "B::Sans taux", fonds_euros_taux_pct: null }),
      ],
      ["ACM Vie::Options Vie", "B::Sans taux", "C::Inconnu"],
    );
    expect(r).toHaveLength(1);
    expect(r[0].performance_1y).toBe(2.8);
  });
  it("sans nom connu : « Fonds euros » et l'assureur", () => {
    expect(fondsEurosDesContrats([T({ fonds_euros_nom: null })], ["ACM Vie::Options Vie"])[0].name).toBe(
      "Fonds euros (ACM Vie)",
    );
  });
});
