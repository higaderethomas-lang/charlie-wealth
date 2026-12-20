import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, cleanup } from "@testing-library/react";

// L'écran /reglages : déposer ses fonds, régler la clé IA, voir et vider la base.
// Le CGP l'ouvre une fois, base vide : il doit comprendre sans aide. `fetch` est
// simulé, aucun appel réseau.

vi.mock("next/navigation", () => ({ usePathname: () => "/reglages", useRouter: () => ({ refresh: () => {}, push: () => {} }) }));

import { phraseResultat } from "@/components/reglages/ApercuDepot";
import ReglagesPage from "@/app/(app)/reglages/page";
import { BaseVideEtat } from "@/components/screener/BaseVideEtat";
import { Rail } from "@/components/chrome/Rail";
import { BrandProvider } from "@/components/BrandProvider";
import { CabinetProvider } from "@/components/CabinetProvider";

type Appel = { url: string; method: string; body: unknown };

const DEPOT = {
  jeton: "jeton-1",
  origine: "charlie",
  correspondance: {
    origine: "charlie",
    lignes: [
      { champ: "isin", colonne: "Code ISIN", source: "texte" },
      { champ: "name", colonne: "Libellé", source: "texte" },
      { champ: "ongoing_charges", colonne: "Frais", source: "pourcent" },
    ],
  },
  colonnesIgnorees: ["Divers"],
  exemples: [
    { isin: "FR0000000001", name: "Fonds Alpha", ongoing_charges: 0.0185 },
    { isin: "FR0000000002", name: "Fonds Beta", ongoing_charges: 0.012 },
  ],
  bilan: { lus: 4, nouveaux: 4, dejaEnBase: 0, absents: 0, ecartes: { isin_absent: 2 } },
  alertes: [] as { champ: string; mediane: number; proposition?: string }[],
  entetes: ["Code ISIN", "Libellé", "Frais", "Divers"],
  dateDonnees: "2026-11-30",
};

let appels: Appel[] = [];
let depot: typeof DEPOT = DEPOT;
let etatBase = { nbFonds: 0, dernierDepot: null as null | { nomFichier: string; le: string; dateDonnees: string | null }, aRafraichir: false };
let cle = { presente: false, masquee: null as string | null, source: null as string | null };

function repondre(corps: unknown, status = 200) {
  return new Response(JSON.stringify(corps), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  appels = [];
  depot = DEPOT;
  etatBase = { nbFonds: 0, dernierDepot: null, aRafraichir: false };
  cle = { presente: false, masquee: null, source: null };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      let body: unknown = init?.body;
      if (typeof body === "string") body = JSON.parse(body);
      appels.push({ url, method, body });
      if (url === "/api/reglages/depot" && method === "POST") return repondre(depot);
      if (url === "/api/reglages/depot/valider" && method === "POST") {
        etatBase = { nbFonds: 4, dernierDepot: { nomFichier: "export.csv", le: "2026-12-07T10:00:00.000Z", dateDonnees: "2026-11-30" }, aRafraichir: false };
        return repondre({ ajoutes: 4, misAJour: 0, ecartes: {} });
      }
      if (url === "/api/reglages/base" && method === "GET") return repondre(etatBase);
      if (url === "/api/reglages/base" && method === "DELETE") {
        const supprimes = etatBase.nbFonds;
        etatBase = { nbFonds: 0, dernierDepot: null, aRafraichir: false };
        return repondre({ supprimes });
      }
      if (url === "/api/reglages/cle-ia" && method === "GET") return repondre(cle);
      if (url === "/api/reglages/cle-ia" && method === "PUT") {
        cle = { presente: true, masquee: "••••1234", source: "reglages" };
        return repondre(cle);
      }
      return repondre({ code: "inconnu", message: "Route inconnue." }, 404);
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function deposer() {
  const fichier = new File(["isin;nom"], "export.csv", { type: "text/csv" });
  fireEvent.change(screen.getByLabelText("Fichier de fonds"), { target: { files: [fichier] } });
}

describe("écran Réglages", () => {
  it("montre ses trois sections, guide replié", async () => {
    render(<ReglagesPage />);
    expect(screen.getByRole("heading", { name: "Mes fonds" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Intelligence artificielle" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Ma base" })).toBeInTheDocument();
    expect(screen.getByText("Obtenir l'export depuis votre outil de données fonds")).toBeInTheDocument();
    expect(screen.queryByText("Sélectionnez-les tous.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Afficher" }));
    expect(screen.getByText("Sélectionnez-les tous.")).toBeInTheDocument();
    await waitFor(() => expect(appels.some((a) => a.url === "/api/reglages/base")).toBe(true));
  });

  it("dépose un fichier, montre l'aperçu, valide et rafraîchit la base", async () => {
    render(<ReglagesPage />);
    deposer();
    await screen.findByText(/4 fonds lus/);
    expect(screen.getByText("4 fonds lus, 4 nouveaux, 0 déjà dans votre base.")).toBeInTheDocument();
    expect(screen.getByText("Frais courants")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Valider" }));
    await screen.findByText("4 fonds ajoutés, 0 mis à jour.");
    const valider = appels.find((a) => a.url === "/api/reglages/depot/valider");
    expect(valider?.body).toMatchObject({ jeton: "jeton-1", correspondance: { origine: "charlie" } });
    // « Ma base » relue après l'écriture.
    await screen.findByText(/^4 fonds\./);
  });

  it("fichier du mois : propose de retirer les fonds absents, puis fait le bilan", async () => {
    depot = { ...DEPOT, bilan: { ...DEPOT.bilan, absents: 3 } };
    render(<ReglagesPage />);
    deposer();
    const caseRetrait = await screen.findByRole("checkbox", {
      name: "Retirer de votre base les 3 fonds absents de ce fichier (fichier complet du mois)",
    });
    expect(caseRetrait).not.toBeChecked();
    fireEvent.click(caseRetrait);
    fireEvent.click(screen.getByRole("button", { name: "Valider" }));
    await screen.findByText(/fonds ajoutés/);
    expect(appels.find((a) => a.url === "/api/reglages/depot/valider")?.body).toMatchObject({ retirerAbsents: true });
  });

  it("le bilan nomme les fonds retirés et les UC de la gamme encore introuvables", () => {
    expect(phraseResultat({ ajoutes: 2, misAJour: 10, retires: 3, ucGammeIntrouvables: 5 })).toBe(
      "2 fonds ajoutés, 10 mis à jour, 3 retirés. 5 UC de vos listes d'assureur ne sont pas dans ce fichier.",
    );
    expect(phraseResultat({ ajoutes: 1, misAJour: 0, retires: 0, ucGammeIntrouvables: 0 })).toBe("1 fonds ajouté, 0 mis à jour.");
  });

  it("signale une unité douteuse et l'applique à la correspondance envoyée", async () => {
    depot = { ...DEPOT, alertes: [{ champ: "ongoing_charges", mediane: 1.85, proposition: "fraction" }] };
    render(<ReglagesPage />);
    deposer();
    await screen.findByText("Unité douteuse");
    const ligneFrais = () => screen.getByText("Frais courants").closest("tr") as HTMLElement;
    const cellules = () => within(ligneFrais()).getAllByRole("cell").slice(2, 4).map((c) => c.textContent);
    expect(cellules()).not.toEqual(["-", "-"]);
    fireEvent.click(screen.getByRole("button", { name: "Lire en fraction" }));
    // Les exemples lus par le serveur ne valent plus pour l'autre unité.
    expect(cellules()).toEqual(["-", "-"]);
    fireEvent.click(screen.getByRole("button", { name: "Valider" }));
    await screen.findByText("4 fonds ajoutés, 0 mis à jour.");
    const corps = appels.find((a) => a.url === "/api/reglages/depot/valider")?.body as {
      correspondance: { lignes: { champ: string; source: string }[] };
    };
    expect(corps.correspondance.lignes.find((l) => l.champ === "ongoing_charges")?.source).toBe("fraction");
  });

  it("enregistre la clé IA et n'en montre que la fin", async () => {
    render(<ReglagesPage />);
    const champ = await screen.findByLabelText("Clé IA");
    expect(champ).toHaveAttribute("type", "password");
    fireEvent.change(champ, { target: { value: "sk-ant-test-abcd1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Vérifier et enregistrer" }));
    await screen.findByText("Clé enregistrée ••••1234");
    expect(screen.getByRole("button", { name: "Supprimer" })).toBeInTheDocument();
    expect(screen.queryByText(/sk-ant-test-abcd1234/)).not.toBeInTheDocument();
    expect(appels.find((a) => a.method === "PUT")?.body).toEqual({ cle: "sk-ant-test-abcd1234" });
  });

  it("demande confirmation avant de réinitialiser la base", async () => {
    etatBase = { nbFonds: 12, dernierDepot: { nomFichier: "export.csv", le: "2026-12-01T10:00:00.000Z", dateDonnees: "2026-11-30" }, aRafraichir: false };
    render(<ReglagesPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Réinitialiser" }));
    expect(appels.some((a) => a.method === "DELETE")).toBe(false);
    const confirmation = screen.getByText(
      "Supprimer les 12 fonds ? Les données de référence et vos réglages sont conservés.",
    );
    const bloc = confirmation.closest("div")!;
    fireEvent.click(within(bloc).getByRole("button", { name: "Supprimer" }));
    await waitFor(() => expect(appels.some((a) => a.url === "/api/reglages/base" && a.method === "DELETE")).toBe(true));
    await screen.findByText("Aucun fonds dans votre base.");
  });
});

describe("accès à l'écran Réglages", () => {
  it("l'état vide de la recherche mène au dépôt", () => {
    render(<BaseVideEtat />);
    expect(screen.getByText("Aucun fonds dans votre base.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Déposer vos fonds" })).toHaveAttribute("href", "/reglages");
  });

  it("le rail porte un lien Réglages", () => {
    render(
      <BrandProvider>
        <CabinetProvider>
          <Rail />
        </CabinetProvider>
      </BrandProvider>,
    );
    const liens = screen.getAllByRole("link", { name: "Réglages" });
    expect(liens.length).toBeGreaterThan(0);
    for (const l of liens) expect(l).toHaveAttribute("href", "/reglages");
  });
});
