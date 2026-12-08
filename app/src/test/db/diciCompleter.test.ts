// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createPg, applySchema } from "@/lib/db/engine";
import { complements, completerFonds, DiciAutreFonds, fractionDepuisTexte, valeursDici } from "@/lib/dici/completer";

let pg: PGlite;
beforeAll(async () => {
  pg = await createPg();
  await applySchema(pg, { seed: false });
}, 120_000);
afterAll(async () => { await pg.close(); });
beforeEach(async () => {
  await pg.query("DELETE FROM investissement_funds");
  await pg.query(
    `INSERT INTO investissement_funds (isin, name, ongoing_charges, data_source, field_sources)
     VALUES ('FR0010135103', 'Fonds A', 0.0155, 'quantalys', '{"ongoing_charges":{"source":"quantalys","date":"2026-09-30"}}')`,
  );
});

const fiche = {
  isin: "FR0010135103", sri: 3, ongoing_charges: 1.8, entry_fees_max: "2 %", exit_fees_max: "Néant",
  sfdr_article: 8, currency: "eur", inception_date: "2004-07-09", benchmark: "Aucun", gestionnaire: "Carmignac",
};

describe("compléter une fiche avec son DICI", () => {
  it("lecture des frais en texte", () => {
    expect(fractionDepuisTexte("2 %")).toBe(0.02);
    expect(fractionDepuisTexte("2,5%")).toBe(0.025);
    expect(fractionDepuisTexte("Néant")).toBe(0);
    expect(fractionDepuisTexte("Non applicable")).toBeNull();
    expect(fractionDepuisTexte(45)).toBeNull();
  });

  it("valeurs dans les unités de la base, valeurs aberrantes ignorées", () => {
    expect(valeursDici(fiche)).toMatchObject({ sri: 3, ongoing_charges: 0.018, entry_fee_max: 0.02, exit_fee_max: 0, currency: "EUR" });
    expect(valeursDici({ sri: 9, sfdr_article: 7, inception_date: "07/11/2019", benchmark: "Néant" })).toEqual({});
    expect(valeursDici({ benchmark: "MSCI World NR" }).benchmark_index).toBe("MSCI World NR");
  });

  it("seuls les champs vides sont remplis", () => {
    expect(complements({ sri: 4, currency: null }, { sri: 3, currency: "EUR" })).toEqual({ currency: "EUR" });
  });

  it("écrit les compléments et note leur source ; les frais déposés restent", async () => {
    const champs = await completerFonds(pg, "FR0010135103", fiche, new Date("2026-12-08T10:00:00Z"));
    // La devise a une valeur par défaut en base : elle n'est pas vide, donc pas remplacée.
    expect(champs).toEqual(["sri", "entry_fee_max", "exit_fee_max", "sfdr_article", "inception_date", "management_company"]);
    const { rows } = await pg.query<{ sri: number; ongoing_charges: number; entry_fee_max: number; field_sources: Record<string, { source: string }> }>(
      "SELECT sri, ongoing_charges, entry_fee_max, field_sources FROM investissement_funds WHERE isin = 'FR0010135103'",
    );
    expect(rows[0]).toMatchObject({ sri: 3, ongoing_charges: 0.0155, entry_fee_max: 0.02 });
    expect(rows[0]!.field_sources.sri.source).toBe("dici");
    expect(rows[0]!.field_sources.ongoing_charges.source).toBe("quantalys");
    // Deuxième dépôt du même DICI : plus rien à ajouter.
    expect(await completerFonds(pg, "FR0010135103", fiche)).toEqual([]);
  });

  it("DICI d'un autre fonds : refusé ; fonds absent : null", async () => {
    await expect(completerFonds(pg, "FR0010135103", { ...fiche, isin: "LU0099574567" })).rejects.toBeInstanceOf(DiciAutreFonds);
    expect(await completerFonds(pg, "FR0000000000", { sri: 3 })).toBeNull();
  });
});
