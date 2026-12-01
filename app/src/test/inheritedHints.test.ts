import { describe, it, expect } from "vitest";
import { inheritedHints } from "@/components/portfolio/PortfolioSpecForm";
import { EMPTY_SPEC, type PortfolioSpec } from "@/lib/portfolioSpec";

// L'héritage profil → portefeuille ne doit pas s'appliquer en silence : une
// préférence posée des semaines plus tôt (une contrainte Art. 8, par exemple)
// filtrerait l'univers sans qu'aucun écran ne la montre. Ces indices disent au
// conseiller ce que le moteur recevra VRAIMENT quand un champ est vide.

const vide: PortfolioSpec = { ...EMPTY_SPEC };

describe("inheritedHints", () => {
  it("affiche la durabilité héritée quand le champ portefeuille est vide", () => {
    const h = inheritedHints(vide, { esg: "art8" });
    expect(h.esg).toBe("Art. 8+");
  });

  it("un champ posé sur le portefeuille masque l'héritage (il prime)", () => {
    const h = inheritedHints({ ...vide, esg: "indifferent" }, { esg: "art8" });
    expect(h.esg).toBeUndefined();
  });

  it("« indifférent » côté profil n'est pas une contrainte : aucun indice", () => {
    expect(inheritedHints(vide, { esg: "indifferent" }).esg).toBeUndefined();
  });

  it("traduit frais, exclusions, style et zones en libellés lisibles", () => {
    const h = inheritedHints(vide, {
      terMax: 0.5,
      exclusions: ["tabac", "armes"],
      management: "passif",
      geographies: ["monde", "emergents"],
    });
    expect(h.terMax).toBe("0,5 %");
    expect(h.exclusions).toBe("Tabac, Armes");
    expect(h.styles).toBe("Indicielle (ETF)");
    expect(h.geo).toContain("Monde");
    expect(h.geo).toContain("mergents");
  });

  it("sans profil ou sans valeur héritée : aucun indice", () => {
    expect(inheritedHints(vide)).toEqual({});
    expect(inheritedHints(vide, { exclusions: [], geographies: [] })).toEqual({});
  });
});
