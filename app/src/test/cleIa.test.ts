// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createPg, applySchema } from "@/lib/db/engine";
import { createDb } from "@/lib/db/query";
import { ecrireParametre, supprimerParametre } from "@/lib/parametres";
import { cleIa, clientIa, invaliderClientIa, masquerCle } from "@/lib/cleIa";

let pg: PGlite;
let db: ReturnType<typeof createDb>;
const ancienne = process.env.ANTHROPIC_API_KEY;
beforeAll(async () => {
  pg = await createPg();
  await applySchema(pg, { seed: false });
  db = createDb(async () => pg);
}, 120_000);
afterAll(async () => { await pg.close(); });
beforeEach(async () => { await supprimerParametre("cle_ia", db); invaliderClientIa(); delete process.env.ANTHROPIC_API_KEY; });
afterEach(() => { if (ancienne === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = ancienne; });

describe("cleIa", () => {
  it("la base l'emporte sur l'environnement", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-env";
    await ecrireParametre("cle_ia", "sk-base", db);
    expect(await cleIa(db)).toBe("sk-base");
  });
  it("sans valeur en base, l'environnement", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-env";
    expect(await cleIa(db)).toBe("sk-env");
  });
  it("chaîne vide en base et rien dans l'environnement : null", async () => {
    await ecrireParametre("cle_ia", "", db);
    expect(await cleIa(db)).toBeNull();
    expect(await clientIa(db)).toBeNull();
  });
  it("le client est recréé quand la clé change", async () => {
    await ecrireParametre("cle_ia", "sk-a", db);
    const a = await clientIa(db);
    expect(await clientIa(db)).toBe(a);
    await ecrireParametre("cle_ia", "sk-b", db);
    expect(await clientIa(db)).not.toBe(a);
  });
  it("masque la clé", () => {
    expect(masquerCle("sk-ant-abcdef1234")).toBe("••••1234");
  });
});
