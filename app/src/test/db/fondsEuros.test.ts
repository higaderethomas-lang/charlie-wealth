// @vitest-environment node
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createPg, applySchema } from "@/lib/db/engine";

describe("migration 009 : les supports en euro deviennent des fonds euros", () => {
  it("répare le type et la classe d'une base déjà remplie, sans toucher aux autres fonds", async () => {
    const pg = await createPg();
    await applySchema(pg, { seed: false });
    await pg.exec(`
      INSERT INTO investissement_funds (isin, name, product_type) VALUES ('QUA000000001', 'Fonds euro A', 'support en euro');
      INSERT INTO investissement_funds (isin, name, product_type, asset_class_broad) VALUES ('FR0000000002', 'Fonds B', 'opcvm', 'action');`);
    await pg.exec(readFileSync(join(process.cwd(), "db/migrations/009_fonds_euros.sql"), "utf8"));
    const r = (await pg.query<{ isin: string; product_type: string; asset_class_broad: string; category_normalized: string | null }>(
      "SELECT isin, product_type, asset_class_broad, category_normalized FROM investissement_funds ORDER BY isin",
    )).rows;
    expect(r).toEqual([
      { isin: "FR0000000002", product_type: "opcvm", asset_class_broad: "action", category_normalized: null },
      { isin: "QUA000000001", product_type: "fonds_euros", asset_class_broad: "fonds_euros", category_normalized: "Fonds Euros" },
    ]);
    await pg.close();
  }, 120_000);
});
