import { describe, it, expect } from "vitest";
import { withQuery } from "@/lib/legacyRedirect";

// Les routes déplacées (atelier Portefeuille, analyse devenue simulateur) gardent
// derrière elles des liens profonds qui transportent du contexte. Perdre la
// requête en chemin ouvrirait la page d'arrivée vide, sans le dire.
describe("withQuery", () => {
  it("rend le chemin nu quand il n'y a pas de requête", () => {
    expect(withQuery("/portefeuille", {})).toBe("/portefeuille");
  });

  it("conserve les paramètres du lien profond", () => {
    const url = withQuery("/simulateurs/analyse-portefeuille", {
      isins: "FR0010315770,IE00B4L5Y983",
      weights: "60,40",
      montant: "250000",
    });
    expect(url).toBe(
      "/simulateurs/analyse-portefeuille?isins=FR0010315770%2CIE00B4L5Y983&weights=60%2C40&montant=250000",
    );
  });

  it("garde chaque occurrence d'un paramètre répété", () => {
    expect(withQuery("/portefeuille", { isin: ["A", "B"] })).toBe("/portefeuille?isin=A&isin=B");
  });

  it("ignore les paramètres absents", () => {
    expect(withQuery("/portefeuille", { q: undefined, from: "landing" })).toBe(
      "/portefeuille?from=landing",
    );
  });

  it("échappe une demande écrite en plein texte", () => {
    expect(withQuery("/portefeuille", { q: "300 k€ à placer sur 10 ans" })).toBe(
      "/portefeuille?q=300+k%E2%82%AC+%C3%A0+placer+sur+10+ans",
    );
  });
});
