import { describe, it, expect, beforeEach, vi } from "vitest";

/**
 * « Je ne retrouve plus mon portefeuille. »
 *
 * Le conseiller construit son portefeuille, passe à l'onglet Recherche (qui l'affiche
 * bien : « Portefeuille construit »), revient à l'onglet Portefeuille : il ne doit
 * pas tomber sur le formulaire VIDE de l'atelier. L'instantané de session tient
 * le portefeuille, mais un rail qui renverrait toujours sur la RACINE de l'onglet
 * (ses réglages) rendrait l'écran du résultat atteignable seulement en connaissant
 * son adresse.
 *
 * Le rail mémorise donc le dernier écran vu dans chaque onglet et y renvoie,
 * jusqu'à ce qu'un geste explicite dise le contraire — revenir aux réglages, ou
 * une demande écrite (table rase).
 */

let PATH = "/portefeuille";
vi.mock("next/navigation", () => ({ usePathname: () => PATH }));

import { render, screen, cleanup, waitFor, act } from "@testing-library/react";
import { Rail } from "@/components/chrome/Rail";
import { BrandProvider } from "@/components/BrandProvider";
import { CabinetProvider } from "@/components/CabinetProvider";
import { resetTravail } from "@/lib/dossier";

/** Monte le rail sur une adresse donnée, comme le ferait une navigation. */
function visiter(chemin: string) {
  cleanup();
  PATH = chemin;
  render(
    <BrandProvider>
      <CabinetProvider>
        <Rail />
      </CabinetProvider>
    </BrandProvider>,
  );
}

/** Où pointe un onglet (rail desktop et barre mobile portent le même lien). */
const ouMene = (onglet: string) =>
  screen.getAllByRole("link", { name: onglet })[0].getAttribute("href");

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

describe("le rail ramène là où l'on en était", () => {
  it("renvoie sur les réglages tant qu'aucun résultat n'a été vu", async () => {
    visiter("/portefeuille");
    await waitFor(() => expect(ouMene("Portefeuille")).toBe("/portefeuille"));
  });

  it("renvoie sur le portefeuille construit après un détour par la Recherche", async () => {
    visiter("/portefeuille/resultat");
    await waitFor(() =>
      expect(sessionStorage.getItem("charlie_dernier_ecran")).toContain("/portefeuille/resultat"),
    );

    visiter("/recherche");
    await waitFor(() => expect(ouMene("Portefeuille")).toBe("/portefeuille/resultat"));
  });

  it("chaque onglet garde le sien, sans se marcher dessus", async () => {
    visiter("/portefeuille/resultat");
    visiter("/recherche/resultat");
    visiter("/fonds/LU1866903203");
    await waitFor(() => {
      expect(ouMene("Portefeuille")).toBe("/portefeuille/resultat");
      expect(ouMene("Recherche")).toBe("/recherche/resultat");
    });
  });

  // Revenir aux réglages par le lien de l'écran résultat est un geste explicite :
  // il dit où l'on veut être, et le rail cesse de renvoyer sur le résultat.
  it("oublie le résultat dès qu'on revient aux réglages", async () => {
    visiter("/portefeuille/resultat");
    visiter("/portefeuille");
    visiter("/recherche");
    await waitFor(() => expect(ouMene("Portefeuille")).toBe("/portefeuille"));
  });

  // Une fiche fonds ouverte depuis un résultat ne quitte pas le sujet : l'onglet
  // d'où l'on vient garde son écran.
  it("ne perd rien en passant par une page hors onglet", async () => {
    visiter("/portefeuille/resultat");
    visiter("/fonds/LU1866903203");
    await waitFor(() => expect(ouMene("Portefeuille")).toBe("/portefeuille/resultat"));
  });

  /**
   * Table rase : un prompt ouvre un autre sujet. Le rail n'est jamais démonté —
   * vider la clé ne suffit donc pas, il doit relire à l'évènement, comme les
   * paniers montés au layout.
   */
  it("repart sur les réglages après une table rase, sans rechargement", async () => {
    visiter("/portefeuille/resultat");
    visiter("/recherche");
    await waitFor(() => expect(ouMene("Portefeuille")).toBe("/portefeuille/resultat"));

    act(() => resetTravail());
    await waitFor(() => expect(ouMene("Portefeuille")).toBe("/portefeuille"));
  });
});
