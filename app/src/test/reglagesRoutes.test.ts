// @vitest-environment node
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createPg, applySchema } from "@/lib/db/engine";
import { exportQuantalysFictif, ENTETES_QUANTALYS } from "./fixtures/exportQuantalys";

let pg: PGlite;
vi.mock("@/lib/db/engine", async (orig) => ({
  ...(await orig<typeof import("@/lib/db/engine")>()),
  getPg: () => Promise.resolve(pg),
}));
const verifier = vi.hoisted(() => vi.fn());
vi.mock("@/lib/verifierCle", () => ({ verifierCleAnthropic: verifier }));

import { POST as deposer } from "@/app/api/reglages/depot/route";
import { POST as valider } from "@/app/api/reglages/depot/valider/route";
import { GET as lireCle, PUT as poserCle } from "@/app/api/reglages/cle-ia/route";
import { GET as lireBase, DELETE as vider } from "@/app/api/reglages/base/route";
import { viderSessions } from "@/lib/depot/session";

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

/** 4 fonds Quantalys fictifs + 1 ligne dont l'ISIN est vidé. */
function fichierQuantalys(): File {
  const texte = Buffer.from(exportQuantalysFictif(5)).toString("utf16le").split("\r\n");
  const i = ENTETES_QUANTALYS.indexOf("Code ISIN");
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
  it("dépôt Quantalys : aperçu puis validation", async () => {
    const r = await deposer(post("/depot", formulaire(fichierQuantalys())));
    expect(r.status).toBe(200);
    const apercu = await r.json();
    expect(apercu.origine).toBe("quantalys");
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

  it("format inconnu sans clé IA : 422 format_inconnu", async () => {
    const f = new File(["a;b\n1;2\n"], "inconnu.csv");
    const r = await deposer(post("/depot", formulaire(f)));
    expect(r.status).toBe(422);
    const c = await r.json();
    expect(c.code).toBe("format_inconnu");
    expect(c.message).toBe("Ce format n'est pas reconnu. Ajoutez une clé IA plus bas pour qu'il soit lu automatiquement.");
  });

  it("fichier absent : 400", async () => {
    const r = await deposer(post("/depot", formulaire(null)));
    expect(r.status).toBe(400);
    expect((await r.json()).code).toBe("fichier_absent");
  });

  it("valider deux fois le même jeton : 410 la seconde fois, 4 fonds en base", async () => {
    const apercu = await (await deposer(post("/depot", formulaire(fichierQuantalys())))).json();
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
    const apercu = await (await deposer(post("/depot", formulaire(fichierQuantalys())))).json();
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
    expect(await (await lireCle()).json()).toEqual({ presente: true, masquee: "••••1234", source: "reglages" });
  });

  it("origine distante : 403 sur POST, PUT et DELETE", async () => {
    const mauvaise = { origin: "https://exemple.com" };
    const r = await deposer(post("/depot", formulaire(fichierQuantalys()), mauvaise));
    expect(r.status).toBe(403);
    expect((await r.json()).code).toBe("origine_refusee");
    expect((await poserCle(json("/cle-ia", "PUT", { cle: "x" }, mauvaise))).status).toBe(403);
    expect((await vider(new Request(`${URL_LOCALE}/base`, { method: "DELETE", headers: mauvaise }))).status).toBe(403);
    expect(verifier).not.toHaveBeenCalled();
  });

  it("réinitialiser la base : renvoie le nombre de fonds supprimés", async () => {
    const apercu = await (await deposer(post("/depot", formulaire(fichierQuantalys())))).json();
    await valider(json("/depot/valider", "POST", { jeton: apercu.jeton, correspondance: apercu.correspondance }));
    const r = await vider(new Request(`${URL_LOCALE}/base`, { method: "DELETE" }));
    expect(await r.json()).toEqual({ supprimes: 4 });
  });
});
