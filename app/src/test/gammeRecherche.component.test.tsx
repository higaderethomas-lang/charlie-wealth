import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  usePathname: () => "/recherche",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import { BrandProvider } from "@/components/BrandProvider";
import { CabinetProvider } from "@/components/CabinetProvider";
import { FilterFamilies } from "@/components/screener/FilterFamilies";

const CONTRATS = [
  { company: "Generali", contract: "Autre", key: "Generali::Autre", funds: 900 },
  { company: "Generali", contract: "Espace", key: "Generali::Espace", funds: 300 },
  { company: "Spirica", contract: "Vie Plus", key: "Spirica::Vie Plus", funds: 400 },
];

function reseau(gamme: Array<{ cle: string; assureur: string; contrat: string }>) {
  return vi.fn(async (url: string) => {
    const data = url.startsWith("/api/gamme")
      ? gamme
      : url.startsWith("/api/screener/insurers")
        ? [{ company: "Generali", funds: 1200 }, { company: "Spirica", funds: 400 }]
        : url.startsWith("/api/screener/contracts")
          ? CONTRATS
          : [];
    return new Response(JSON.stringify({ data }));
  });
}

async function rendre(filtres: Record<string, unknown>, onChange = vi.fn()) {
  render(
    <BrandProvider>
      <CabinetProvider>
        <FilterFamilies filters={filtres} onChange={onChange} variant="page" />
      </CabinetProvider>
    </BrandProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: /Distribution & référencement/ }));
  await screen.findByText("Référencement (assureur / contrat)");
  return onChange;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Recherche : ma gamme d'abord", () => {
  it("gamme vide : aucun raccourci", async () => {
    vi.stubGlobal("fetch", reseau([]));
    await rendre({});
    expect(screen.queryByRole("button", { name: "Ma gamme" })).toBeNull();
  });

  it("le raccourci « Ma gamme » sélectionne exactement les contrats de la gamme", async () => {
    vi.stubGlobal(
      "fetch",
      reseau([
        { cle: "Generali::Espace", assureur: "Generali", contrat: "Espace" },
        { cle: "Spirica::Vie Plus", assureur: "Spirica", contrat: "Vie Plus" },
      ]),
    );
    const onChange = await rendre({});
    fireEvent.click(await screen.findByRole("button", { name: "Ma gamme" }));
    expect(onChange).toHaveBeenLastCalledWith({ contracts: ["Generali::Espace", "Spirica::Vie Plus"] });
  });

  it("re-cliquer retire les contrats de la gamme", async () => {
    vi.stubGlobal("fetch", reseau([{ cle: "Generali::Espace", assureur: "Generali", contrat: "Espace" }]));
    const onChange = await rendre({ contracts: ["Generali::Espace", "Spirica::Vie Plus"] });
    fireEvent.click(await screen.findByRole("button", { name: "Ma gamme" }));
    expect(onChange).toHaveBeenLastCalledWith({ contracts: ["Spirica::Vie Plus"] });
  });

  it("les contrats de la gamme passent en tête de leur assureur", async () => {
    vi.stubGlobal("fetch", reseau([{ cle: "Generali::Espace", assureur: "Generali", contrat: "Espace" }]));
    await rendre({ insurers: ["Generali"] });
    const espace = await screen.findByRole("button", { name: "Espace (300) · Ma gamme" });
    const autre = screen.getByRole("button", { name: "Autre (900)" });
    expect(espace.compareDocumentPosition(autre) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
