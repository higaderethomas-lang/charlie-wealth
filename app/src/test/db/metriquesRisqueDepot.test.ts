// @vitest-environment node
// Un fonds déposé n'a pas de série de prix : ses mesures de risque (volatilité, Sharpe,
// perte max) restent visibles, comme ses performances, sauf valeur aberrante.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createPg, applySchema } from "@/lib/db/engine";
import { fakeIsin } from "@/test/fixtures/fakeFunds";
import { ecrireFonds } from "@/lib/depot/ecriture";
import { toFundInput, type FundRow } from "@/lib/allocationInput";

let pg: PGlite;
const META = { source: "import" as const, nomFichier: "export.csv", dateDonnees: "2026-12-01" };
const SAIN = fakeIsin("FR", 810001);
const ABERRANT = fakeIsin("FR", 810002);
const RISQUE = ["volatility_1y", "volatility_3y", "sharpe_1y", "sharpe_3y", "max_drawdown_1y", "max_drawdown_3y"] as const;

beforeAll(async () => {
  pg = await createPg();
  await applySchema(pg, { seed: false });
  await ecrireFonds(
    pg,
    [
      {
        isin: SAIN,
        name: "Fonds fictif actions monde",
        product_type: "opcvm",
        asset_class_broad: "actions",
        performance_1y: 8,
        performance_3y: 25,
        volatility_1y: 11,
        volatility_3y: 12.5,
        sharpe_1y: 0.6,
        sharpe_3y: 0.8,
        max_drawdown_1y: -9,
        max_drawdown_3y: -15,
      },
      {
        isin: ABERRANT,
        name: "Fonds fictif actions europe",
        product_type: "opcvm",
        asset_class_broad: "actions",
        performance_3y: 20,
        volatility_3y: 70,
        sharpe_3y: 0.5,
        max_drawdown_3y: -30,
      },
    ],
    META,
  );
}, 300_000);

afterAll(async () => {
  await pg.close();
});

const ligne = async (vue: string, isin: string) =>
  (await pg.query<Record<string, unknown>>(`SELECT * FROM ${vue} WHERE isin = $1`, [isin])).rows[0];

const enNombres = (r: Record<string, unknown>): FundRow => {
  const o: Record<string, unknown> = { ...r };
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v) && k !== "isin") o[k] = Number(v);
  }
  return o as unknown as FundRow;
};

describe("mesures de risque d'un fonds déposé sans série de prix", () => {
  for (const vue of ["investissement_funds_cgp", "investissement_funds_cgp_ref"]) {
    it(`${vue} rend volatilité, Sharpe et perte max`, async () => {
      const r = await ligne(vue, SAIN);
      expect(r).toBeDefined();
      const attendu = { volatility_1y: 11, volatility_3y: 12.5, sharpe_1y: 0.6, sharpe_3y: 0.8, max_drawdown_1y: -9, max_drawdown_3y: -15 };
      for (const k of RISQUE) expect(Number(r[k])).toBe(attendu[k]);
    });

    it(`${vue} masque encore une volatilité aberrante`, async () => {
      const r = await ligne(vue, ABERRANT);
      expect(r.volatility_3y).toBeNull();
      expect(r.sharpe_3y).toBeNull();
      expect(r.max_drawdown_3y).toBeNull();
    });
  }

  it("le fonds déposé est optimisable", async () => {
    const r = enNombres(await ligne("investissement_funds_cgp", SAIN));
    const fi = toFundInput(r);
    expect(fi).not.toBeNull();
  });
});
