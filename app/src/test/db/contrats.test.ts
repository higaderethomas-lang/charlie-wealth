// @vitest-environment node
// Les contrats des assureurs lus dans la base : médianes de l'univers d'unités de
// compte, termes du contrat, solidité de l'assureur, variantes regroupées.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createPg, applySchema, refreshDerived } from "@/lib/db/engine";
import { comparerContrats, lireContrat, listerContrats } from "@/lib/contrats/donnees";
import { fakeIsin, insertFunds } from "@/test/fixtures/fakeFunds";

let pg: PGlite;

const fonds = (n: number, p: Record<string, unknown>) => ({
  isin: fakeIsin("FR", 900000 + n),
  name: `Fonds ${n}`,
  product_type: "opcvm",
  currency: "EUR",
  asset_class_broad: "equity",
  sri: 4,
  ongoing_charges: 0.015,
  performance_1y: 5,
  ...p,
});

// Trois fonds : Sharpe 0,8 / 0,4 / inconnu. Performances 3 ans cumulées (stockage),
// annualisées à la lecture : 33,1 % sur 3 ans = 10 % par an.
const F = [
  fonds(1, { performance_3y: 33.1, volatility_3y: 12, sharpe_3y: 0.8, max_drawdown_3y: -15, retrocession_cgp: 0.006 }),
  fonds(2, { performance_3y: 9.27, volatility_3y: 6, sharpe_3y: 0.4, max_drawdown_3y: -8 }),
  fonds(3, { performance_3y: null, volatility_3y: null, sharpe_3y: null }),
];

beforeAll(async () => {
  pg = await createPg();
  await applySchema(pg, { seed: false });
  await insertFunds(pg, F);
  const ref = (isin: string, company: string, contract: string) =>
    pg.query(
      `INSERT INTO investissement_av_lux_eligibility (isin, company_name, contract_name, source_url)
       VALUES ($1, $2, $3, 'https://exemple.test')`,
      [isin, company, contract],
    );
  for (const f of F) {
    await ref(f.isin as string, "Assureur Test", "Contrat Vie");
    await ref(f.isin as string, "Assureur Test", "Contrat Vie Capitalisation");
  }
  await ref(F[1].isin as string, "Autre Assureur", "Petit Contrat");
  await pg.query(
    `INSERT INTO investissement_av_contract_terms (key, company, contract, frais_entree_pct, frais_gestion_uc_pct,
       fonds_euros_taux_pct, fonds_euros_annee, fonds_euros_nom, confidence)
     VALUES ('Assureur Test::Contrat Vie', 'Assureur Test', 'Contrat Vie', 0, 0.6, 2.8, 2025, 'Euro Test', 'curated')`,
  );
  await pg.query(
    `INSERT INTO investissement_av_insurer_profiles (company, kind, solvabilite_2_pct, notation, notation_agence)
     VALUES ('Assureur Test', 'lux', 245, 'A', 'S&P')`,
  );
  await refreshDerived(pg);
}, 300_000);

afterAll(async () => {
  await pg.close();
});

describe("contrats des assureurs", () => {
  it("liste : variantes regroupées, médianes de l'univers, termes et solidité", async () => {
    const l = await listerContrats(pg, { minMediane: 2 });
    expect(l.map((c) => c.contrat).sort()).toEqual(["Contrat Vie", "Petit Contrat"]);
    const c = l.find((x) => x.contrat === "Contrat Vie")!;
    expect(c).toMatchObject({
      assureur: "Assureur Test",
      supports: 3,
      luxembourg: true,
      ferme: false,
      fraisGestionUc: 0.6,
      fraisEntree: 0,
      fondsEurosTaux: 2.8,
      fondsEurosAnnee: 2025,
      solvabilite: 245,
    });
    expect(c.enveloppes.sort()).toEqual(["av", "capi"]);
    // Médianes sur les fonds renseignés : (10 + 3) / 2, (12 + 6) / 2, (0,8 + 0,4) / 2.
    expect(c.perf3).toBeCloseTo(6.5, 1);
    expect(c.vol3).toBe(9);
    expect(c.sharpe3).toBeCloseTo(0.6, 5);
    const petit = l.find((x) => x.contrat === "Petit Contrat")!;
    expect(petit).toMatchObject({ supports: 1, fraisGestionUc: null, luxembourg: false, solvabilite: null });
  });

  it("fiche : univers classé par Sharpe, frais et rétrocession en %, variante menant au contrat", async () => {
    const f = (await lireContrat(pg, "Assureur Test::Contrat Vie Capitalisation", { minMediane: 2 }))!;
    expect(f.sharpe3).toBeCloseTo(0.6, 5);
    expect(f.contrat).toBe("Contrat Vie");
    expect(f.variantes).toEqual([{ key: "Assureur Test::Contrat Vie Capitalisation", contrat: "Contrat Vie Capitalisation" }]);
    expect(f.fondsEurosNom).toBe("Euro Test");
    expect(f.notation).toBe("A (S&P)");
    expect(f.supportsListe.map((s) => s.sharpe3)).toEqual([0.8, 0.4, null]);
    const premier = f.supportsListe[0];
    expect(premier).toMatchObject({ frais: 1.5, retro: 0.6, vol3: 12, perteMax3: -15, classe: "equity", sri: 4 });
    expect(premier.perf3).toBeCloseTo(10, 1);
  });

  it("trop peu de supports notés : aucune médiane", async () => {
    // Deux fonds notés sur trois : sous le seuil par défaut (10), sous un seuil de 3 aussi.
    for (const opts of [{}, { minMediane: 3 }]) {
      const c = (await listerContrats(pg, opts)).find((x) => x.contrat === "Contrat Vie")!;
      expect(c).toMatchObject({ supports: 3, perf3: null, vol3: null, sharpe3: null });
    }
    expect((await lireContrat(pg, "Assureur Test::Contrat Vie"))!.sharpe3).toBeNull();
  });

  it("clé inconnue : pas de fiche ; comparateur dans l'ordre demandé", async () => {
    expect(await lireContrat(pg, "Personne::Rien")).toBeNull();
    const c = await comparerContrats(pg, ["Autre Assureur::Petit Contrat", "Personne::Rien", "Assureur Test::Contrat Vie"]);
    expect(c.map((x) => x.contrat)).toEqual(["Petit Contrat", "Contrat Vie"]);
  });
});
