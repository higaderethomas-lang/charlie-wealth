import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";

// Les trois écrans de l'onglet Contrats : liste, fiche, comparaison. Données fictives,
// aucun appel réseau. L'état de la liste vit dans l'adresse : le routeur est simulé.

let SP = new URLSearchParams();
const replace = vi.fn((url: string) => {
  SP = new URLSearchParams(url.split("?")[1] ?? "");
});
const push = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => "/contrats",
  useRouter: () => ({ replace, push, refresh: () => {} }),
  useSearchParams: () => SP,
}));

import { ContratsAtelier, CLE_LISTE } from "@/components/contrats/ContratsAtelier";
import { FicheContratVue } from "@/components/contrats/FicheContratVue";
import { ComparaisonContrats } from "@/components/contrats/ComparaisonContrats";
import type { ContratLigne, FicheContrat, Support } from "@/lib/contrats/donnees";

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

const LIGNES = [
  ligne({ contrat: "Vie Plus", supports: 400, sharpe3: 0.7 }),
  ligne({ assureur: "AXA France", contrat: "Retraite Max", enveloppes: ["per"], supports: 200, fraisGestionUc: 0.5 }),
  ligne({ assureur: "Swiss Life Luxembourg", contrat: "Lux Select", luxembourg: true, supports: 600 }),
];

function support(p: Partial<Support>): Support {
  return {
    isin: "FR0000000001",
    nom: "F",
    type: "opcvm",
    classe: "equity",
    categorie: null,
    gestionnaire: "Gérant",
    sri: 4,
    sfdr: 8,
    frais: 1.5,
    retro: null,
    perf1: 5,
    perf3: 6,
    perf5: 5,
    vol3: 12,
    sharpe3: 0.5,
    perteMax3: -10,
    ...p,
  };
}

function fiche(p: Partial<FicheContrat> = {}): FicheContrat {
  return {
    ...ligne({ contrat: "Vie Plus" }),
    variantes: [],
    fraisGestionFondsEuros: null,
    fraisArbitrage: null,
    fraisArbitrageNote: null,
    fondsEurosNom: "Euro Plus",
    sousMandat: true,
    ticketEntree: null,
    termesAu: "2025-12-31",
    notation: "A (S&P)",
    ppb: null,
    groupe: null,
    supportsListe: [
      support({ isin: "FR0000000001", nom: "Actions Monde", sharpe3: 0.9, perf3: 9 }),
      support({ isin: "FR0000000002", nom: "Oblig Euro", classe: "bond", sharpe3: 0.4, vol3: 3 }),
      support({ isin: "FR0000000003", nom: "Actions Europe", sharpe3: 0.6, vol3: 15 }),
    ],
    ...p,
  };
}

beforeEach(() => {
  SP = new URLSearchParams();
  replace.mockClear();
  sessionStorage.clear();
});
afterEach(cleanup);

describe("liste des contrats", () => {
  it("liste les contrats ouverts, par nombre de supports", () => {
    render(<ContratsAtelier lignes={LIGNES} />);
    expect(screen.getByRole("heading", { name: "3 contrats" })).toBeInTheDocument();
    const noms = screen.getAllByRole("link").map((l) => l.textContent);
    expect(noms[0]).toContain("Lux Select");
    expect(screen.getByRole("link", { name: /Vie Plus/ })).toHaveAttribute("href", "/contrats/Spirica%3A%3AVie%20Plus");
  });

  it("une pastille d'enveloppe passe dans l'adresse", () => {
    render(<ContratsAtelier lignes={LIGNES} />);
    fireEvent.click(screen.getByRole("button", { name: "PER" }));
    expect(replace).toHaveBeenLastCalledWith("/contrats?env=per", { scroll: false });
  });

  it("la phrase de l'adresse filtre et s'affiche en pastilles", () => {
    SP = new URLSearchParams({ q: "Un PER à moins de 0,6 % de frais de gestion" });
    render(<ContratsAtelier lignes={LIGNES} />);
    expect(screen.getByRole("heading", { name: "1 contrat" })).toBeInTheDocument();
    expect(screen.getByText(/^Frais de gestion ≤ 0,6/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Retraite Max/ })).toBeInTheDocument();
  });

  it("une phrase sans critère le dit", () => {
    SP = new URLSearchParams({ q: "bonjour" });
    render(<ContratsAtelier lignes={LIGNES} />);
    expect(screen.getByText(/Rien de lisible/)).toBeInTheDocument();
  });

  it("soumettre une phrase repart de zéro", () => {
    SP = new URLSearchParams({ env: "pea", tri: "frais" });
    render(<ContratsAtelier lignes={LIGNES} />);
    fireEvent.change(screen.getByLabelText("Décrire le contrat recherché"), { target: { value: "Luxembourg" } });
    fireEvent.click(screen.getByRole("button", { name: "Rechercher" }));
    expect(replace).toHaveBeenLastCalledWith("/contrats?q=Luxembourg", { scroll: false });
  });

  it("deux contrats cochés ouvrent la comparaison, trois au plus", () => {
    const quatre = [...LIGNES, ligne({ contrat: "Quatre", supports: 10 })];
    render(<ContratsAtelier lignes={quatre} />);
    fireEvent.click(screen.getByLabelText("Comparer Vie Plus"));
    expect(screen.getByText("Cochez un second contrat pour comparer")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Comparer Lux Select"));
    expect(screen.getByRole("link", { name: "Comparer (2)" })).toHaveAttribute(
      "href",
      "/contrats/comparer?c=Spirica%3A%3AVie+Plus&c=Swiss+Life+Luxembourg%3A%3ALux+Select",
    );
    fireEvent.click(screen.getByLabelText("Comparer Retraite Max"));
    expect(screen.getByLabelText("Comparer Quatre")).toBeDisabled();
    fireEvent.click(screen.getByLabelText("Comparer Vie Plus"));
    expect(screen.getByLabelText("Comparer Quatre")).not.toBeDisabled();
  });

  it("retrouve la liste laissée, et la garde quand l'adresse change", () => {
    sessionStorage.setItem(CLE_LISTE, "lux=1");
    render(<ContratsAtelier lignes={LIGNES} />);
    expect(replace).toHaveBeenCalledWith("/contrats?lux=1", { scroll: false });
    cleanup();
    replace.mockClear();
    SP = new URLSearchParams("tri=sharpe");
    render(<ContratsAtelier lignes={LIGNES} />);
    expect(replace).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(CLE_LISTE)).toBe("tri=sharpe");
  });

  it("réinitialiser efface la liste gardée", () => {
    SP = new URLSearchParams("tri=sharpe");
    render(<ContratsAtelier lignes={LIGNES} />);
    fireEvent.click(screen.getByRole("button", { name: "Réinitialiser" }));
    expect(replace).toHaveBeenLastCalledWith("/contrats", { scroll: false });
  });

  it("base vide : mène au dépôt ; filtre sans réponse : propose de réinitialiser", () => {
    render(<ContratsAtelier lignes={[]} />);
    expect(screen.getByText("Aucun contrat dans votre base.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Déposer vos fonds" })).toHaveAttribute("href", "/reglages");
    cleanup();
    SP = new URLSearchParams({ env: "pea" });
    render(<ContratsAtelier lignes={LIGNES} />);
    expect(screen.getByText("Aucun contrat ne répond à ces critères.")).toBeInTheDocument();
  });
});

describe("fiche contrat", () => {
  it("chiffres clés, conditions renseignées seulement, assureur", () => {
    render(<FicheContratVue c={fiche()} />);
    expect(screen.getByRole("heading", { name: "Vie Plus" })).toBeInTheDocument();
    expect(screen.getByText("Euro Plus")).toBeInTheDocument();
    expect(screen.getByText("A (S&P)")).toBeInTheDocument();
    expect(screen.queryByText("Arbitrage")).not.toBeInTheDocument();
    expect(screen.getByText("Conditions relevées le 31/12/2025")).toBeInTheDocument();
  });

  it("propose de construire un portefeuille dans ce contrat", () => {
    const c = fiche();
    render(<FicheContratVue c={c} />);
    expect(screen.getByRole("link", { name: "Construire un portefeuille dans ce contrat" })).toHaveAttribute(
      "href",
      `/portefeuille?${new URLSearchParams({ contracts: c.key })}`,
    );
  });

  it("contrat sans conditions connues : le dit", () => {
    render(<FicheContratVue c={fiche({ fraisEntree: null, fraisGestionUc: null, fondsEurosTaux: null, termesAu: null })} />);
    expect(screen.getByText("Conditions du contrat non renseignées dans votre base.")).toBeInTheDocument();
  });

  it("tableau trié par Sharpe, tri inversé au second clic, colonne vide retirée", () => {
    render(<FicheContratVue c={fiche()} />);
    const tableau = screen.getAllByRole("table")[0];
    const noms = () => within(tableau).getAllByRole("row").slice(1).map((r) => r.querySelector("td a span")?.textContent);
    expect(noms()).toEqual(["Actions Monde", "Actions Europe", "Oblig Euro"]);
    expect(within(tableau).queryByRole("button", { name: /Rétro/ })).not.toBeInTheDocument();
    fireEvent.click(within(tableau).getByRole("button", { name: /Sharpe 3 ans/ }));
    expect(noms()).toEqual(["Oblig Euro", "Actions Europe", "Actions Monde"]);
    fireEvent.click(within(tableau).getByRole("button", { name: /Vol\. 3 ans/ }));
    expect(noms()[0]).toBe("Oblig Euro");
    expect(screen.getByText("3 supports, triés par vol. 3 ans")).toBeInTheDocument();
  });

  it("filtre par classe d'actifs", () => {
    render(<FicheContratVue c={fiche()} />);
    fireEvent.click(screen.getByRole("button", { name: "Obligations (1)" }));
    expect(screen.getByRole("heading", { name: "Obligations" })).toBeInTheDocument();
    expect(screen.getByText("1 supports, triés par Sharpe 3 ans")).toBeInTheDocument();
  });

  it("aller plus loin : la recherche filtrée sur le contrat", () => {
    render(<FicheContratVue c={fiche()} />);
    expect(screen.getByRole("link", { name: "Rechercher dans cet univers" })).toHaveAttribute(
      "href",
      "/recherche/resultat?contracts=Spirica%3A%3AVie+Plus",
    );
  });
});

describe("comparaison de contrats", () => {
  const a = fiche({ key: "A::a", contrat: "Alpha", fraisGestionUc: 0.6, solvabilite: 150 });
  const b = fiche({ key: "B::b", contrat: "Beta", assureur: "Autre", fraisGestionUc: 0.9, solvabilite: 210, notation: null });

  it("meilleure valeur en vert, ligne vide retirée, supports communs comptés", () => {
    render(<ComparaisonContrats contrats={[a, b]} />);
    const gestion = screen.getByRole("rowheader", { name: "Gestion UC, par an" }).closest("tr")!;
    const [ca, cb] = within(gestion).getAllByRole("cell");
    expect(ca.className).toContain("text-accent");
    expect(cb.className).not.toContain("text-accent");
    const solva = screen.getByRole("rowheader", { name: "Solvabilité II" }).closest("tr")!;
    expect(within(solva).getAllByRole("cell")[1].className).toContain("text-accent");
    expect(screen.queryByRole("rowheader", { name: "Arbitrage" })).not.toBeInTheDocument();
    expect(screen.getByText("3 unités de compte communes à ces contrats.")).toBeInTheDocument();
  });

  it("aucun support commun", () => {
    render(<ComparaisonContrats contrats={[a, { ...b, supportsListe: [support({ isin: "LU0000000009" })] }]} />);
    expect(screen.getByText("Aucune unité de compte commune à ces contrats.")).toBeInTheDocument();
  });
});
