import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";

const refresh = vi.fn();
const push = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => "/contrats/x",
  useRouter: () => ({ replace: vi.fn(), push, refresh }),
  useSearchParams: () => new URLSearchParams(),
}));

import { BlocListeUc } from "@/components/gamme/BlocListeUc";
import { FicheEnAttente } from "@/components/gamme/FicheEnAttente";
import { cheminContrat } from "@/lib/contrats/libelles";
import type { ContratGamme } from "@/lib/gamme/donnees";

function contrat(p: Partial<ContratGamme> = {}): ContratGamme {
  return {
    cle: "Generali::Espace",
    assureur: "Generali",
    contrat: "Espace",
    origine: "catalogue",
    listeFichier: null,
    listeLe: null,
    ucListe: 0,
    ucTrouvees: 0,
    nonTrouvees: [],
    ...p,
  };
}
const DEPOSEE = contrat({
  listeFichier: "liste.xlsx",
  listeLe: "2026-11-12T10:00:00.000Z",
  ucListe: 312,
  ucTrouvees: 300,
  nonTrouvees: ["LU0000000001", "LU0000000002"],
});

const fetchMock = vi.fn();
beforeEach(() => {
  refresh.mockClear();
  push.mockClear();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("bloc Liste des UC", () => {
  it("dit d'où vient la liste et combien d'UC sont trouvées", () => {
    render(<BlocListeUc g={DEPOSEE} />);
    expect(screen.getByText("Liste assureur du 12/11/2026, liste.xlsx")).toBeInTheDocument();
    expect(screen.getByText("312 UC, dont 300 trouvées dans vos données")).toBeInTheDocument();
  });

  it("les UC non trouvées sont repliées puis dépliées", () => {
    render(<BlocListeUc g={DEPOSEE} />);
    expect(screen.queryByText("LU0000000001")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "2 UC non trouvées dans vos données" }));
    expect(screen.getByText("LU0000000001")).toBeInTheDocument();
  });

  it("« Revenir au catalogue » n'existe qu'avec une liste déposée", () => {
    render(<BlocListeUc g={contrat()} />);
    expect(screen.getByText("Catalogue public")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Revenir au catalogue" })).toBeNull();
    cleanup();
    render(<BlocListeUc g={DEPOSEE} />);
    expect(screen.getByRole("button", { name: "Revenir au catalogue" })).toBeInTheDocument();
  });

  it("dépôt : aperçu des trois nombres, puis validation", async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ jeton: "j1", lus: 10, trouves: 8, nonTrouves: ["A", "B"], ignorees: 1, nomFichier: "uc.xlsx" })),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ cle: "Generali::Espace" })));
    render(<BlocListeUc g={contrat()} />);
    const fichier = new File(["x"], "uc.xlsx");
    fireEvent.change(screen.getByLabelText("Déposer la liste de l'assureur"), { target: { files: [fichier] } });
    expect(await screen.findByText("10 UC lues, 8 trouvées dans vos données, 2 non trouvées.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Valider la liste" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/gamme/liste/valider",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ jeton: "j1" }) }),
    );
  });

  it("dépôt refusé : le message de l'outil s'affiche", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "sans_isin", message: "Aucune colonne d'ISIN trouvée dans ce fichier." }), { status: 422 }),
    );
    render(<BlocListeUc g={contrat()} />);
    fireEvent.change(screen.getByLabelText("Déposer la liste de l'assureur"), { target: { files: [new File(["x"], "a.csv")] } });
    expect(await screen.findByText("Aucune colonne d'ISIN trouvée dans ce fichier.")).toBeInTheDocument();
  });
});

describe("fiche d'un contrat en attente", () => {
  it("s'ouvre sans support, avec le dépôt de la liste", () => {
    render(<FicheEnAttente g={contrat({ origine: "referentiel" })} />);
    expect(screen.getByRole("heading", { name: "Espace" })).toBeInTheDocument();
    expect(screen.getByText("En attente de la liste de l'assureur")).toBeInTheDocument();
    expect(screen.getByLabelText("Déposer la liste de l'assureur")).toBeInTheDocument();
  });
});

describe("fiche d'un contrat dont aucune UC n'est dans les données", () => {
  it("ne se dit pas en attente quand la liste est déposée", () => {
    render(<FicheEnAttente g={{ ...DEPOSEE, ucTrouvees: 0 }} />);
    expect(screen.queryByText("En attente de la liste de l'assureur")).toBeNull();
    expect(screen.getByText("Aucune UC de cette liste n'est encore dans vos données.")).toBeInTheDocument();
  });
});

describe("clé de contrat dans l'adresse", () => {
  it("fait l'aller-retour avec apostrophe, barre oblique, pourcentage et accents", () => {
    const cle = "Assureur::Contrat l'Épargne / 2 %";
    const segment = cheminContrat(cle).split("/")[2];
    expect(segment).not.toContain("/");
    expect(decodeURIComponent(segment)).toBe(cle);
  });
});
