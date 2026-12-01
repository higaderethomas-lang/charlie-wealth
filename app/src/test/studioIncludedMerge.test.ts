import { describe, it, expect } from "vitest";
import { mergeIncluded } from "@/components/portfolio/PortfolioStudioContext";

// Régression : arriver du screener avec une sélection (?isins=) pendant qu'un
// portefeuille traînait en cache faisait disparaître la sélection. La page pose
// les supports imposés avant que le contexte ne restaure son instantané — les
// effets d'un enfant s'exécutent avant ceux de son parent — et la restauration
// les écrasait en silence.
describe("mergeIncluded", () => {
  const A = { isin: "IE00B4L5Y983", name: "iShares Core MSCI World" };
  const B = { isin: "FR0010315770", name: "Amundi Euro Corporate" };
  const C = { isin: "LU0996182563", name: "Pictet Water" };

  it("garde les supports du lien entrant quand le cache est vide", () => {
    expect(mergeIncluded([], [A, B])).toEqual([A, B]);
  });

  it("garde ceux du cache quand aucun lien n'en apporte", () => {
    expect(mergeIncluded([A], [])).toEqual([A]);
  });

  it("ajoute l'import derrière le cache, sans doublon", () => {
    expect(mergeIncluded([A, B], [B, C])).toEqual([A, B, C]);
  });

  it("laisse au cache le nom d'un support qu'il connaissait déjà", () => {
    const merged = mergeIncluded([A], [{ isin: A.isin, name: "IE00B4L5Y983" }]);
    expect(merged).toEqual([A]);
  });
});
