// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createPg, applySchema } from "@/lib/db/engine";
import { colonnesVl, ecrireHistorique, lireDateVl, lireHistorique } from "@/lib/vl/historique";

let pg: PGlite;
beforeAll(async () => {
  pg = await createPg();
  await applySchema(pg, { seed: false });
}, 120_000);
afterAll(async () => { await pg.close(); });
beforeEach(async () => {
  await pg.query("DELETE FROM investissement_funds");
  await pg.query("INSERT INTO investissement_funds (isin, name) VALUES ('FR0010135103', 'A'), ('LU0099574567', 'B')");
});

/** Série hebdomadaire de `n` points depuis le 1er janvier 2021, marche pseudo-aléatoire. */
function serie(n: number, graine: number): string[][] {
  let vl = 100;
  return Array.from({ length: n }, (_, k) => {
    vl *= 1 + Math.sin(k * graine) * 0.01;
    const d = new Date(Date.UTC(2021, 0, 4) + k * 7 * 86_400_000);
    const date = `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
    return [date, vl.toFixed(4).replace(".", ",")];
  });
}

describe("historique de VL importé", () => {
  it("dates : formats français, ISO, Excel ; dates impossibles refusées", () => {
    expect(lireDateVl("31/12/2025")).toBe("2025-12-31");
    expect(lireDateVl("2025-12-31")).toBe("2025-12-31");
    expect(lireDateVl("31.12.25")).toBe("2025-12-31");
    expect(lireDateVl("46022")).toBe("2025-12-31");
    expect(lireDateVl("31/02/2025")).toBeNull();
    expect(lireDateVl("1,5")).toBeNull();
  });

  it("colonnes reconnues par leur nom ou leur contenu", () => {
    expect(colonnesVl({ entetes: ["Date", "VL"], lignes: [["02/01/2025", "101,2"]] })).toEqual({ date: 0, vl: 1, isin: null });
    expect(colonnesVl({ entetes: ["Code", "Jour", "Valeur"], lignes: [["FR0010135103", "2025-01-02", "101.2"]] })).toEqual({ date: 1, vl: 2, isin: 0 });
    expect(colonnesVl({ entetes: ["a", "b"], lignes: [["x", "y"]] })).toBeNull();
  });

  it("un seul fonds : il faut l'ISIN de la fiche ; doublons et VL nulles écartés", () => {
    const t = { entetes: ["Date", "VL"], lignes: [["02/01/2025", "100"], ["02/01/2025", "101"], ["03/01/2025", "0"], ["06/01/2025", "102"]] };
    expect(lireHistorique(t)).toBeNull();
    const lu = lireHistorique(t, "FR0010135103")!;
    expect(lu.series.get("FR0010135103")).toEqual([{ date: "2025-01-02", vl: 101 }, { date: "2025-01-06", vl: 102 }]);
    expect(lu.lignesIgnorees).toBe(1);
  });

  it("plusieurs fonds : écrits s'ils sont en base, les autres comptés ; une réimportation remplace", async () => {
    const t = {
      entetes: ["ISIN", "Date", "VL"],
      lignes: [["FR0010135103", "02/01/2025", "100"], ["LU0099574567", "02/01/2025", "50"], ["IE00B4L5Y983", "02/01/2025", "80"]],
    };
    const r = await ecrireHistorique(pg, lireHistorique(t)!.series);
    expect(r.ecrits.map((e) => e.isin).sort()).toEqual(["FR0010135103", "LU0099574567"]);
    expect(r.inconnus).toEqual(["IE00B4L5Y983"]);
    await ecrireHistorique(pg, lireHistorique({ entetes: ["ISIN", "Date", "VL"], lignes: [["FR0010135103", "02/01/2025", "99"]] })!.series);
    const { rows } = await pg.query<{ nav: number }>("SELECT nav FROM investissement_fund_prices WHERE isin = 'FR0010135103'");
    expect(rows).toEqual([{ nav: 99 }]);
  });

  it("les VL importées alimentent le calcul des corrélations", async () => {
    for (const [isin, g] of [["FR0010135103", 0.7], ["LU0099574567", 1.3]] as const) {
      await ecrireHistorique(pg, lireHistorique({ entetes: ["Date", "VL"], lignes: serie(160, g) }, isin)!.series);
    }
    const { rows } = await pg.query<{ r: { pairs?: unknown[]; correlation?: unknown[]; error?: string } }>(
      "SELECT inv_fund_correlation(ARRAY['FR0010135103','LU0099574567'], 3, 26) AS r",
    );
    const r = rows[0]!.r;
    expect(r.error).toBeUndefined();
    expect(JSON.stringify(r)).toMatch(/FR0010135103/);
  });
});
