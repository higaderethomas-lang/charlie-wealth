// @vitest-environment node
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import * as XLSX from "xlsx";
import { createPg, applySchema } from "@/lib/db/engine";
import { fakeIsin, insertFunds } from "@/test/fixtures/fakeFunds";

let pg: PGlite;
vi.mock("@/lib/db/engine", async (orig) => ({
  ...(await orig<typeof import("@/lib/db/engine")>()),
  getPg: () => Promise.resolve(pg),
}));

import { GET as lister, POST as ajouter, DELETE as retirer } from "@/app/api/gamme/route";
import { GET as propositions } from "@/app/api/gamme/propositions/route";
import { POST as deposer, DELETE as revenir } from "@/app/api/gamme/liste/route";
import { POST as valider } from "@/app/api/gamme/liste/valider/route";
import { viderSessionsGamme } from "@/lib/gamme/session";

const URL_LOCALE = "http://localhost:3000/api/gamme";
const CLE = "Assureur Test::Contrat Vie";
const F1 = { isin: fakeIsin("FR", 940001), name: "Fonds 1", product_type: "opcvm", currency: "EUR", performance_1y: 5 };
const INCONNU = fakeIsin("LU", 940002);
const ancienne = process.env.ANTHROPIC_API_KEY;

const req = (path: string, method: string, body?: BodyInit, headers: Record<string, string> = {}) =>
  new Request(`${URL_LOCALE}${path}`, { method, body, headers });
const jsonReq = (path: string, method: string, corps: unknown, headers: Record<string, string> = {}) =>
  req(path, method, JSON.stringify(corps), { "content-type": "application/json", ...headers });
const DISTANT = { origin: "https://exemple.com" };

function classeur(lignes: string[][], nom = "liste.xlsx"): File {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(lignes), "UC");
  const octets = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  return new File([new Uint8Array(octets)], nom);
}
function formulaire(f: File, cle = CLE) {
  const fd = new FormData();
  fd.set("fichier", f);
  fd.set("cle", cle);
  return fd;
}

beforeAll(async () => {
  pg = await createPg();
  await applySchema(pg, { seed: false });
  await insertFunds(pg, [F1]);
  await pg.query(
    `INSERT INTO investissement_av_lux_eligibility (isin, company_name, contract_name) VALUES ($1, 'Assureur Test', 'Contrat Vie')`,
    [F1.isin],
  );
}, 300_000);
afterAll(async () => {
  await pg.close();
  if (ancienne === undefined) delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY = ancienne;
});
beforeEach(async () => {
  delete process.env.ANTHROPIC_API_KEY;
  viderSessionsGamme();
  await pg.exec("DELETE FROM gamme_contrats; DELETE FROM parametres;");
});

describe("origine", () => {
  it("refuse les écritures depuis une autre origine", async () => {
    expect((await ajouter(jsonReq("", "POST", { assureur: "A", contrat: "B", origine: "manuel" }, DISTANT))).status).toBe(403);
    expect((await retirer(req(`?cle=${encodeURIComponent(CLE)}`, "DELETE", undefined, DISTANT))).status).toBe(403);
    expect((await deposer(req("/liste", "POST", formulaire(classeur([["Code"], [F1.isin]])), DISTANT))).status).toBe(403);
    expect((await valider(jsonReq("/liste/valider", "POST", { jeton: "x" }, DISTANT))).status).toBe(403);
    expect((await revenir(req(`/liste?cle=${encodeURIComponent(CLE)}`, "DELETE", undefined, DISTANT))).status).toBe(403);
  });
});

describe("gamme", () => {
  it("ajoute, liste et retire un contrat", async () => {
    const r = await ajouter(jsonReq("", "POST", { assureur: "Assureur Test", contrat: "Contrat Vie", origine: "catalogue" }));
    expect(await r.json()).toEqual({ cle: CLE });
    const l = await (await lister()).json();
    expect(l.data.map((g: { cle: string }) => g.cle)).toEqual([CLE]);
    expect((await retirer(req(`?cle=${encodeURIComponent(CLE)}`, "DELETE"))).status).toBe(200);
    expect((await (await lister()).json()).data).toEqual([]);
  });
  it("409 pour un contrat manuel déjà au catalogue", async () => {
    const r = await ajouter(jsonReq("", "POST", { assureur: "assureur test", contrat: "CONTRAT VIE", origine: "manuel" }));
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ code: "existe", proposition: { cle: CLE } });
  });
  it("400 pour un nom vide", async () => {
    expect((await ajouter(jsonReq("", "POST", { assureur: " ", contrat: "X", origine: "manuel" }))).status).toBe(400);
  });
  it("liste les propositions", async () => {
    const p = await (await propositions()).json();
    expect(p.data.some((x: { cle: string }) => x.cle === CLE)).toBe(true);
  });
});

describe("liste d'UC", () => {
  beforeEach(async () => {
    await ajouter(jsonReq("", "POST", { assureur: "Assureur Test", contrat: "Contrat Vie", origine: "catalogue" }));
  });

  it("aperçu, validation, puis retour au catalogue", async () => {
    const f = classeur([["Libellé", "Code"], ["Un", F1.isin], ["Deux", INCONNU], ["Total", "2 lignes"]]);
    const r = await deposer(req("/liste", "POST", formulaire(f)));
    expect(r.status).toBe(200);
    const a = await r.json();
    expect(a).toMatchObject({ lus: 2, trouves: 1, nonTrouves: [INCONNU], ignorees: 1, nomFichier: "liste.xlsx" });

    expect((await valider(jsonReq("/liste/valider", "POST", { jeton: a.jeton }))).status).toBe(200);
    const g = (await (await lister()).json()).data[0];
    expect(g).toMatchObject({ listeFichier: "liste.xlsx", ucListe: 2, ucTrouvees: 1 });

    expect((await revenir(req(`/liste?cle=${encodeURIComponent(CLE)}`, "DELETE"))).status).toBe(200);
    expect((await (await lister()).json()).data[0].listeFichier).toBeNull();
  });

  it("422 avec un message clair quand aucune colonne d'ISIN n'est trouvée (sans clé IA)", async () => {
    const r = await deposer(req("/liste", "POST", formulaire(classeur([["Nom", "Pays"], ["Fonds A", "France"], ["Fonds B", "Luxembourg"]]))));
    expect(r.status).toBe(422);
    expect(await r.json()).toEqual({ code: "sans_isin", message: "Aucune colonne d'ISIN trouvée dans ce fichier." });
    const n = (await pg.query<{ n: number }>("SELECT count(*)::int AS n FROM gamme_supports")).rows[0].n;
    expect(n).toBe(0);
  });

  it("accepte une liste d'une seule colonne, sans ligne d'en-tête", async () => {
    const r = await deposer(req("/liste", "POST", formulaire(classeur([[F1.isin], [INCONNU]]))));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ lus: 2, trouves: 1 });
  });

  it("404 pour un contrat absent de la gamme", async () => {
    const r = await deposer(req("/liste", "POST", formulaire(classeur([["Code"], [F1.isin]]), "Autre::Contrat")));
    expect(r.status).toBe(404);
  });

  it("410 pour un jeton inconnu", async () => {
    expect((await valider(jsonReq("/liste/valider", "POST", { jeton: "inconnu" }))).status).toBe(410);
  });
});
