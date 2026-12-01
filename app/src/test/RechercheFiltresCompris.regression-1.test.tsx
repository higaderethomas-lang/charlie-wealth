import { describe, it, expect, vi } from "vitest";
import { render, screen, act } from "@testing-library/react";
import { useEffect } from "react";
import { RechercheProvider, useRecherche } from "@/components/screener/RechercheContext";
import { RechercheAtelier } from "@/components/screener/RechercheAtelier";
import { countActiveFilters } from "@/lib/screenerParams";
import type { ParsedFilters } from "@/lib/types";

// « un etf monde à risque éligible pea ».
//
// Les filtres COMPRIS depuis la phrase ne restent pas dans l'état local de l'écran de
// résultat : sinon, au retour par « ← Réglages », le panneau de filtres s'afficherait
// VIERGE pendant que la recherche en applique quatre.
//
// `reportFilters` verse ce qui est compris, avec la phrase dont il est issu.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushSpy, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/CabinetProvider", () => ({
  useCabinet: () => ({ insurers: [], contracts: [], ready: true }),
}));

const pushSpy = vi.fn();

/** Tient lieu d'écran de résultat : verse ce qu'il a compris, comme lui. */
function FauxResultat({ filters, fromQuery }: { filters: ParsedFilters; fromQuery: string }) {
  const { reportFilters, setQuery } = useRecherche();
  useEffect(() => {
    setQuery(fromQuery);
    reportFilters(filters, fromQuery);
  }, [filters, fromQuery, reportFilters, setQuery]);
  return <div>résultat</div>;
}

// Ce que le parse rend pour la phrase du rapport, une fois le contresens corrigé.
const COMPRIS: ParsedFilters = { universe: ["etf"], region: ["world"], envelopes: ["PEA"] };
const PHRASE = "un etf monde à risque éligible pea";

describe("Les filtres compris reviennent au panneau de réglages", () => {
  it("le panneau les montre au retour, au lieu de se dire vide", () => {
    const { rerender } = render(
      <RechercheProvider>
        <FauxResultat filters={COMPRIS} fromQuery={PHRASE} />
      </RechercheProvider>,
    );

    rerender(
      <RechercheProvider>
        <RechercheAtelier />
      </RechercheProvider>,
    );

    // La phrase est rendue…
    expect(
      (screen.getByLabelText("Décrire le support cherché") as HTMLTextAreaElement).value,
    ).toBe(PHRASE);
    // …et les filtres avec elle : « Effacer » ne paraît que s'il y en a.
    expect(screen.getByText("Effacer")).toBeTruthy();
  });

  it("compte bien trois filtres, pas zéro", () => {
    // Le décompte est ce qui pilote l'affichage du panneau ET la sérialisation
    // dans l'adresse au moment de relancer.
    expect(countActiveFilters(COMPRIS)).toBe(3);
  });
});

describe("Une phrase réécrite prime sur les filtres qu'elle avait produits", () => {
  it("relance sur la seule phrase quand le texte a changé depuis", () => {
    pushSpy.mockClear();
    const { rerender } = render(
      <RechercheProvider>
        <FauxResultat filters={COMPRIS} fromQuery={PHRASE} />
      </RechercheProvider>,
    );
    rerender(
      <RechercheProvider>
        <RechercheAtelier />
      </RechercheProvider>,
    );

    // Le conseiller corrige sa demande, puis relance.
    const zone = screen.getByLabelText("Décrire le support cherché");
    act(() => { zone.dispatchEvent(new Event("input", { bubbles: true })); });
    (zone as HTMLTextAreaElement).value = "";
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype, "value",
      )!.set!;
      setter.call(zone, "etf monde éligible pea");
      zone.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => { screen.getByLabelText("Rechercher depuis les filtres").click(); });

    // Adresse sans filtres sérialisés : la nouvelle phrase sera relue à neuf.
    // Sans cet ancrage, les filtres de l'ANCIENNE phrase primaient sur elle.
    expect(pushSpy).toHaveBeenCalledWith(
      `/recherche/resultat?q=${encodeURIComponent("etf monde éligible pea")}`,
    );
  });

  it("garde les filtres quand la phrase n'a pas bougé", () => {
    pushSpy.mockClear();
    const { rerender } = render(
      <RechercheProvider>
        <FauxResultat filters={COMPRIS} fromQuery={PHRASE} />
      </RechercheProvider>,
    );
    rerender(
      <RechercheProvider>
        <RechercheAtelier />
      </RechercheProvider>,
    );

    act(() => { screen.getByLabelText("Rechercher depuis les filtres").click(); });

    const url = pushSpy.mock.calls[0][0] as string;
    expect(url).toContain("universe=etf");
    expect(url).toContain("region=world");
    expect(url).toContain("envelopes=PEA");
  });
});
