import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

import { BrandProvider } from "@/components/BrandProvider";
import { CabinetProvider } from "@/components/CabinetProvider";
import { PortfolioStudioProvider } from "@/components/portfolio/PortfolioStudioContext";
import { StudioInputs } from "@/components/portfolio/StudioInputs";
import { StudioResults } from "@/components/portfolio/StudioResults";

// La demande en langage naturel : le CGP écrit son dossier, les deux blocs se
// remplissent et le portefeuille se construit sans qu'il ait rien retapé. C'est
// la promesse de l'écran ; elle tient à ce que le calcul parte des valeurs
// VOULUES et non de l'état pas encore propagé par React.

const BRIEF = {
  profile: { age: 52, risk_profile: "prudent", horizon_years: 10, amount_eur: 300000 },
  portfolio: { maxAssets: 6, exclusions: ["fossiles"], sriMax: 3 },
};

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

/** Répond au parseur de demande ; tout le reste échoue → univers d'exemple. */
function stubBrief(reponse: { ok: boolean; status?: number; body: unknown }) {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      if (String(url).includes("/api/portfolio/brief")) {
        return Promise.resolve({
          ok: reponse.ok,
          status: reponse.status ?? 200,
          json: () => Promise.resolve(reponse.body),
        });
      }
      return Promise.reject(new Error("hors ligne"));
    }),
  );
}

function ecrireDemande(texte: string) {
  const champ = screen.getByLabelText("Décrire le client et le portefeuille");
  fireEvent.change(champ, { target: { value: texte } });
  fireEvent.click(screen.getAllByText("Construire")[0]);
}

describe("demande en langage naturel de l'atelier", () => {
  beforeEach(() => {
    if (typeof localStorage !== "undefined") localStorage.clear();
    if (typeof sessionStorage !== "undefined") sessionStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("remplit les deux blocs et construit dans la foulée", async () => {
    stubBrief({ ok: true, body: BRIEF });
    renderStudio();
    ecrireDemande("Client de 52 ans, prudent, 300 k€ sur 10 ans. 6 lignes au plus, sans fossiles.");

    // Le portefeuille est construit sans autre geste.
    expect(await screen.findByText("Détail des supports")).toBeTruthy();

    // Bloc 2 — le profil porte ce qui a été dit. Les sections s'ouvrent à la
    // demande : on déplie « Le client » pour lire l'âge.
    fireEvent.click(screen.getByText("Le client"));
    await waitFor(() => {
      const age = screen.getByPlaceholderText("ex : 45") as HTMLInputElement;
      expect(age.value).toBe("52");
    });

    // Bloc 3 — les réglages aussi, et ils restent modifiables.
    fireEvent.click(screen.getByText("Structure"));
    const maxSupports = screen.getByLabelText("Supports au maximum") as HTMLInputElement;
    expect(maxSupports.value).toBe("6");
    fireEvent.change(maxSupports, { target: { value: "8" } });
    expect((screen.getByLabelText("Supports au maximum") as HTMLInputElement).value).toBe("8");
  });

  it("remplit quand même les blocs quand le service d'analyse est en panne", async () => {
    stubBrief({ ok: false, status: 503, body: { error: "Service d'analyse indisponible" } });
    renderStudio();
    ecrireDemande("Client de 52 ans, prudent, 300 k€ sur 10 ans.");

    // Le lexique lit ce qui est explicitement écrit : le CGP ne retape rien,
    // même sans modèle. C'était l'écran vide auparavant.
    await waitFor(() =>
      expect(screen.getByText("Demande lue mot à mot. Vérifiez les blocs, puis construisez.")).toBeTruthy(),
    );
    fireEvent.click(screen.getByText("Le client"));
    await waitFor(() => {
      const age = screen.getByPlaceholderText("ex : 45") as HTMLInputElement;
      expect(age.value).toBe("52");
    });

    // On ne part PAS sur un résultat : la lecture dégradée se relit d'abord.
    expect(screen.queryByText("Détail des supports")).toBeNull();
    // La demande reste à l'écran : on ne fait pas retaper au conseiller.
    expect((screen.getByLabelText("Décrire le client et le portefeuille") as HTMLTextAreaElement).value)
      .toContain("300 k€");
    // Et les blocs restent utilisables à la main.
    expect(screen.getByRole("heading", { name: "Portefeuille" })).toBeTruthy();
  });

  it("dit quoi faire quand la panne rencontre une phrase dont rien ne se lit", async () => {
    stubBrief({ ok: false, status: 503, body: { error: "Service d'analyse indisponible" } });
    renderStudio();
    // Aucune grandeur explicite : le lexique n'a rien à offrir, l'aveu reste dû.
    ecrireDemande("Il me faudrait quelque chose pour ce dossier.");

    // 🛑 L'aveu doit s'ANNONCER, pas seulement s'afficher : il n'existe qu'après
    // le clic, et sans région vivante un 5xx passager laissait un écran muet et
    // un bouton qui paraissait mort. Il porte en plus une porte de sortie, la
    // panne étant presque toujours passagère.
    const alerte = await waitFor(() => screen.getByRole("alert"));
    expect(alerte.textContent).toContain("Demande non lue. Renseignez les blocs ci-dessous.");
    expect(within(alerte).getByRole("button", { name: "Réessayer" })).toBeTruthy();
    expect(alerte.closest("[aria-live]")).not.toBeNull();
  });

  it("relaie le message du serveur quand c'est la demande qui est en cause", async () => {
    stubBrief({ ok: false, status: 400, body: { error: "Aucune demande à analyser" } });
    renderStudio();
    ecrireDemande("...");
    await waitFor(() => expect(screen.getByText("Aucune demande à analyser")).toBeTruthy());
  });
});
