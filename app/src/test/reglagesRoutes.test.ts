// @vitest-environment node
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createPg, applySchema } from "@/lib/db/engine";
import { exportCharlieFictif, ENTETES_CHARLIE } from "./fixtures/exportCharlie";

let pg: PGlite;
vi.mock("@/lib/db/engine", async (orig) => ({
  ...(await orig<typeof import("@/lib/db/engine")>()),
  getPg: () => Promise.resolve(pg),
}));
const verifier = vi.hoisted(() => vi.fn());
vi.mock("@/lib/verifierCle", () => ({ verifierCle: verifier }));

import { POST as deposer } from "@/app/api/reglages/depot/route";
import { POST as valider } from "@/app/api/reglages/depot/valider/route";
import { GET as lireCle, PUT as poserCle } from "@/app/api/reglages/cle-ia/route";
import { GET as lireBase, DELETE as vider } from "@/app/api/reglages/base/route";
import { viderSessions } from "@/lib/depot/session";
import { isinDemo } from "@/lib/demo/fondsDemo";

const URL_LOCALE = "http://localhost:3000/api/reglages";
const ancienne = process.env.ANTHROPIC_API_KEY;

beforeAll(async () => {
  pg = await createPg();
  await applySchema(pg, { seed: false });
}, 120_000);
afterAll(async () => {
  await pg.close();
  if (ancienne === undefined) delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY = ancienne;
});
beforeEach(async () => {
  delete process.env.ANTHROPIC_API_KEY;
  viderSessions();
  verifier.mockReset();
  await pg.query("DELETE FROM investissement_funds");
  await pg.query("DELETE FROM parametres");
});

/** 4 fonds CHARLIE fictifs + 1 ligne dont l'ISIN est vidé. */
function fichierCharlie(): File {
  const texte = Buffer.from(exportCharlieFictif(5)).toString("utf16le").split("\r\n");
  const i = ENTETES_CHARLIE.indexOf("Code ISIN");
  const cellules = texte[5].split(";");
  cellules[i] = "";
  texte[5] = cellules.join(";");
  return new File([Buffer.from(texte.join("\r\n"), "utf16le")], "export.csv");
}
const formulaire = (f: File | null) => {
  const fd = new FormData();
  if (f) fd.set("fichier", f);
  return fd;
};
const post = (path: string, body: BodyInit, headers: Record<string, string> = {}) =>
  new Request(`${URL_LOCALE}${path}`, { method: "POST", body, headers });
const json = (path: string, method: string, corps: unknown, headers: Record<string, string> = {}) =>
  new Request(`${URL_LOCALE}${path}`, {
    method,
    body: JSON.stringify(corps),
    headers: { "content-type": "application/json", ...headers },
  });

describe("/api/reglages", () => {
  it("dépôt CHARLIE : aperçu puis validation", async () => {
    const r = await deposer(post("/depot", formulaire(fichierCharlie())));
    expect(r.status).toBe(200);
    const apercu = await r.json();
    expect(apercu.origine).toBe("charlie");
    expect(apercu.bilan.lus).toBe(4);
    expect(apercu.bilan.nouveaux).toBe(4);
    expect(apercu.bilan.dejaEnBase).toBe(0);
    expect(apercu.bilan.ecartes.isin_absent).toBe(1);
    expect(apercu.exemples).toHaveLength(2);

    const v = await valider(json("/depot/valider", "POST", { jeton: apercu.jeton, correspondance: apercu.correspondance }));
    expect(v.status).toBe(200);
    const res = await v.json();
    expect(res.ajoutes).toBe(4);
    expect(res.ecartes.isin_absent).toBe(1);

    const base = await (await lireBase()).json();
    expect(base.nbFonds).toBe(4);
    expect(base.dernierDepot.nomFichier).toBe("export.csv");
  });

  it("fichier du mois : l'aperçu compte les fonds absents, la validation les retire sur demande", async () => {
    await pg.query("INSERT INTO investissement_funds (isin, name, data_source) VALUES ('FR0000000018', 'Ancien fonds', 'charlie')");
    const apercu = await (await deposer(post("/depot", formulaire(fichierCharlie())))).json();
    expect(apercu.bilan.absents).toBe(1);
    const v = await valider(
      json("/depot/valider", "POST", { jeton: apercu.jeton, correspondance: apercu.correspondance, retirerAbsents: true }),
    );
    const res = await v.json();
    expect(res).toMatchObject({ ajoutes: 4, retires: 1, ucGammeIntrouvables: 0 });
    expect((await pg.query("SELECT 1 FROM investissement_funds WHERE isin = 'FR0000000018'")).rows).toHaveLength(0);
  });

  it("sans la case cochée, les fonds absents restent", async () => {
    await pg.query("INSERT INTO investissement_funds (isin, name, data_source) VALUES ('FR0000000018', 'Ancien fonds', 'charlie')");
    const apercu = await (await deposer(post("/depot", formulaire(fichierCharlie())))).json();
    const res = await (await valider(json("/depot/valider", "POST", { jeton: apercu.jeton, correspondance: apercu.correspondance }))).json();
    expect(res.retires).toBe(0);
    expect((await pg.query("SELECT 1 FROM investissement_funds WHERE isin = 'FR0000000018'")).rows).toHaveLength(1);
  });

  it("format inconnu sans clé IA : lu d'après les noms de colonnes, puis validé par le CGP", async () => {
    const csv = [
      "Fund name;ISIN code;Currency;Ongoing charges;1Y return;Management company",
      `Alpha Monde;${isinDemo(1)};EUR;1,2 %;8,5 %;Gestion A`,
      `Beta Crédit;${isinDemo(2)};EUR;0,6 %;3,1 %;Gestion B`,
    ].join("\n");
    const r = await deposer(post("/depot", formulaire(new File([csv], "autre.csv"))));
    expect(r.status).toBe(200);
    const d = await r.json();
    expect(d.origine).toBe("manuelle");
    expect(d.note).toMatch(/noms de colonnes/);
    expect(d.bilan.lus).toBe(2);
    expect(d.exemples[0]).toMatchObject({ name: "Alpha Monde", ongoing_charges: 0.012, performance_1y: 8.5 });

    const v = await valider(post("/depot/valider", JSON.stringify({ jeton: d.jeton, correspondance: d.correspondance })));
    expect(v.status).toBe(200);
    expect((await v.json()).ajoutes).toBe(2);
    const { rows } = await pg.query<{ data_source: string }>("SELECT DISTINCT data_source FROM investissement_funds");
    expect(rows).toEqual([{ data_source: "import" }]);
  });

  it("format sans aucune colonne reconnue : aperçu vide à compléter, rien d'écrit", async () => {
    const r = await deposer(post("/depot", formulaire(new File(["a;b\n1;2\n"], "inconnu.csv"))));
    expect(r.status).toBe(200);
    const d = await r.json();
    expect(d.correspondance.lignes).toEqual([]);
    expect(d.bilan.lus).toBe(0);
    const v = await valider(post("/depot/valider", JSON.stringify({ jeton: d.jeton, correspondance: d.correspondance })));
    expect(v.status).toBe(400);
  });

  it("fichier absent : 400", async () => {
    const r = await deposer(post("/depot", formulaire(null)));
    expect(r.status).toBe(400);
    expect((await r.json()).code).toBe("fichier_absent");
  });

  it("valider deux fois le même jeton : 410 la seconde fois, 4 fonds en base", async () => {
    const apercu = await (await deposer(post("/depot", formulaire(fichierCharlie())))).json();
    const corps = { jeton: apercu.jeton, correspondance: apercu.correspondance };
    expect((await valider(json("/depot/valider", "POST", corps))).status).toBe(200);
    const second = await valider(json("/depot/valider", "POST", corps));
    expect(second.status).toBe(410);
    expect(await second.json()).toEqual({
      code: "depot_expire",
      message: "Ce dépôt a expiré. Déposez le fichier à nouveau.",
    });
    expect((await (await lireBase()).json()).nbFonds).toBe(4);
  });

  it("jeton inconnu : 410, rien d'écrit", async () => {
    const r = await valider(json("/depot/valider", "POST", { jeton: "inconnu", correspondance: {} }));
    expect(r.status).toBe(410);
    expect((await (await lireBase()).json()).nbFonds).toBe(0);
  });

  it("correspondance corrigée invalide : 400 et la session reste utilisable", async () => {
    const apercu = await (await deposer(post("/depot", formulaire(fichierCharlie())))).json();
    const r = await valider(json("/depot/valider", "POST", { jeton: apercu.jeton, correspondance: { origine: "ia", lignes: [{ champ: "x" }] } }));
    expect(r.status).toBe(400);
    expect((await r.json()).code).toBe("correspondance_invalide");
    expect((await valider(json("/depot/valider", "POST", { jeton: apercu.jeton, correspondance: apercu.correspondance }))).status).toBe(200);
  });

  it("clé IA refusée : 400 cle_refusee, rien d'enregistré", async () => {
    verifier.mockResolvedValue(false);
    const r = await poserCle(json("/cle-ia", "PUT", { cle: "sk-ant-mauvaise" }));
    expect(r.status).toBe(400);
    expect((await r.json()).code).toBe("cle_refusee");
    expect((await (await lireCle()).json()).presente).toBe(false);
  });

  it("clé IA valide : enregistrée, masquée, source reglages ; clé vide : 400", async () => {
    verifier.mockResolvedValue(true);
    expect((await poserCle(json("/cle-ia", "PUT", { cle: "  " }))).status).toBe(400);
    expect((await poserCle(json("/cle-ia", "PUT", { cle: "sk-ant-abcd1234" }))).status).toBe(200);
    expect(await (await lireCle()).json()).toEqual({ presente: true, masquee: "••••1234", source: "reglages", fournisseur: "Anthropic" });
  });

  it("origine distante : 403 sur POST, PUT et DELETE", async () => {
    const mauvaise = { origin: "https://exemple.com" };
    const r = await deposer(post("/depot", formulaire(fichierCharlie()), mauvaise));
    expect(r.status).toBe(403);
    expect((await r.json()).code).toBe("origine_refusee");
    expect((await poserCle(json("/cle-ia", "PUT", { cle: "x" }, mauvaise))).status).toBe(403);
    expect((await vider(new Request(`${URL_LOCALE}/base`, { method: "DELETE", headers: mauvaise }))).status).toBe(403);
    expect(verifier).not.toHaveBeenCalled();
  });

  it("réinitialiser la base : renvoie le nombre de fonds supprimés", async () => {
    const apercu = await (await deposer(post("/depot", formulaire(fichierCharlie())))).json();
    await valider(json("/depot/valider", "POST", { jeton: apercu.jeton, correspondance: apercu.correspondance }));
    const r = await vider(new Request(`${URL_LOCALE}/base`, { method: "DELETE" }));
    expect(await r.json()).toEqual({ supprimes: 4 });
  });
});
