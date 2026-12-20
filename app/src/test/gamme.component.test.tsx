import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within, waitFor } from "@testing-library/react";

// L'onglet Gamme produit : la gamme du cabinet, le catalogue public, le filtre par
// assureur en pastilles et l'ajout de contrats. Routeur et réseau simulés.

let SP = new URLSearchParams();
const replace = vi.fn((url: string) => {
  SP = new URLSearchParams(url.split("?")[1] ?? "");
});
const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => "/contrats",
  useRouter: () => ({ replace, push: vi.fn(), refresh }),
  useSearchParams: () => SP,
}));

import { ContratsAtelier } from "@/components/contrats/ContratsAtelier";
import type { ContratLigne } from "@/lib/contrats/donnees";
import type { ContratGamme, Proposition } from "@/lib/gamme/donnees";
import { guideForPath } from "@/lib/pageGuide";

function ligne(p: Partial<ContratLigne>): ContratLigne {
  return {
    key: `${p.assureur ?? "Spirica"}::${p.contrat ?? "C"}`,
    assureur: "Spirica",
    contrat: "C",
    enveloppes: ["av"],
    ferme: false,
    luxembourg: false,
    supports: 100,
    perf3: 3,
    vol3: 10,
    sharpe3: 0.3,
    fraisGestionUc: 0.8,
    fraisEntree: 0,
    fondsEurosTaux: 2.5,
    fondsEurosAnnee: 2025,
    solvabilite: 200,
    ...p,
  };
}
function contrat(p: Partial<ContratGamme>): ContratGamme {
  const assureur = p.assureur ?? "Spirica";
  const nom = p.contrat ?? "C";
  return {
    cle: `${assureur}::${nom}`,
    assureur,
    contrat: nom,
    origine: "catalogue",
    listeFichier: null,
    listeLe: null,
    ucListe: 0,
    ucTrouvees: 0,
    nonTrouvees: [],
    ...p,
  };
}

const LIGNES = [
  ligne({ contrat: "Vie Plus", supports: 400 }),
  ligne({ assureur: "AXA France", contrat: "Retraite Max", supports: 200 }),
  ligne({ assureur: "Generali", contrat: "Espace", supports: 300 }),
];
const GAMME = [
  contrat({ contrat: "Vie Plus", listeFichier: "liste.xlsx", listeLe: "2026-11-12T10:00:00.000Z", ucListe: 312, ucTrouvees: 300 }),
  contrat({ assureur: "Generali", contrat: "Espace" }),
  contrat({ assureur: "Generali", contrat: "Himalia", origine: "referentiel" }),
];
const PROPOSITIONS: Proposition[] = [
  { assureur: "AXA France", contrat: "Retraite Max", cle: "AXA France::Retraite Max", source: "catalogue", aConfirmer: false },
  { assureur: "AXA France", contrat: "Avenir", cle: "AXA France::Avenir", source: "referentiel", aConfirmer: true },
];

const fetchMock = vi.fn();
beforeEach(() => {
  SP = new URLSearchParams();
  replace.mockClear();
  refresh.mockClear();
  sessionStorage.clear();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ cle: "x" }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Gamme produit", () => {
  it("l'onglet s'appelle Gamme produit", () => {
    expect(guideForPath("/contrats").title).toBe("Gamme produit");
  });

  it("gamme vide : le catalogue s'affiche", () => {
    render(<ContratsAtelier lignes={LIGNES} gamme={[]} propositions={PROPOSITIONS} />);
    expect(screen.getByRole("heading", { name: "3 contrats" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Catalogue" })).toHaveAttribute("aria-pressed", "true");
  });

  it("gamme remplie : Ma gamme par défaut, groupée par assureur", () => {
    render(<ContratsAtelier lignes={LIGNES} gamme={GAMME} propositions={PROPOSITIONS} />);
    expect(screen.getByRole("button", { name: "Ma gamme (3)" })).toHaveAttribute("aria-pressed", "true");
    const generali = screen.getByRole("region", { name: "Generali" });
    expect(within(generali).getByText("Espace")).toBeInTheDocument();
    expect(within(generali).getByText("300 UC · catalogue public")).toBeInTheDocument();
    expect(within(generali).getByText("En attente de la liste de l'assureur")).toBeInTheDocument();
    expect(screen.getByText("312 UC · liste assureur du 12/11/2026")).toBeInTheDocument();
  });

  it("une pastille d'assureur filtre et passe dans l'adresse ; « Tout effacer » vide le filtre", () => {
    SP = new URLSearchParams("vue=catalogue");
    const { rerender } = render(<ContratsAtelier lignes={LIGNES} gamme={GAMME} propositions={PROPOSITIONS} />);
    fireEvent.click(within(screen.getByRole("group", { name: "Assureurs" })).getByRole("button", { name: "Generali" }));
    expect(replace).toHaveBeenLastCalledWith("/contrats?vue=catalogue&assureurs=Generali", { scroll: false });
    rerender(<ContratsAtelier lignes={LIGNES} gamme={GAMME} propositions={PROPOSITIONS} />);
    expect(screen.getByRole("heading", { name: "1 contrat" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tout effacer" }));
    expect(replace).toHaveBeenLastCalledWith("/contrats?vue=catalogue", { scroll: false });
  });

  it("le filtre par assureur vaut aussi pour Ma gamme", () => {
    SP = new URLSearchParams("assureurs=Generali");
    render(<ContratsAtelier lignes={LIGNES} gamme={GAMME} propositions={PROPOSITIONS} />);
    expect(screen.queryByRole("region", { name: "Spirica" })).toBeNull();
    expect(screen.getByRole("region", { name: "Generali" })).toBeInTheDocument();
  });

  it("ajoute un contrat du catalogue à la gamme", async () => {
    SP = new URLSearchParams("vue=catalogue");
    render(<ContratsAtelier lignes={LIGNES} gamme={GAMME} propositions={PROPOSITIONS} />);
    expect(screen.getAllByText("Dans ma gamme")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Ajouter Retraite Max à ma gamme" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/gamme",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ assureur: "AXA France", contrat: "Retraite Max", origine: "catalogue" }),
      }),
    );
  });

  it("propose les contrats d'un assureur, et signale un assureur à confirmer", async () => {
    render(<ContratsAtelier lignes={LIGNES} gamme={GAMME} propositions={PROPOSITIONS} />);
    fireEvent.click(screen.getByRole("button", { name: "Ajouter un contrat" }));
    fireEvent.change(screen.getByLabelText("Assureur"), { target: { value: "AXA France" } });
    expect(screen.getByText("assureur à confirmer")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ajouter Avenir" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/gamme",
      expect.objectContaining({ body: JSON.stringify({ assureur: "AXA France", contrat: "Avenir", origine: "referentiel" }) }),
    );
  });

  it("création à la main : un contrat déjà connu est proposé au lieu d'un doublon", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ code: "existe", proposition: PROPOSITIONS[0] }),
        { status: 409 },
      ),
    );
    render(<ContratsAtelier lignes={LIGNES} gamme={GAMME} propositions={PROPOSITIONS} />);
    fireEvent.click(screen.getByRole("button", { name: "Ajouter un contrat" }));
    fireEvent.change(screen.getByLabelText("Nouvel assureur"), { target: { value: "axa france" } });
    fireEvent.change(screen.getByLabelText("Nom du contrat"), { target: { value: "retraite max" } });
    fireEvent.click(screen.getByRole("button", { name: "Créer le contrat" }));
    expect(await screen.findByText("Ce contrat existe dans le catalogue : Retraite Max (AXA France).")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "L'ajouter" })).toBeInTheDocument();
  });
});

describe("Ma gamme : construire dans un contrat", () => {
  it("chaque contrat de la gamme mène à l'atelier Portefeuille, restreint à ce contrat", () => {
    render(<ContratsAtelier lignes={LIGNES} gamme={GAMME} propositions={PROPOSITIONS} />);
    const g = GAMME[0];
    const lien = screen.getByRole("link", { name: `Construire un portefeuille dans ${g.contrat}` });
    expect(lien).toHaveAttribute("href", `/portefeuille?${new URLSearchParams({ contracts: g.cle })}`);
  });
});
