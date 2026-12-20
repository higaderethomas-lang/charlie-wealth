// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createPg, applySchema } from "@/lib/db/engine";
import { createDb } from "@/lib/db/query";
import { ecrireParametre, lireParametre } from "@/lib/parametres";
import {
  exporterDonnees,
  lireSauvegarde,
  restaurerDonnees,
  sauvegardeEnRetard,
  SauvegardeInvalide,
} from "@/lib/sauvegarde";

let pg: PGlite;
let db: ReturnType<typeof createDb>;
beforeAll(async () => {
  pg = await createPg();
  await applySchema(pg, { seed: false });
  db = createDb(async () => pg);
}, 120_000);
afterAll(async () => {
  await pg.close();
});
beforeEach(async () => {
  await pg.query("DELETE FROM investissement_funds");
  await pg.query("DELETE FROM parametres");
  await pg.query("DELETE FROM dossiers");
});

describe("sauvegarde des données", () => {
  it("aller-retour : fonds et réglages revenus, clé IA ni exportée ni écrasée", async () => {
    await pg.query(
      "INSERT INTO investissement_funds (isin, name, ter, labels, data_source) VALUES ('FR0000000001', 'Fonds A', 0.012, '[\"ISR\"]', 'charlie')",
    );
    await ecrireParametre("dernier_depot", { nomFichier: "export.csv" }, db);
    await ecrireParametre("cle_ia", "sk-ant-secret", db);

    const s = await exporterDonnees(pg);
    expect(JSON.stringify(s)).not.toContain("sk-ant-secret");
    expect(s.fonds).toHaveLength(1);

    // Entre-temps : un autre fonds, un réglage changé, une autre clé.
    await pg.query("INSERT INTO investissement_funds (isin, name) VALUES ('FR0000000002', 'Fonds B')");
    await ecrireParametre("dernier_depot", { nomFichier: "autre.csv" }, db);
    await ecrireParametre("cle_ia", "sk-ant-nouvelle", db);

    const relue = lireSauvegarde(JSON.parse(JSON.stringify(s)));
    expect(await restaurerDonnees(pg, relue)).toBe(1);
    const { rows } = await pg.query<{ isin: string; ter: number; labels: unknown }>(
      "SELECT isin, ter, labels FROM investissement_funds",
    );
    expect(rows).toEqual([{ isin: "FR0000000001", ter: 0.012, labels: ["ISR"] }]);
    expect(await lireParametre("dernier_depot", db)).toEqual({ nomFichier: "export.csv" });
    expect(await lireParametre("cle_ia", db)).toBe("sk-ant-nouvelle");
  });

  it("une colonne inconnue (version future ou passée) est ignorée", async () => {
    const s = lireSauvegarde({
      format: "charlie-wealth-sauvegarde",
      version: 1,
      creeLe: "2026-12-01T00:00:00Z",
      fonds: [{ isin: "FR0000000003", name: "Fonds C", colonne_disparue: 42 }],
      parametres: [],
      navigateur: {},
    });
    expect(await restaurerDonnees(pg, s)).toBe(1);
  });

  it("refuse un fichier d'une autre forme", () => {
    expect(() => lireSauvegarde({ format: "autre" })).toThrow(SauvegardeInvalide);
    expect(() => lireSauvegarde(null)).toThrow(SauvegardeInvalide);
    expect(() =>
      lireSauvegarde({ format: "charlie-wealth-sauvegarde", version: 99, fonds: [], parametres: [] }),
    ).toThrow(SauvegardeInvalide);
    expect(() =>
      lireSauvegarde({ format: "charlie-wealth-sauvegarde", version: 1, fonds: [{ nom: "sans isin" }], parametres: [] }),
    ).toThrow(SauvegardeInvalide);
  });

  it("ne garde du navigateur que les clés de l'outil, hors état d'affichage", () => {
    const s = lireSauvegarde({
      format: "charlie-wealth-sauvegarde",
      version: 1,
      fonds: [],
      parametres: [],
      navigateur: { charlie_cabinet_settings: "{}", charlie_tour_v12_done: "1", autre_site: "x", charlie_n: 3 },
    });
    expect(s.navigateur).toEqual({ charlie_cabinet_settings: "{}" });
  });

  it("une restauration qui échoue ne touche à rien", async () => {
    await pg.query("INSERT INTO investissement_funds (isin, name) VALUES ('FR0000000004', 'Intact')");
    const s = lireSauvegarde({
      format: "charlie-wealth-sauvegarde",
      version: 1,
      fonds: [{ isin: "FR0000000005" }], // name NOT NULL : l'insertion échoue
      parametres: [],
    });
    await expect(restaurerDonnees(pg, s)).rejects.toThrow();
    const { rows } = await pg.query<{ name: string }>("SELECT name FROM investissement_funds");
    expect(rows).toEqual([{ name: "Intact" }]);
  });
});

describe("dossiers dans la sauvegarde", () => {
  it("aller-retour des dossiers clients", async () => {
    await pg.query("INSERT INTO dossiers (id, nom, contenu) VALUES ('d1', 'Durand', '{\"local\":{\"charlie_client_profile\":\"P\"},\"session\":{}}')");
    const s = await exporterDonnees(pg);
    expect(s.dossiers).toHaveLength(1);
    await pg.query("DELETE FROM dossiers");
    await restaurerDonnees(pg, lireSauvegarde(JSON.parse(JSON.stringify(s))));
    const { rows } = await pg.query<{ nom: string; contenu: unknown }>("SELECT nom, contenu FROM dossiers");
    expect(rows).toEqual([{ nom: "Durand", contenu: { local: { charlie_client_profile: "P" }, session: {} } }]);
  });
  it("sauvegarde d'avant les dossiers : ceux en place restent", async () => {
    await pg.query("INSERT INTO dossiers (id, nom) VALUES ('d2', 'Martin')");
    await restaurerDonnees(pg, lireSauvegarde({ format: "charlie-wealth-sauvegarde", version: 1, fonds: [], parametres: [] }));
    expect((await pg.query("SELECT 1 FROM dossiers")).rows).toHaveLength(1);
  });
});

describe("gamme dans la sauvegarde", () => {
  it("aller-retour des contrats de la gamme et des listes déposées", async () => {
    await pg.query(
      `INSERT INTO gamme_contrats (cle, assureur, contrat, origine, liste_fichier, liste_le)
       VALUES ('A::C', 'A', 'C', 'manuel', 'liste.xlsx', '2026-11-12T10:00:00Z'),
              ('A::D', 'A', 'D', 'catalogue', NULL, NULL)`,
    );
    await pg.query("INSERT INTO gamme_supports (cle, isin) VALUES ('A::C', 'FR0010135103'), ('A::C', 'LU0000000001')");
    const s = await exporterDonnees(pg);
    expect(s.gamme).toHaveLength(2);
    await pg.query("DELETE FROM gamme_contrats");
    await restaurerDonnees(pg, lireSauvegarde(JSON.parse(JSON.stringify(s))));
    const contrats = await pg.query<{ cle: string; liste_fichier: string | null }>(
      "SELECT cle, liste_fichier FROM gamme_contrats ORDER BY cle",
    );
    expect(contrats.rows).toEqual([
      { cle: "A::C", liste_fichier: "liste.xlsx" },
      { cle: "A::D", liste_fichier: null },
    ]);
    const supports = await pg.query<{ isin: string }>("SELECT isin FROM gamme_supports ORDER BY isin");
    expect(supports.rows.map((r) => r.isin)).toEqual(["FR0010135103", "LU0000000001"]);
    await pg.query("DELETE FROM gamme_contrats");
  });
  it("sauvegarde d'avant la gamme : celle en place reste", async () => {
    await pg.query("INSERT INTO gamme_contrats (cle, assureur, contrat, origine) VALUES ('A::E', 'A', 'E', 'manuel')");
    await restaurerDonnees(pg, lireSauvegarde({ format: "charlie-wealth-sauvegarde", version: 1, fonds: [], parametres: [] }));
    expect((await pg.query("SELECT 1 FROM gamme_contrats")).rows).toHaveLength(1);
    await pg.query("DELETE FROM gamme_contrats");
  });
});

describe("sauvegardeEnRetard", () => {
  const JOUR = 86_400_000;
  const maintenant = Date.parse("2026-12-08T12:00:00Z");
  it("base vide : jamais de rappel ; des fonds sans sauvegarde : rappel", () => {
    expect(sauvegardeEnRetard(null, 0, maintenant)).toBe(false);
    expect(sauvegardeEnRetard(null, 10, maintenant)).toBe(true);
  });
  it("récente : pas de rappel ; plus de 30 jours : rappel", () => {
    expect(sauvegardeEnRetard(new Date(maintenant - 5 * JOUR).toISOString(), 10, maintenant)).toBe(false);
    expect(sauvegardeEnRetard(new Date(maintenant - 31 * JOUR).toISOString(), 10, maintenant)).toBe(true);
  });
});

describe("données du navigateur", () => {
  function stockage(init: Record<string, string>): Storage {
    const m = new Map(Object.entries(init));
    return {
      get length() { return m.size; },
      key: (i: number) => [...m.keys()][i] ?? null,
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
      clear: () => m.clear(),
    } as Storage;
  }
  it("lit les clés de l'outil, et les remplace à la restauration", async () => {
    const { lireNavigateur, ecrireNavigateur } = await import("@/lib/sauvegardeNavigateur");
    const s = stockage({ charlie_cabinet_settings: "A", charlie_tour_v12_done: "1", autre: "x", charlie_vieux: "v" });
    expect(lireNavigateur(s)).toEqual({ charlie_cabinet_settings: "A", charlie_vieux: "v" });
    ecrireNavigateur(s, { charlie_cabinet_settings: "B", autre: "pirate" });
    expect(lireNavigateur(s)).toEqual({ charlie_cabinet_settings: "B" });
    expect(s.getItem("autre")).toBe("x");
    expect(s.getItem("charlie_tour_v12_done")).toBe("1");
  });
});

describe("historiques de VL importés (régression)", () => {
  it("une restauration ne perd pas les VL : elles sont dans la sauvegarde", async () => {
    await pg.query("INSERT INTO investissement_funds (isin, name) VALUES ('FR0010135103', 'A')");
    await pg.query(
      "INSERT INTO investissement_fund_prices (isin, price_date, nav, source_id) VALUES ('FR0010135103', '2025-01-02', 101.5, 10)",
    );
    const s = lireSauvegarde(JSON.parse(JSON.stringify(await exporterDonnees(pg))));
    await restaurerDonnees(pg, s);
    const { rows } = await pg.query<{ nav: number }>("SELECT nav::float8 AS nav FROM investissement_fund_prices");
    expect(rows).toEqual([{ nav: 101.5 }]);
  });

  it("une sauvegarde d'avant les VL garde celles des fonds toujours présents", async () => {
    await pg.query("INSERT INTO investissement_funds (isin, name) VALUES ('FR0010135103', 'A')");
    await pg.query(
      "INSERT INTO investissement_fund_prices (isin, price_date, nav, source_id) VALUES ('FR0010135103', '2025-01-02', 101.5, 10)",
    );
    const s = await exporterDonnees(pg);
    delete (s as { vl?: unknown }).vl;
    await restaurerDonnees(pg, s);
    const { rows } = await pg.query("SELECT 1 FROM investissement_fund_prices");
    expect(rows).toHaveLength(1);
  });
});
