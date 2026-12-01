import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { CardTitle, SectionLabel } from "@/components/ui/SectionLabel";

// La hiérarchie des titres ne doit pas contredire la hiérarchie visuelle.
//
// `CardTitle`, le titre d'une carte, rend un `<h2>` à 18 px. Si `SectionLabel`, à
// 10 px dans cette carte, rendait aussi un `<h2>`, un lecteur d'écran annoncerait
// « ALLER PLUS LOIN » au même rang que le titre de la page, et l'outline d'un écran
// de résultat descendrait 28 px, 22 px puis 10 px sans jamais changer de niveau.
//
// La règle : la hiérarchie sémantique suit la hiérarchie visuelle.
// h1 page → h2 carte → h3 groupe dans la carte.
describe("hiérarchie des titres", () => {
  it("un intitulé de groupe est subordonné au titre de sa carte", () => {
    const { container: carte } = render(<CardTitle>Le portefeuille</CardTitle>);
    const { container: groupe } = render(<SectionLabel>Aller plus loin</SectionLabel>);

    const niveau = (c: HTMLElement) => Number(c.firstElementChild!.tagName.slice(1));
    expect(niveau(groupe)).toBeGreaterThan(niveau(carte));
  });

  it("le groupe rend un h3, jamais un h2", () => {
    const { container } = render(<SectionLabel>Performance</SectionLabel>);
    expect(container.querySelector("h3")).not.toBeNull();
    expect(container.querySelector("h2")).toBeNull();
  });

  it("le titre de carte reste un h2", () => {
    const { container } = render(<CardTitle>Frais</CardTitle>);
    expect(container.querySelector("h2")).not.toBeNull();
  });
});
