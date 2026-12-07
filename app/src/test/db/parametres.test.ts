// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createPg, applySchema } from "@/lib/db/engine";
import { createDb } from "@/lib/db/query";
import { lireParametre, ecrireParametre, supprimerParametre } from "@/lib/parametres";

let pg: PGlite;
let db: ReturnType<typeof createDb>;
beforeAll(async () => {
  pg = await createPg();
  await applySchema(pg, { seed: false });
  db = createDb(async () => pg);
}, 120_000);
afterAll(async () => { await pg.close(); });

describe("parametres", () => {
  it("écrit puis lit une valeur", async () => {
    await ecrireParametre("k", { a: 1 }, db);
    expect(await lireParametre("k", db)).toEqual({ a: 1 });
  });
  it("réécrire remplace la valeur", async () => {
    await ecrireParametre("k", { a: 1 }, db);
    await ecrireParametre("k", "deux", db);
    expect(await lireParametre("k", db)).toBe("deux");
  });
  it("supprimer puis lire rend null", async () => {
    await ecrireParametre("k2", 1, db);
    await supprimerParametre("k2", db);
    expect(await lireParametre("k2", db)).toBeNull();
  });
});
