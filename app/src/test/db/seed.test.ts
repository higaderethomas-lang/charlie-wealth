// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createPg, applySchema } from "@/lib/db/engine";

const TABLES = [
  "investissement_av_contract_terms", "investissement_av_fonds_euros_history",
  "investissement_av_fund_envelope_terms", "investissement_av_insurer_profiles",
  "investissement_av_lux_companies", "investissement_av_lux_eligibility",
  "investissement_index_catalog", "investissement_index_composites",
  "investissement_index_prices", "investissement_benchmark_rules",
  "investissement_fonds_euros_rates", "investissement_management_companies",
];

let pg: PGlite;
beforeAll(async () => {
  pg = await createPg();
  await applySchema(pg);
}, 300_000);
afterAll(async () => {
  await pg.close();
});

const count = async (t: string) =>
  (await pg.query<{ n: number }>(`SELECT count(*)::int AS n FROM "${t}"`)).rows[0].n;

describe("données de référence embarquées", () => {
  it.each(TABLES)("%s est remplie", async (t) => {
    expect(await count(t)).toBeGreaterThan(0);
  });

  it("le référencement est complet", async () => {
    expect(await count("investissement_av_lux_eligibility")).toBe(805146);
  });

  it("aucun fonds, aucun prix de fonds : ce sont les données du CGP", async () => {
    expect(await count("investissement_funds")).toBe(0);
    expect(await count("investissement_fund_prices")).toBe(0);
  });

  it("aucune coordonnée ni note de prospection n'est versée", async () => {
    const r = await pg.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM investissement_management_companies
        WHERE phone IS NOT NULL OR generic_email IS NOT NULL OR email_pattern IS NOT NULL
           OR pitch_note IS NOT NULL OR budget_install IS NOT NULL OR is_target`,
    );
    expect(r.rows[0].n).toBe(0);
  });
});
