// @vitest-environment node
// Un dossier de données, un seul processus : PGlite ne verrouille rien, et deux
// instances sur le même dossier perdent des écritures sans le dire.
import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPg, ouvrirBase } from "@/lib/db/engine";

const dossiers: string[] = [];
function dossierNeuf(): string {
  const d = mkdtempSync(join(tmpdir(), "charlie-verrou-"));
  dossiers.push(d);
  return join(d, "pgdata");
}
afterEach(() => {
  for (const d of dossiers.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("verrou du dossier de données", () => {
  it("refuse une seconde ouverture du même dossier, avec un message clair", async () => {
    const dir = dossierNeuf();
    const pg = await createPg({ dataDir: dir });
    await expect(createPg({ dataDir: dir })).rejects.toThrow(/déjà ouvert/);
    await pg.close();
  }, 60_000);

  it("libère le dossier à la fermeture", async () => {
    const dir = dossierNeuf();
    await (await createPg({ dataDir: dir })).close();
    expect(existsSync(`${dir}.lock`)).toBe(false);
    const pg = await createPg({ dataDir: dir });
    await pg.close();
  }, 60_000);

  it("reprend un verrou laissé par un processus disparu", async () => {
    const dir = dossierNeuf();
    writeFileSync(`${dir}.lock`, "999999999");
    const pg = await createPg({ dataDir: dir });
    await pg.close();
  }, 60_000);

  it("un démarrage raté ferme la base au lieu de la laisser ouverte", async () => {
    const dir = dossierNeuf();
    await expect(
      ouvrirBase(dir, async () => {
        throw new Error("migration cassée");
      }),
    ).rejects.toThrow("migration cassée");
    // Fermée, donc le dossier est libre : une nouvelle ouverture passe.
    const pg = await createPg({ dataDir: dir });
    await pg.close();
  }, 60_000);
});
