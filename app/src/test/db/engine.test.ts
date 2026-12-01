// @vitest-environment node
import { describe, it, expect, afterAll } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPg, applySchema, getPg } from "@/lib/db/engine";

const FONCTIONS = [
  "get_contract_overview", "get_contracts_list", "get_data_freshness",
  "get_fund_contract_economics", "get_fund_insurers", "get_insurers_list",
  "get_management_companies_list", "get_partner_attributes", "get_screener_filter_options",
  "get_similar_funds", "inv_fund_correlation", "inv_fund_factor_betas",
  "inv_funds_search", "inv_nlp_cache_get", "inv_portfolio_analyze",
  "inv_resolve_funds_by_name", "inv_search_funds_fuzzy",
];

describe("moteur PGlite", () => {
  it("applique le schéma sur une base neuve", async () => {
    const pg = await createPg();
    await applySchema(pg, { seed: false });
    const r = await pg.query<{ n: number }>(
      "select count(*)::int as n from information_schema.tables where table_name = 'investissement_funds'",
    );
    expect(r.rows[0].n).toBe(1);
    await pg.close();
  }, 60_000);

  it("expose toutes les fonctions appelées par le code", async () => {
    const pg = await createPg();
    await applySchema(pg, { seed: false });
    const r = await pg.query<{ proname: string }>(
      "select distinct proname from pg_proc where proname = any($1)", [FONCTIONS],
    );
    expect(r.rows.map((x) => x.proname).sort()).toEqual([...FONCTIONS].sort());
    await pg.close();
  }, 60_000);

  it("n'applique qu'une fois", async () => {
    const pg = await createPg();
    await applySchema(pg, { seed: false });
    const avant = await pg.query("select name from schema_version order by name");
    await applySchema(pg, { seed: false });
    const apres = await pg.query("select name from schema_version order by name");
    expect(apres.rows).toEqual(avant.rows);
    await pg.close();
  }, 60_000);

  it("crée le dossier de données s'il n'existe pas (première installation)", async () => {
    const parent = mkdtempSync(join(tmpdir(), "charlie-db-neuf-"));
    const pg = await createPg({ dataDir: join(parent, "data", "pgdata") });
    expect((await pg.query<{ n: number }>("select 1 as n")).rows[0].n).toBe(1);
    await pg.close();
    rmSync(parent, { recursive: true, force: true });
  }, 60_000);

  describe("getPg", () => {
    const dir = mkdtempSync(join(tmpdir(), "charlie-db-"));
    afterAll(async () => {
      await (await getPg()).close();
      rmSync(dir, { recursive: true, force: true });
    });

    it("rend une seule instance même sous appels concurrents", async () => {
      process.env.DATA_DIR = dir;
      const [a, b] = await Promise.all([getPg(), getPg()]);
      expect(a).toBe(b);
      const r = await a.query<{ n: number }>("select count(*)::int as n from schema_version");
      expect(r.rows[0].n).toBeGreaterThan(0);
    }, 300_000);
  });
});
