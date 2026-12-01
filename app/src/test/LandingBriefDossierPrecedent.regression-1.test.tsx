import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

import { BrandProvider } from "@/components/BrandProvider";
import { CabinetProvider } from "@/components/CabinetProvider";
import { PortfolioStudioProvider } from "@/components/portfolio/PortfolioStudioContext";
import { StudioInputs } from "@/components/portfolio/StudioInputs";
import { EMPTY_PROFILE, type RichClientProfile } from "@/lib/clientProfile";

// Depuis la landing : « je veux créer un portefeuille pour mon client qui a 50
// ans, qui a 100 000 € à placer et qui est averse au risque ». L'atelier pose
// « Prudent », mais pas PAR-DESSUS le dossier précédent resté en localStorage :
// sinon le conseiller lirait un profil prudent qui, dans la même carte :
//   — tolère une perte de 20 % ;
//   — renforce ses positions à la baisse ;
//   — veut des actions et du private equity ;
//   — vise l'Amérique du Nord et les marchés émergents.
// Une seule de ces lignes viendrait de sa phrase. Les autres décriraient quelqu'un
// d'autre, et rien à l'écran ne le dirait.
//
// Doctrine retenue (lib/dossier) : TOUT PROMPT SOUMIS FAIT TABLE RASE, puis la
// phrase remplit. D'où qu'il vienne — la landing ou la zone de demande de
// l'onglet. Ce que la phrase ne dit pas reste VIDE : on n'hérite pas, et on
// n'invente pas davantage. Entre deux prompts, rien n'est effacé.

/** Le dossier précédent, tel qu'il attend dans le stockage partagé. */
const DOSSIER_PRECEDENT: RichClientProfile = {
  ...EMPTY_PROFILE,
  age: 38,
  amount_eur: 500_000,
  horizon_years: 20,
  risk_profile: "dynamique",
  perte_max: "20",
  reaction_baisse: "renforcer",
  asset_classes: ["actions", "private_equity", "multi_actifs"],
  geographies: ["amerique_nord", "emergents"],
  experience: "experimente",
};

const PHRASE =
  "Je veux créer un portefeuille pour mon client qui a 50 ans, qui a 100 000 € à placer et qui est averse au risque.";

/** Ce que le modèle lit de cette phrase, et RIEN de plus. */
const LU = {
  profile: { age: 50, amount_eur: 100000, risk_profile: "prudent" },
  portfolio: {},
};

function stubBrief() {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      const u = String(url);
      if (u.includes("/api/portfolio/brief")) {
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(LU) });
      }
      // Référentiel vide mais RÉPONDU : la lecture de l'adresse attend la fin du
      // chargement de l'univers (sans quoi les noms cités seraient perdus), et
      // un échec ferait patienter le temps des deux tentatives de reprise.
      if (u.includes("/api/screener/")) {
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ data: [] }) });
      }
      // Tout le reste hors ligne : le moteur retomberait sur l'univers d'exemple,
      // mais ce test s'arrête avant de construire.
      return Promise.reject(new Error("hors ligne"));
    }),
  );
}

/** Profil partagé après application : c'est lui qui part au moteur. */
function profilPartage(): RichClientProfile {
  return JSON.parse(localStorage.getItem("charlie_client_profile") ?? "{}") as RichClientProfile;
}

describe("phrase venue de la landing — le dossier précédent ne déteint pas", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("charlie_client_profile", JSON.stringify(DOSSIER_PRECEDENT));
    window.history.replaceState(null, "", `/portefeuille?q=${encodeURIComponent(PHRASE)}`);
    stubBrief();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", "/");
  });

  it("garde ce que la phrase dit, et RIEN du client précédent", async () => {
    render(
      <BrandProvider>
        <CabinetProvider>
          <PortfolioStudioProvider>
            <StudioInputs />
          </PortfolioStudioProvider>
        </CabinetProvider>
      </BrandProvider>,
    );

    await waitFor(() => expect(profilPartage().risk_profile).toBe("prudent"));
    const p = profilPartage();

    // Ce que la phrase dit.
    expect(p.age).toBe(50);
    expect(p.amount_eur).toBe(100000);

    // Ce qu'elle ne dit pas : vide, pas hérité.
    expect(p.perte_max).toBeNull();
    expect(p.reaction_baisse).toBeNull();
    expect(p.asset_classes).toEqual([]);
    expect(p.geographies).toEqual([]);
    expect(p.horizon_years).toBeNull();
    expect(p.experience).toBeNull();
  });

  it("la phrase reste à l'écran, intégrale et modifiable", async () => {
    render(
      <BrandProvider>
        <CabinetProvider>
          <PortfolioStudioProvider>
            <StudioInputs />
          </PortfolioStudioProvider>
        </CabinetProvider>
      </BrandProvider>,
    );

    const champ = (await screen.findByLabelText(
      "Décrire le client et le portefeuille",
    )) as HTMLTextAreaElement;
    await waitFor(() => expect(champ.value).toBe(PHRASE));
  });

  it("même table rase pour un prompt tapé DANS l'onglet, pas seulement depuis la landing", async () => {
    // Le cas du conseiller qui règle un dossier le matin, puis décrit un autre
    // client l'après-midi sans repasser par la landing. C'est le même geste, il
    // doit produire le même effet.
    window.history.replaceState(null, "", "/portefeuille");
    render(
      <BrandProvider>
        <CabinetProvider>
          <PortfolioStudioProvider>
            <StudioInputs />
          </PortfolioStudioProvider>
        </CabinetProvider>
      </BrandProvider>,
    );

    // Le dossier précédent est bien en place avant qu'on écrive quoi que ce soit.
    expect(profilPartage().risk_profile).toBe("dynamique");

    const champ = await screen.findByLabelText("Décrire le client et le portefeuille");
    fireEvent.change(champ, { target: { value: PHRASE } });
    fireEvent.click(screen.getAllByText("Construire")[0]);

    await waitFor(() => expect(profilPartage().risk_profile).toBe("prudent"));
    const p = profilPartage();
    expect(p.age).toBe(50);
    expect(p.amount_eur).toBe(100000);
    expect(p.perte_max).toBeNull();
    expect(p.reaction_baisse).toBeNull();
    expect(p.asset_classes).toEqual([]);
    expect(p.geographies).toEqual([]);
    expect(p.experience).toBeNull();
  });

  it("les fonds choisis au screener SURVIVENT à la demande", async () => {
    // Seule exception à la table rase : les supports
    // arrivés par une navigation explicite (`?isins=`, la barre de sélection du
    // screener). Ce ne sont pas des reliquats d'un autre dossier — c'est un
    // geste que le conseiller vient de faire, quelques secondes plus tôt.
    // Sans cette exception, « je choisis mes fonds puis je décris mon client »
    // effacerait les fonds : de la ressaisie pure.
    sessionStorage.setItem(
      "charlie_comparison",
      JSON.stringify([{ isin: "IE00B4L5Y983", name: "iShares Core MSCI World" }]),
    );
    window.history.replaceState(null, "", "/portefeuille?isins=IE00B4L5Y983");
    render(
      <BrandProvider>
        <CabinetProvider>
          <PortfolioStudioProvider>
            <StudioInputs />
          </PortfolioStudioProvider>
        </CabinetProvider>
      </BrandProvider>,
    );

    // Les rubriques sont repliées par défaut : on ouvre celle des supports
    // imposés, sinon leur contenu n'est pas monté et le test ne verrait rien.
    const ouvrirSupports = async () => {
      const titre = await screen.findByText("Supports imposés");
      fireEvent.click(titre);
    };
    await ouvrirSupports();
    expect(await screen.findByText(/iShares Core MSCI World/)).toBeTruthy();

    const champ = await screen.findByLabelText("Décrire le client et le portefeuille");
    fireEvent.change(champ, { target: { value: PHRASE } });
    fireEvent.click(screen.getAllByText("Construire")[0]);

    // La phrase a bien fait table rase du PROFIL…
    await waitFor(() => expect(profilPartage().risk_profile).toBe("prudent"));
    expect(profilPartage().perte_max).toBeNull();
    // …mais le fonds choisi, lui, est toujours là.
    expect(screen.getByText(/iShares Core MSCI World/)).toBeTruthy();
  });

  it("ne construit pas d'office : le conseiller relit avant de lancer", async () => {
    render(
      <BrandProvider>
        <CabinetProvider>
          <PortfolioStudioProvider>
            <StudioInputs />
          </PortfolioStudioProvider>
        </CabinetProvider>
      </BrandProvider>,
    );

    await waitFor(() => expect(profilPartage().risk_profile).toBe("prudent"));
    // L'écran de réglages, pas un résultat qu'on n'a pas demandé.
    expect(screen.getByRole("heading", { name: "Profil client" })).toBeTruthy();
  });
});
