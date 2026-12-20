// @vitest-environment node
// Les bases installées avant le changement de nom gardent l'ancienne valeur de source
// des fonds déposés : la migration 007 la remplace par « charlie ».
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createPg, applySchema } from "@/lib/db/engine";
import { fakeIsin, insertFunds } from "@/test/fixtures/fakeFunds";

describe("migration 007", () => {
  it("remplace l'ancienne valeur de source par charlie, sans toucher aux autres", async () => {
    const pg = await createPg();
    await applySchema(pg, { seed: false });
    const a = fakeIsin("FR", 950001);
    const b = fakeIsin("FR", 950002);
    await insertFunds(pg, [
      { isin: a, name: "A", data_source: "quantx", field_sources: { sri: { source: "quantx", date: "2026-09-30" }, ter: { source: "dici", date: null } } },
      { isin: b, name: "B", data_source: "import", field_sources: { sri: { source: "import", date: null } } },
    ]);
    await pg.exec(readFileSync(join(process.cwd(), "db/migrations/007_source_charlie.sql"), "utf8"));
    const { rows } = await pg.query<{ isin: string; data_source: string; field_sources: Record<string, { source: string }> }>(
      "SELECT isin, data_source, field_sources FROM investissement_funds ORDER BY isin",
    );
    expect(rows[0]).toMatchObject({ data_source: "charlie", field_sources: { sri: { source: "charlie" }, ter: { source: "dici" } } });
    expect(rows[1]).toMatchObject({ data_source: "import", field_sources: { sri: { source: "import" } } });
    await pg.close();
  }, 120_000);

  it("remplace aussi les adresses du catalogue et la mention dans les conditions des contrats", async () => {
    const pg = await createPg();
    await applySchema(pg, { seed: false });
    await pg.exec(`
      INSERT INTO investissement_av_lux_eligibility (isin, company_name, contract_name, source_url) VALUES
        ('FR0000000001', 'A', 'C', 'https://assureur-supports.quantx.com/fonds?id=1'),
        ('FR0000000002', 'A', 'C', 'https://assureur.fr/supports');
      INSERT INTO investissement_av_contract_terms (key, company, contract, notes)
        VALUES ('A::C', 'A', 'C', 'Frais corroborés par plusieurs sources publiques (Quantx, comparateurs).');`);
    await pg.exec(readFileSync(join(process.cwd(), "db/migrations/007_source_charlie.sql"), "utf8"));
    const urls = (await pg.query<{ u: string }>("SELECT source_url AS u FROM investissement_av_lux_eligibility ORDER BY isin")).rows;
    expect(urls.map((r) => r.u)).toEqual(["CHARLIE", "https://assureur.fr/supports"]);
    const n = (await pg.query<{ n: string }>("SELECT notes AS n FROM investissement_av_contract_terms")).rows[0].n;
    expect(n).toBe("Frais corroborés par plusieurs sources publiques (CHARLIE, comparateurs).");
    await pg.close();
  }, 120_000);
});
