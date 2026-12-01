// @vitest-environment node
// Chaque fonction SQL appelée par l'application tourne sur la base locale (schéma +
// données de référence + 50 fonds fictifs) et rend la forme que lit son appelant.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createPg, applySchema, refreshDerived } from "@/lib/db/engine";
import { createDb, type Db } from "@/lib/db/query";
import { fakeFunds, insertFunds } from "@/test/fixtures/fakeFunds";

let pg: PGlite;
let db: Db;
const funds = fakeFunds(50);
const [a, b, c] = funds.map((f) => f.isin as string);

beforeAll(async () => {
  pg = await createPg();
  await applySchema(pg);
  await insertFunds(pg, funds);
  // Un fonds fictif référencé chez un assureur : les listes d'assureurs et de contrats
  // ne comptent que les fonds présents dans la base du CGP.
  await pg.query(
    `INSERT INTO investissement_av_lux_eligibility (isin, company_name, contract_name, source_url)
     VALUES ($1, 'Assureur Test', 'Contrat Test', 'https://exemple.test')`,
    [a],
  );
  await refreshDerived(pg);
  db = createDb(async () => pg);
}, 300_000);

afterAll(async () => {
  await pg.close();
});

const isObj = (v: unknown) => v !== null && typeof v === "object" && !Array.isArray(v);

const CASES: Array<[string, Record<string, unknown>, (d: unknown) => void]> = [
  ["get_contract_overview", { p_key: "x" }, () => {}],
  ["get_contracts_list", {}, (d) => expect(Array.isArray(d)).toBe(true)],
  ["get_data_freshness", {}, (d) => expect(Array.isArray(d)).toBe(true)],
  ["get_fund_contract_economics", { p_isin: a }, () => {}],
  ["get_fund_insurers", { p_isin: a }, () => {}],
  ["get_insurers_list", {}, (d) => expect((d as unknown[]).length).toBeGreaterThan(0)],
  ["get_management_companies_list", {}, (d) => expect((d as unknown[]).length).toBeGreaterThan(0)],
  ["get_partner_attributes", {}, () => {}],
  ["get_screener_filter_options", {}, (d) => expect(isObj(d)).toBe(true)],
  ["get_similar_funds", { p_isin: a, p_limit: 6 }, () => {}],
  ["inv_fund_correlation", { p_isins: [a, b] }, () => {}],
  ["inv_fund_factor_betas", { p_isins: [a, b] }, () => {}],
  ["inv_funds_search", { q: "monde" }, (d) => expect(Array.isArray(d)).toBe(true)],
  ["inv_nlp_cache_get", { p_key: "k", p_max_age_days: 7 }, (d) => expect(d).toBeNull()],
  ["inv_portfolio_analyze", { p_isins: [a, b, c], p_weights: [40, 30, 30] }, () => {}],
  ["inv_resolve_funds_by_name", { names: [funds[0].name] }, (d) => expect(Array.isArray(d)).toBe(true)],
  ["inv_search_funds_fuzzy", { q: "monde", lim: 10 }, (d) => expect(Array.isArray(d)).toBe(true)],
];

describe("fonctions SQL sur la base locale", () => {
  it.each(CASES)("%s", async (fn, args, check) => {
    const r = await db.rpc(fn, args);
    expect(r.error?.message ?? null).toBeNull();
    check(r.data);
  });

  it("la recherche floue tolère accents et casse", async () => {
    const r = await db.rpc("inv_search_funds_fuzzy", { q: "societe generale", lim: 10 });
    expect(r.error).toBeNull();
    expect((r.data as { isin: string }[]).map((x) => x.isin)).toContain(a);
  });

  it("la recherche par nom, filtrée et comptée comme le fait l'API", async () => {
    const r = await db
      .rpc("inv_funds_search", { q: "societe generale" }, { count: "exact" })
      .select("isin,name,relevance")
      .order("relevance", { ascending: false })
      .range(0, 9);
    expect(r.error).toBeNull();
    expect((r.data as { isin: string }[])[0]?.isin).toBe(a);
  });

  it("la fiche d'un fonds se lit sur la vue CGP", async () => {
    const r = await db.from("investissement_funds_cgp").select("isin, name").eq("isin", a).maybeSingle();
    expect(r.error).toBeNull();
    expect(r.data).toMatchObject({ isin: a });
  });

  it("un ISIN absent rend data null sans erreur", async () => {
    const r = await db.from("investissement_funds").select("isin").eq("isin", "FR0000000000").maybeSingle();
    expect(r).toMatchObject({ data: null, error: null });
  });
});
