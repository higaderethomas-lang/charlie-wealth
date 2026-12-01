import { describe, it, expect, beforeEach, vi } from "vitest";
import { NextRequest } from "next/server";

// `/api/dici/[isin]` relaie `kid_url` sous le garde SSRF, jamais par un simple
// `fetch(…, { redirect: "follow" })` : un 302 depuis l'hôte d'un émetteur (ou un domaine
// expiré racheté) ferait lire au serveur une adresse interne, dont il renverrait le corps. Aucun réseau, aucune base : tout est simulé.

let kidUrl: string | null = "https://emetteur.example/kid.pdf";
let appels: string[] = [];
let reponse: Response | null = null;

vi.mock("@/lib/db", () => ({
  db: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: kidUrl ? { kid_url: kidUrl, name: "Fonds" } : null, error: null }),
        }),
      }),
    }),
  },
}));
vi.mock("@/lib/ssrfGuard", async (orig) => ({
  // `lireBorne` reste le vrai : c'est lui qui lit le corps reçu.
  lireBorne: (await orig<typeof import("@/lib/ssrfGuard")>()).lireBorne,
  safePublicFetch: async (url: string) => {
    appels.push(url);
    return reponse;
  },
}));

import { GET } from "@/app/api/dici/[isin]/route";

const ISIN = "FR0010135103";
const appel = () =>
  GET(new NextRequest(`https://www.charliewealth.fr/api/dici/${ISIN}`), {
    params: Promise.resolve({ isin: ISIN }),
  });

beforeEach(() => {
  kidUrl = "https://emetteur.example/kid.pdf";
  appels = [];
  reponse = new Response("%PDF-1.7 contenu", { status: 200, headers: { "content-type": "application/pdf" } });
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("fetch direct interdit"))));
});

describe("/api/dici/[isin]", () => {
  it("🛑 passe par le garde SSRF, jamais par fetch direct", async () => {
    const res = await appel();
    expect(res.status).toBe(200);
    expect(appels).toEqual(["https://emetteur.example/kid.pdf"]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("une cible refusée par le garde (adresse interne, redirection piégée) répond 502 sans corps relayé", async () => {
    reponse = null;
    const res = await appel();
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("PDF");
  });

  it("sert toujours un PDF, quel que soit le type annoncé par l'émetteur", async () => {
    reponse = new Response("<html>piège</html>", { status: 200, headers: { "content-type": "text/html" } });
    const res = await appel();
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toContain("attachment");
  });

  it("refuse un schéma autre que http(s) avant tout appel", async () => {
    kidUrl = "file:///etc/passwd";
    const res = await appel();
    expect(res.status).toBe(502);
    expect(appels).toEqual([]);
  });
});
