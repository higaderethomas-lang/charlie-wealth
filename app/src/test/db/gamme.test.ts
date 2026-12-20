// @vitest-environment node
// La gamme du cabinet : une liste d'UC déposée remplace celle du catalogue public pour
// son contrat, sans jamais toucher au catalogue. Tout ce qui lisait le catalogue lit
// l'éligibilité effective.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createPg, applySchema, refreshDerived } from "@/lib/db/engine";
import { reinitialiserFonds } from "@/lib/depot/ecriture";
import { fakeIsin, insertFunds } from "@/test/fixtures/fakeFunds";

let pg: PGlite;

const CLE = "Assureur Test::Contrat Vie";
const fonds = (n: number) => ({
  isin: fakeIsin("FR", 910000 + n),
  name: `Fonds ${n}`,
  product_type: "opcvm",
  currency: "EUR",
  asset_class_broad: "equity",
  sri: 4,
  ongoing_charges: 0.015,
  performance_1y: 5,
});
const F1 = fonds(1);
const F2 = fonds(2);
const INCONNU = fonds(3);

async function contratsDe(isin: string): Promise<string[]> {
  const { rows } = await pg.query<{ contracts: string[] | null }>(
    "SELECT contracts FROM investissement_funds_cgp_ref WHERE isin = $1",
    [isin],
  );
  return rows[0]?.contracts ?? [];
}

async function deposer(isins: string[]) {
  await pg.query(
    `INSERT INTO gamme_contrats (cle, assureur, contrat, origine, liste_fichier, liste_le)
     VALUES ($1, 'Assureur Test', 'Contrat Vie', 'catalogue', 'liste.xlsx', now())`,
    [CLE],
  );
  for (const i of isins) await pg.query("INSERT INTO gamme_supports (cle, isin) VALUES ($1, $2)", [CLE, i]);
  await refreshDerived(pg);
}

beforeAll(async () => {
  pg = await createPg();
  await applySchema(pg, { seed: false });
  await insertFunds(pg, [F1, F2]);
  for (const f of [F1, F2])
    await pg.query(
      `INSERT INTO investissement_av_lux_eligibility (isin, company_name, contract_name, source_url)
       VALUES ($1, 'Assureur Test', 'Contrat Vie', 'https://exemple.test')`,
      [f.isin],
    );
  await refreshDerived(pg);
}, 300_000);

afterAll(async () => {
  await pg?.close();
});

beforeEach(async () => {
  await pg.exec("DELETE FROM gamme_contrats");
  await refreshDerived(pg);
});

describe("éligibilité effective", () => {
  it("la liste déposée remplace le catalogue", async () => {
    await deposer([F2.isin, INCONNU.isin]);
    expect(await contratsDe(F1.isin)).not.toContain(CLE);
    expect(await contratsDe(F2.isin)).toContain(CLE);
  });

  it("sans liste déposée, le catalogue fait foi", async () => {
    await pg.query(
      `INSERT INTO gamme_contrats (cle, assureur, contrat, origine) VALUES ($1, 'Assureur Test', 'Contrat Vie', 'catalogue')`,
      [CLE],
    );
    await refreshDerived(pg);
    expect(await contratsDe(F1.isin)).toContain(CLE);
    expect(await contratsDe(F2.isin)).toContain(CLE);
  });

  it("retirer la liste fait revenir le catalogue", async () => {
    await deposer([F2.isin]);
    expect(await contratsDe(F1.isin)).not.toContain(CLE);
    await pg.query("DELETE FROM gamme_contrats WHERE cle = $1", [CLE]);
    await refreshDerived(pg);
    expect(await contratsDe(F1.isin)).toContain(CLE);
  });

  it("le catalogue n'est jamais touché", async () => {
    const avant = (await pg.query<{ n: number }>("SELECT count(*)::int AS n FROM investissement_av_lux_eligibility")).rows[0].n;
    await deposer([F2.isin]);
    await pg.query("DELETE FROM gamme_contrats");
    const apres = (await pg.query<{ n: number }>("SELECT count(*)::int AS n FROM investissement_av_lux_eligibility")).rows[0].n;
    expect(apres).toBe(avant);
  });

  it("la fraîcheur et la réfutation PER lisent la liste déposée", async () => {
    await insertFunds(pg, [INCONNU]);
    await deposer([INCONNU.isin]);
    const { rows } = await pg.query<{ r: boolean }>(
      "SELECT reference_chez_un_assureur AS r FROM investissement_fund_freshness WHERE isin = $1",
      [INCONNU.isin],
    );
    expect(rows[0].r).toBe(true);
    await pg.query("SELECT inv_refresh_per_refute()");
    const per = await pg.query<{ p: boolean }>(
      "SELECT per_refute_par_referencement AS p FROM investissement_funds WHERE isin = $1",
      [INCONNU.isin],
    );
    // Référencé dans un contrat, aucun PER : le référencement réfute l'éligibilité PER.
    expect(per.rows[0].p).toBe(true);
    await pg.query("DELETE FROM investissement_funds WHERE isin = $1", [INCONNU.isin]);
  });
});

describe("la gamme est le travail du CGP", () => {
  it("survit à la réinitialisation des fonds, et un ISIN non trouvé est rapproché après import", async () => {
    await deposer([F2.isin, INCONNU.isin]);
    await reinitialiserFonds(pg);
    const n = (await pg.query<{ n: number }>("SELECT count(*)::int AS n FROM gamme_supports")).rows[0].n;
    expect(n).toBe(2);
    await insertFunds(pg, [F1, F2, INCONNU]);
    await refreshDerived(pg);
    expect(await contratsDe(INCONNU.isin)).toContain(CLE);
    expect(await contratsDe(F1.isin)).not.toContain(CLE);
  });
});

describe("référentiel de contrats", () => {
  it("est chargé par les migrations", async () => {
    const { rows } = await pg.query<{ confiance: string | null; n: number }>(
      "SELECT confiance, count(*)::int AS n FROM gamme_referentiel_contrats GROUP BY confiance",
    );
    const par = Object.fromEntries(rows.map((r) => [r.confiance ?? "", r.n]));
    expect(rows.reduce((s, r) => s + r.n, 0)).toBe(1196);
    expect(par["sûr"]).toBe(284);
    expect(par["probable"]).toBe(397);
  });
});

describe("migration 008", () => {
  it("renomme la vue d'une base qui avait joué l'ancienne 005, et la réfutation PER suit", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const base = await createPg();
    await applySchema(base, { seed: false });
    // État d'une base passée par l'ancienne 005 : vue sans préfixe, fonction qui la lit.
    await base.exec(`ALTER VIEW investissement_eligibilite_effective RENAME TO eligibilite_effective`);
    const def = (await base.query<{ d: string }>(
      "SELECT pg_get_functiondef('inv_refresh_per_refute'::regproc) AS d",
    )).rows[0].d;
    await base.exec(def.replaceAll("investissement_eligibilite_effective", "eligibilite_effective"));

    await base.exec(readFileSync(join(process.cwd(), "db/migrations/008_eligibilite_prefixe.sql"), "utf8"));
    const vues = (await base.query<{ n: string }>(
      "SELECT viewname AS n FROM pg_views WHERE viewname LIKE '%eligibilite_effective'",
    )).rows.map((r) => r.n);
    expect(vues).toEqual(["investissement_eligibilite_effective"]);
    await expect(base.query("SELECT inv_refresh_per_refute()")).resolves.toBeTruthy();
    await base.close();
  }, 120_000);
});
