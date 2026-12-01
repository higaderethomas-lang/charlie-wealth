import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { SfdrBadge, SriBadge, MorningstarBadge } from "@/components/ui/Badge";

// Charte design.md : ne jamais exposer une donnée manquante par un glyphe nu.
// Quand la valeur est absente, le badge ne rend RIEN (pas de « - » flottant
// entre deux badges dans l'en-tête de fiche). Les cellules de tableau gèrent
// leur propre placeholder au niveau du call-site.
describe("Badges — valeur absente = rien affiché", () => {
  it("SfdrBadge null/0 ne rend rien", () => {
    expect(render(<SfdrBadge article={null} />).container.firstChild).toBeNull();
    expect(render(<SfdrBadge article={0} />).container.firstChild).toBeNull();
    expect(render(<SfdrBadge article={undefined} />).container.firstChild).toBeNull();
  });

  it("SriBadge null/0 ne rend rien", () => {
    expect(render(<SriBadge sri={null} />).container.firstChild).toBeNull();
    expect(render(<SriBadge sri={0} />).container.firstChild).toBeNull();
  });

  it("MorningstarBadge null/0 ne rend rien", () => {
    expect(render(<MorningstarBadge rating={null} />).container.firstChild).toBeNull();
    expect(render(<MorningstarBadge rating={0} />).container.firstChild).toBeNull();
  });

  it("rend bien le badge quand la valeur est présente", () => {
    expect(render(<SfdrBadge article={9} />).getByText("Art. 9")).toBeTruthy();
    expect(render(<SriBadge sri={2} />).getByText("2/7")).toBeTruthy();
    // Morningstar : 3 pleines + 2 vides
    expect(render(<MorningstarBadge rating={3} />).container.textContent).toBe("★★★☆☆");
  });
});
