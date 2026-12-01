import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { RechercheProvider } from "@/components/screener/RechercheContext";
import { RechercheAtelier } from "@/components/screener/RechercheAtelier";

// La demande écrite et les filtres de l'onglet Recherche survivent au retour depuis
// /recherche/resultat : ils vivent au layout de l'onglet, pas en état local de
// `RechercheAtelier`, comme ceux de Frais et Portefeuille dans leur contexte.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/CabinetProvider", () => ({
  useCabinet: () => ({ insurers: [], contracts: [], ready: true }),
}));

describe("RechercheContext — la demande survit au démontage de l'écran de réglages", () => {
  it("garde la phrase quand l'atelier est démonté puis remonté sous le même provider", () => {
    // Le provider est monté au layout de l'onglet : il reste en place quand
    // App Router remplace le contenu par la page de résultats.
    const { rerender } = render(
      <RechercheProvider>
        <RechercheAtelier />
      </RechercheProvider>,
    );

    const zone = screen.getByLabelText("Décrire le support cherché");
    fireEvent.change(zone, { target: { value: "fonds obligataires euro SRI 3" } });
    expect((zone as HTMLTextAreaElement).value).toBe("fonds obligataires euro SRI 3");

    // Aller au tableau : l'écran de réglages est démonté, le layout reste.
    rerender(
      <RechercheProvider>
        <div>résultat</div>
      </RechercheProvider>,
    );
    expect(screen.queryByLabelText("Décrire le support cherché")).toBeNull();

    // Revenir aux réglages : la phrase est toujours là.
    rerender(
      <RechercheProvider>
        <RechercheAtelier />
      </RechercheProvider>,
    );
    expect(
      (screen.getByLabelText("Décrire le support cherché") as HTMLTextAreaElement).value,
    ).toBe("fonds obligataires euro SRI 3");
  });

  it("l'atelier hors provider échoue franchement plutôt que de repartir à vide", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<RechercheAtelier />)).toThrow(/RechercheProvider/);
    spy.mockRestore();
  });
});
