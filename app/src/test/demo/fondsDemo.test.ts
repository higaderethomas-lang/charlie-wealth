// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createPg, applySchema } from "@/lib/db/engine";
import { chargerDemo, isinDemo, cleIsin, nombreFondsDemo, retirerDemo, tableauDemo } from "@/lib/demo/fondsDemo";
import { etatBase } from "@/lib/depot/ecriture";
import { createDb } from "@/lib/db/query";
import { ecrireParametre } from "@/lib/parametres";

let pg: PGlite;
beforeAll(async () => {
  pg = await createPg();
  await applySchema(pg, { seed: false });
}, 120_000);
afterAll(async () => {
  await pg.close();
});

describe("fonds de démonstration", () => {
  it("ISIN fictifs à clé valide, tous distincts", () => {
    expect(isinDemo(1)).toMatch(/^FR99900\d{5}$/);
    expect(Number(isinDemo(1).slice(-1))).toBe(cleIsin(isinDemo(1).slice(0, 11)));
    const isins = tableauDemo().lignes.map((l) => l[2]);
    expect(new Set(isins).size).toBe(isins.length);
  });

  it("chargés par le circuit du dépôt, exploitables par le Portefeuille", async () => {
    const n = await chargerDemo(pg);
    expect(n).toBe(48);
    expect(await nombreFondsDemo(pg)).toBe(48);
    const { rows } = await pg.query<{ n: number; classes: number }>(
      `SELECT count(*)::int AS n, count(DISTINCT asset_class_broad)::int AS classes
         FROM investissement_funds
        WHERE data_source = 'demo' AND data_completeness >= 50
          AND performance_3y IS NOT NULL AND volatility_3y IS NOT NULL`,
    );
    expect(rows[0].n).toBe(48);
    expect(rows[0].classes).toBeGreaterThanOrEqual(5);
    // La démo n'est pas un dépôt : elle ne se note pas comme tel.
    expect((await etatBase(pg)).dernierDepot).toBeNull();
  });

  it("recharger ne double pas ; retirer laisse les autres fonds", async () => {
    await chargerDemo(pg);
    expect(await nombreFondsDemo(pg)).toBe(48);
    await pg.query("INSERT INTO investissement_funds (isin, name, data_source) VALUES ('FR0000000001', 'Fonds du CGP', 'quantalys')");
    expect(await retirerDemo(pg)).toBe(48);
    expect(await nombreFondsDemo(pg)).toBe(0);
    expect((await etatBase(pg)).nbFonds).toBe(1);
    expect((await etatBase(pg)).dernierDepot).toBeNull();
  });

  it("sur une base qui a déjà des fonds : le dernier dépôt du CGP reste intact, avant et après", async () => {
    const depot = { nomFichier: "Export_Quantalys.csv", le: "2026-12-01T10:00:00.000Z", dateDonnees: "2026-11-30" };
    await ecrireParametre("dernier_depot", depot, createDb(async () => pg));
    await chargerDemo(pg);
    expect((await etatBase(pg)).dernierDepot).toEqual(depot);
    await retirerDemo(pg);
    expect((await etatBase(pg)).dernierDepot).toEqual(depot);
  });
});
