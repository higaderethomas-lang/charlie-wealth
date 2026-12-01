import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

// L'atelier utilise useRouter (ClientProfileForm, navigation vers la page dédiée,
// garde de redirection de la vue résultat) → on le neutralise.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

import { BrandProvider } from "@/components/BrandProvider";
import { CabinetProvider } from "@/components/CabinetProvider";
import { PortfolioStudioProvider } from "@/components/portfolio/PortfolioStudioContext";
import { StudioInputs } from "@/components/portfolio/StudioInputs";
import { StudioResults } from "@/components/portfolio/StudioResults";
import { construireDansContratHref } from "@/lib/portfolioSpec";

// Les deux vues partagent le contexte du layout ; les monter ensemble reproduit
// le parcours complet (réglages → portefeuille dédié) sans navigation réelle :
// « Construire » remplit le contexte et la vue résultat s'affiche.
// BrandProvider puis CabinetProvider enveloppent comme dans le layout applicatif
// (le nom du cabinet — sur la marque — amorce l'auteur ; les barèmes viennent de
// useCabinet).
function renderStudio() {
  return render(
    <BrandProvider>
      <CabinetProvider>
        <PortfolioStudioProvider>
          <StudioInputs />
          <StudioResults />
        </PortfolioStudioProvider>
      </CabinetProvider>
    </BrandProvider>,
  );
}

/** Lance la construction depuis le bloc « Portefeuille » (les trois blocs
 *  portent le même bouton ; celui de la zone de demande reste éteint tant qu'on
 *  n'a rien écrit). */
function construire() {
  const boutons = screen.getAllByText("Construire");
  fireEvent.click(boutons[boutons.length - 1]);
}

/** Ouvre une section repliée du bloc « Portefeuille ». */
function ouvrirSection(titre: string) {
  fireEvent.click(screen.getByText(titre));
}

describe("PortfolioStudio", () => {
  beforeEach(() => {
    // Profil vierge → l'outil retombe sur « équilibré » par défaut.
    if (typeof localStorage !== "undefined") localStorage.clear();
    // Portefeuille mis en cache d'un test précédent → isolation (le cache
    // sessionStorage survit sinon d'un test à l'autre, comme en navigateur).
    if (typeof sessionStorage !== "undefined") sessionStorage.clear();
  });

  it("affiche les trois blocs : demande, profil client, portefeuille", () => {
    renderStudio();
    // 1 — la demande en plein texte, sous le titre de l'écran (mêmes codes que
    // l'accueil et Simulateurs : un grand titre, puis la zone de saisie).
    expect(screen.getByRole("heading", { name: "Trouver le bon portefeuille." })).toBeTruthy();
    expect(screen.getByLabelText("Décrire le client et le portefeuille")).toBeTruthy();
    // 2 — profil client (n'existe plus que dans Portefeuille).
    expect(screen.getByRole("heading", { name: "Profil client" })).toBeTruthy();
    // 3 — le portefeuille lui-même, ciblé par son titre (heading).
    expect(screen.getByRole("heading", { name: "Portefeuille" })).toBeTruthy();
    // « Construire » est offert dans chacun des trois blocs : on lance depuis
    // là où on vient de régler, sans redescendre en pied de page.
    expect(screen.getAllByText("Construire")).toHaveLength(3);
    // Pas de rapport tant qu'on n'a pas généré (la vue résultat reste vide).
    expect(screen.queryByText("Détail des supports")).toBeNull();
  });

  it("ouvre l'écran toutes sections repliées", () => {
    renderStudio();
    // Aucune section n'est dépliée d'office, pas même la première : l'écran
    // s'ouvre sur ses intitulés, on ne déroule que la catégorie utile.
    expect(screen.queryByText("Assureurs et contrats")).toBeNull();
    expect(screen.queryByText("Rendement/risque (Sharpe)")).toBeNull();
    expect(screen.queryByText("Supports au maximum")).toBeNull();
    ouvrirSection("Univers");
    expect(screen.getByText("Assureurs et contrats")).toBeTruthy();
    ouvrirSection("Moteur");
    expect(screen.getByText("Rendement/risque (Sharpe)")).toBeTruthy();
    expect(screen.getByText("Répartition du risque (HRP)")).toBeTruthy();
    expect(screen.getByText(/Privilégier les fonds les mieux rémunérés/)).toBeTruthy();
  });

  it("construit un portefeuille modèle sans aucun profil client", async () => {
    renderStudio();
    // Aucun champ du profil n'est renseigné : seuls les réglages du portefeuille
    // parlent. Le portefeuille doit sortir quand même.
    ouvrirSection("Structure");
    fireEvent.change(screen.getByLabelText("Supports au maximum"), {
      target: { value: "5" },
    });
    construire();
    expect(await screen.findByText("Détail des supports")).toBeTruthy();
  });

  // COUTURE entre deux contributions : l'atelier PRODUIT la bande de SRI dans
  // l'URL, l'API la CONSOMME (`paramsFromQuery`). Le plancher a été ajouté côté
  // moteur et côté profil ; si le maillon `buildQs` l'oubliait, la contrainte
  // serait parfaitement testée des deux côtés et n'atteindrait jamais le moteur
  // en production — un défaut que ni les tests d'optimiseur ni ceux de profil
  // ne verraient.
  it("l'atelier envoie la BANDE de SRI à l'API, pas seulement son plafond", async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL) =>
      new Response(JSON.stringify({ error: "boom" }), { status: 500 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      renderStudio();
      construire();
      await screen.findByText("Détail des supports");
      const appel = fetchMock.mock.calls
        .map(([u]) => String(u))
        .find((u) => u.includes("/api/portfolio/optimize"));
      expect(appel).toBeTruthy();
      const qs = new URLSearchParams(appel!.split("?")[1]);
      expect(qs.get("maxSri")).toBeTruthy();
      expect(qs.get("minSri")).toBeTruthy();
      // Et le plancher ne dépasse JAMAIS le plafond : la capacité prime sur
      // l'appétence, la bande se referme par le haut, jamais dans le vide.
      expect(Number(qs.get("minSri"))).toBeLessThanOrEqual(Number(qs.get("maxSri")));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // En environnement local sans base, l'API répond 500 : l'atelier ne doit pas
  // afficher « Optimisation impossible » mais se replier sur l'univers de démo. Une PANNE n'est pas un refus : le
  // premier est de notre côté et ne dit rien au conseiller, le second porte une
  // raison qu'il peut lever.
  it("se replie sur l'univers de démo quand la base est en panne (5xx)", async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL) =>
      new Response(JSON.stringify({ error: "boom" }), { status: 500 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      renderStudio();
      construire();
      expect(await screen.findByText("Détail des supports")).toBeTruthy();
      expect(screen.queryByText(/Optimisation impossible/)).toBeNull();
      // Sans cette garde le test serait creux : l'univers libre (défaut) DOIT
      // passer par l'API, sinon le repli qu'on vérifie n'a jamais été sollicité.
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/api/portfolio/optimize"))).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("affiche la raison quand la base REFUSE les réglages (4xx)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ detail: "Univers insuffisant après filtres." }), { status: 422 }),
    ));
    try {
      renderStudio();
      construire();
      // Le bloc de réglages préfixe le message d'un « ⓘ » : le texte est donc
      // découpé en plusieurs nœuds, on cherche par motif.
      expect((await screen.findAllByText(/Univers insuffisant après filtres/)).length).toBeGreaterThan(0);
      expect(screen.queryByText("Détail des supports")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("génère le portefeuille depuis le profil au clic", async () => {
    renderStudio();
    construire();

    expect(await screen.findByText("Détail des supports")).toBeTruthy();
    // Bandeau de synthèse (donut + métriques + jauge SRI) en tête.
    expect(screen.getByTestId("portfolio-summary")).toBeTruthy();
    // Réservée au PDF client : absente de la restitution écran.
    expect(screen.queryByText("Analyse et justification par support")).toBeNull();
    // Export : uniquement PowerPoint (le PDF a été retiré, on ne génère que des decks).
    expect(screen.getByText(/Exporter \(PowerPoint\)/)).toBeTruthy();
    expect(screen.queryByText(/Exporter \(PDF\)/)).toBeNull();
  });

  it("réutilise le profil enregistré (stockage local) dans le portefeuille généré", async () => {
    localStorage.setItem(
      "charlie_client_profile",
      JSON.stringify({ risk_profile: "dynamique", asset_classes: ["actions"], esg: "art8", max_ter: null, perte_max: null, envelopes: [], exclusions: [], geographies: [], insurers: [] }),
    );
    renderStudio();
    construire();
    // Le profil « dynamique » enregistré pilote le portefeuille : le bandeau de
    // synthèse en porte le libellé.
    const summary = await screen.findByTestId("portfolio-summary");
    expect(within(summary).getByText("Dynamique")).toBeTruthy();
  });

  it("affiche la matrice de corrélation, la colonne Notation et les liens vers les fiches", async () => {
    renderStudio();
    construire();

    expect(await screen.findByText("Diversification")).toBeTruthy();
    expect(screen.getByText("Notation")).toBeTruthy();
    expect(screen.getByText("Frais")).toBeTruthy();
    // Chaque ligne du tableau pointe vers la fiche du fonds.
    const links = screen.getAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("/fonds/"));
    expect(links.length).toBeGreaterThanOrEqual(4);
  });

  it("retire un fonds du portefeuille, propose un similaire et recalcule sans lui", async () => {
    renderStudio();
    construire();
    await screen.findByText("Détail des supports");

    const firstRemove = screen.getAllByLabelText(/^Retirer /)[0];
    const label = firstRemove.getAttribute("aria-label")!; // « Retirer NOM du portefeuille »
    fireEvent.click(firstRemove);

    // Bandeau de retrait + suggestion de remplacement similaire.
    expect(screen.getByText(/retiré du portefeuille/)).toBeTruthy();
    expect(screen.getByText(/Fonds écartés/)).toBeTruthy();

    // Après le recalcul automatique (débouncé), le fonds a quitté le tableau.
    await waitFor(() => {
      expect(screen.queryByLabelText(label)).toBeNull();
    }, { timeout: 2000 });
  });

  it("le retrait est annulable : le fonds réintègre l'univers", async () => {
    renderStudio();
    construire();
    await screen.findByText("Détail des supports");

    const firstRemove = screen.getAllByLabelText(/^Retirer /)[0];
    const label = firstRemove.getAttribute("aria-label")!;
    fireEvent.click(firstRemove);
    fireEvent.click(screen.getByText("Annuler le retrait"));

    await waitFor(() => {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }, { timeout: 2000 });
    expect(screen.queryByText(/Fonds écartés/)).toBeNull();
  });

  it("baisser le plafond SRI relance le calcul (SRI pondéré suit, notes techniques masquées)", async () => {
    renderStudio();
    construire();
    await screen.findByText("Détail des supports");

    // Le recalcul (débouncé) se voit sur le SRI pondéré affiché, qui change
    // quand le plafond passe à 2 (l'univers d'exemple ne permet pas toujours
    // d'ATTEINDRE 2 — contrainte assouplie par le moteur — mais il bouge).
    const before = screen.getByTestId("portfolio-sri").textContent;
    ouvrirSection("Risque et horizon");
    fireEvent.click(screen.getByLabelText("Risque maximal 2"));

    await waitFor(() => {
      expect(screen.getByTestId("portfolio-sri").textContent).not.toBe(before);
    }, { timeout: 2000 });
    // Les diagnostics techniques du moteur (assouplissement de filtres…) ne
    // sont volontairement plus montrés au CGP.
    expect(screen.queryByText(/trop restrictifs sur l'univers d'exemple/)).toBeNull();
  });

  it("impose un fonds choisi dans l'univers d'exemple (mode démo)", async () => {
    renderStudio();
    construire();
    await screen.findByText("Détail des supports");

    ouvrirSection("Supports imposés");
    const select = screen.getByLabelText("Imposer un fonds (univers d'exemple)") as HTMLSelectElement;
    const isin = (select.querySelectorAll("option")[1] as HTMLOptionElement).value;
    expect(isin).toBeTruthy();
    fireEvent.change(select, { target: { value: isin } });

    // Le fonds imposé finit dans le tableau après recalcul (ligne avec son ISIN).
    await waitFor(() => {
      expect(screen.getByText(isin)).toBeTruthy();
    }, { timeout: 2000 });
  });

  // Fiche contrat → atelier : « Construire un portefeuille » ouvre l'atelier
  // avec CE contrat pour univers. COUTURE entre deux écrans : la fiche ÉCRIT
  // l'adresse (`construireDansContratHref`), l'atelier la LIT ; on vérifie que
  // le contrat va jusqu'à l'appel du moteur, pas seulement jusqu'au formulaire.
  it("un lien de fiche contrat présélectionne ce contrat dans l'univers", async () => {
    const cle = "Generali Vie::Himalia";
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      const u = String(url);
      if (u.includes("/api/screener/contracts")) {
        return new Response(JSON.stringify({
          data: [
            { key: cle, company: "Generali Vie", contract: "Himalia", funds: 400 },
            { key: "Spirica::Linxea Spirit 2", company: "Spirica", contract: "Linxea Spirit 2", funds: 700 },
          ],
        }));
      }
      if (u.includes("/api/screener/insurers")) {
        return new Response(JSON.stringify({ data: [{ company: "Generali Vie" }, { company: "Spirica" }] }));
      }
      return new Response(JSON.stringify({ error: "boom" }), { status: 500 });
    });
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState(null, "", construireDansContratHref(cle));
    try {
      renderStudio();
      // Le contrat repris est DIT : la section Univers est repliée.
      expect(
        await screen.findByText(/Univers repris de la fiche contrat.*Himalia \(Generali Vie\)/),
      ).toBeTruthy();
      // L'adresse est nettoyée : un rechargement ne rejoue pas le lien.
      expect(window.location.search).toBe("");

      construire();
      await screen.findByText("Détail des supports");
      const appel = fetchMock.mock.calls
        .map(([u]) => String(u))
        .find((u) => u.includes("/api/portfolio/optimize"));
      expect(appel).toBeTruthy();
      const qs = new URLSearchParams(appel!.split("?")[1]);
      expect(qs.get("contracts")).toBe(cle);
    } finally {
      vi.unstubAllGlobals();
      window.history.replaceState(null, "", "/");
    }
  });

  it("un contrat inconnu du référentiel laisse l'univers libre", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL) => {
      const u = String(url);
      if (u.includes("/api/screener/contracts")) {
        return new Response(JSON.stringify({
          data: [{ key: "Spirica::Linxea Spirit 2", company: "Spirica", contract: "Linxea Spirit 2" }],
        }));
      }
      if (u.includes("/api/screener/insurers")) {
        return new Response(JSON.stringify({ data: [{ company: "Spirica" }] }));
      }
      return new Response(JSON.stringify({ error: "boom" }), { status: 500 });
    }));
    window.history.replaceState(null, "", construireDansContratHref("Inconnu::Fantôme"));
    try {
      renderStudio();
      await waitFor(() => expect(window.location.search).toBe(""));
      expect(screen.queryByText(/Univers repris de la fiche contrat/)).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      window.history.replaceState(null, "", "/");
    }
  });
});

