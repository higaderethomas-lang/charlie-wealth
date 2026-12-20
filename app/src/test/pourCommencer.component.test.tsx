import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { PourCommencer } from "@/components/PourCommencer";

const base = (nbFonds: number, nbDemo = 0) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ nbFonds, nbDemo, dernierDepot: null }))));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PourCommencer : le premier pas sur une base vide", () => {
  it("base vide : les trois étapes, dans l'ordre, avec leurs liens", async () => {
    base(0);
    render(<PourCommencer />);
    expect(await screen.findByRole("heading", { name: "Pour commencer" })).toBeInTheDocument();
    const liens = screen.getAllByRole("link").map((l) => [l.textContent, l.getAttribute("href")]);
    expect(liens).toEqual([
      ["Déposer le fichier de données fonds", "/reglages"],
      ["Composer ma gamme produit", "/contrats"],
      ["Construire un portefeuille", "/portefeuille"],
    ]);
  });
  it("seulement les fonds de démonstration : le dit", async () => {
    base(48, 48);
    render(<PourCommencer />);
    expect(await screen.findByText(/fonds de démonstration/)).toBeInTheDocument();
  });
  it("des fonds déposés : rien", async () => {
    base(120, 0);
    const { container } = render(<PourCommencer />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });
});
