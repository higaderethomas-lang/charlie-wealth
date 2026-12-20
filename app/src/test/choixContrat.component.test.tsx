import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ChoixContrat } from "@/components/portfolio/ChoixContrat";
import type { ContratGamme } from "@/lib/gamme/donnees";

const g = (assureur: string, contrat: string): ContratGamme => ({
  cle: `${assureur}::${contrat}`, assureur, contrat, origine: "catalogue",
  listeFichier: null, listeLe: null, ucListe: 0, ucTrouvees: 0, nonTrouvees: [],
});
const GAMME = [g("Acme Vie", "Horizon"), g("Beta", "PER Beta")];

describe("ChoixContrat : le contrat d'abord", () => {
  it("propose les contrats de la gamme et choisit d'un clic", () => {
    const onChange = vi.fn();
    render(<ChoixContrat gamme={GAMME} choisis={[]} perimetre="gamme" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Horizon · Acme Vie" }));
    expect(onChange).toHaveBeenCalledWith(["Acme Vie::Horizon"]);
    expect(screen.getByText(/toute votre gamme \(2 contrats\)/)).toBeInTheDocument();
  });
  it("un clic sur un contrat choisi le retire", () => {
    const onChange = vi.fn();
    render(<ChoixContrat gamme={GAMME} choisis={["Acme Vie::Horizon"]} perimetre="choix" onChange={onChange} />);
    const b = screen.getByRole("button", { name: "Horizon · Acme Vie" });
    expect(b).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(b);
    expect(onChange).toHaveBeenCalledWith([]);
  });
  it("gamme vide : dit que toute la base est utilisée et mène à Gamme produit", () => {
    render(<ChoixContrat gamme={[]} choisis={[]} perimetre="base" onChange={() => {}} />);
    expect(screen.getByText(/tous les fonds de votre base/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ajouter vos contrats dans Gamme produit" })).toHaveAttribute("href", "/contrats");
  });
});
