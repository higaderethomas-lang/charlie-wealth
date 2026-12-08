// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createPg, applySchema } from "@/lib/db/engine";
import { libelleSource, lireProvenance, provenanceParGroupe, resumeProvenance } from "@/lib/provenance";

let pg: PGlite;
beforeAll(async () => {
  pg = await createPg();
  await applySchema(pg, { seed: false });
}, 120_000);
afterAll(async () => { await pg.close(); });
beforeEach(async () => {
  await pg.query("DELETE FROM investissement_funds");
});

describe("provenance des chiffres", () => {
  it("libellés par source, source inconnue jamais nommée", () => {
    expect(libelleSource("quantalys", "2026-09-30")).toBe("Quantalys, données au 30/09/2026");
    expect(libelleSource("dici", "2026-12-08")).toBe("DICI, lu le 08/12/2026");
    expect(libelleSource("demo", "2026-12-08")).toBe("Démonstration, chiffres fictifs");
    expect(libelleSource("import", null)).toBe("Fichier importé");
    expect(libelleSource("morningstar", "2024-01-01")).toBe("Source non précisée");
  });

  it("groupes : sources mêlées listées, champ sans provenance propre rattaché au fonds, groupe vide absent", () => {
    const l = provenanceParGroupe(
      { performance_1y: 3.2, ongoing_charges: 0.015, sri: 3 },
      { performance_1y: { source: "quantalys", date: "2026-09-30" }, sri: { source: "dici", date: "2026-12-08" } },
      "quantalys",
    );
    expect(l).toEqual([
      { groupe: "Performances", texte: "Quantalys, données au 30/09/2026" },
      { groupe: "Risque", texte: "DICI, lu le 08/12/2026" },
      { groupe: "Frais", texte: "Quantalys" },
    ]);
  });

  it("depuis la base : fiche avec VL importées, résumé de portefeuille", async () => {
    await pg.query(
      `INSERT INTO investissement_funds (isin, name, performance_1y, data_source, field_sources) VALUES
       ('FR0010135103', 'A', 3.1, 'quantalys', '{"performance_1y":{"source":"quantalys","date":"2026-09-30"}}'),
       ('FR0099900015', 'B', 2.0, 'demo', '{}')`,
    );
    await pg.query(
      "INSERT INTO investissement_fund_prices (isin, price_date, nav, source_id) VALUES ('FR0010135103','2025-01-02',100,10),('FR0010135103','2025-01-03',101,10)",
    );
    expect(await lireProvenance(pg, "FR0010135103")).toEqual([
      { groupe: "Performances", texte: "Quantalys, données au 30/09/2026" },
      { groupe: "Valeurs liquidatives", texte: "Fichier importé, 2 VL du 02/01/2025 au 03/01/2025" },
    ]);
    expect(await resumeProvenance(pg, ["FR0010135103", "FR0099900015", "LU0000000000"])).toEqual([
      "Quantalys, données au 30/09/2026 (1 fonds)",
      "Démonstration, chiffres fictifs (1 fonds)",
      "Hors base, frais lus sur le DICI ou saisis (1 fonds)",
    ]);
  });
});
