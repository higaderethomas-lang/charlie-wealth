// @vitest-environment node
// Écriture du dépôt : upsert sans écraser l'existant, tout ou rien, état et réinitialisation.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createPg, applySchema } from "@/lib/db/engine";
import { createDb } from "@/lib/db/query";
import { ecrireParametre, lireParametre } from "@/lib/parametres";
import { fakeIsin } from "@/test/fixtures/fakeFunds";
import { ecrireFonds, etatBase, fondsAbsents, reinitialiserFonds, ucGammeIntrouvables } from "@/lib/depot/ecriture";
import type { FondsConverti } from "@/lib/depot/conversion";

let pg: PGlite;
const META = { source: "import" as const, nomFichier: "export.csv", dateDonnees: "2026-12-01" };
const isin = (n: number) => fakeIsin("FR", 700000 + n);
const trois = (): FondsConverti[] => [1, 2, 3].map((n) => ({ isin: isin(n), name: `Fonds fictif ${n}`, performance_1y: n }));

beforeAll(async () => {
  pg = await createPg();
  await applySchema(pg, { seed: false });
}, 300_000);

afterAll(async () => {
  await pg.close();
});

afterEach(async () => {
  vi.useRealTimers();
  await pg.query("DELETE FROM investissement_funds");
  await pg.query("DELETE FROM parametres");
});

const un = async (i: string) =>
  (await pg.query<Record<string, unknown>>("SELECT * FROM investissement_funds WHERE isin = $1", [i])).rows[0];

describe("ecrireFonds", () => {
  it("écrit 3 fonds et rend l'état", async () => {
    const r = await ecrireFonds(pg, trois(), META);
    expect(r).toEqual({ ajoutes: 3, misAJour: 0, retires: 0 });
    const etat = await etatBase(pg);
    expect(etat.nbFonds).toBe(3);
    expect(etat.dernierDepot?.nomFichier).toBe("export.csv");
    expect(etat.dernierDepot?.dateDonnees).toBe("2026-12-01");
    const f = await un(isin(1));
    expect(f.data_source).toBe("import");
    expect((f.field_sources as Record<string, unknown>).performance_1y).toEqual({ source: "import", date: "2026-12-01" });
  });

  it("ne remplace jamais une valeur existante par une valeur absente", async () => {
    await ecrireFonds(pg, [{ isin: isin(1), name: "A", ongoing_charges: 0.015 }], META);
    const r = await ecrireFonds(pg, [{ isin: isin(1), name: "A", performance_1y: 5 }], META);
    expect(r).toEqual({ ajoutes: 0, misAJour: 1, retires: 0 });
    const f = await un(isin(1));
    expect(Number(f.ongoing_charges)).toBe(0.015);
    expect(Number(f.performance_1y)).toBe(5);
    const fs = f.field_sources as Record<string, unknown>;
    expect(fs.ongoing_charges).toBeDefined();
    expect(fs.performance_1y).toBeDefined();
  });

  it("met à jour un fonds existant écrit sans nom, y compris deux fois dans le même lot", async () => {
    await ecrireFonds(pg, [{ isin: isin(1), name: "A", ter: 0.01 }], META);
    const r = await ecrireFonds(pg, [{ isin: isin(1), performance_1y: 7 }, { isin: isin(1), sharpe_1y: 1.2 }], META);
    expect(r).toEqual({ ajoutes: 0, misAJour: 2, retires: 0 });
    const f = await un(isin(1));
    expect(f.name).toBe("A");
    expect(Number(f.ter)).toBe(0.01);
    expect(Number(f.performance_1y)).toBe(7);
    expect(Number(f.sharpe_1y)).toBe(1.2);
  });

  it("stocke les labels en jsonb et les champs dérivés", async () => {
    await ecrireFonds(pg, [{ isin: isin(1), name: "A", labels: ["ISR", "Relance"], region_normalized: "europe" }], META);
    const f = await un(isin(1));
    expect(f.labels).toEqual(["ISR", "Relance"]);
    expect(f.region_normalized).toBe("europe");
  });

  it("tout ou rien : une contrainte violée n'écrit aucun fonds ni dernier_depot", async () => {
    await ecrireParametre("dernier_depot", { nomFichier: "avant.csv", le: "2026-01-01T00:00:00.000Z", dateDonnees: null }, createDb(async () => pg));
    const lot: FondsConverti[] = [
      { isin: isin(1), name: "A", ongoing_charges: 0.01 },
      { isin: isin(2), name: "B", ongoing_charges: 0.9 },
    ];
    await expect(ecrireFonds(pg, lot, META)).rejects.toThrow();
    expect((await etatBase(pg)).nbFonds).toBe(0);
    expect((await etatBase(pg)).dernierDepot?.nomFichier).toBe("avant.csv");
  });

  it("refuse une colonne hors liste blanche", async () => {
    const mauvais = { isin: isin(1), name: "A", "name\" = 'x'; --": 1 } as unknown as FondsConverti;
    await expect(ecrireFonds(pg, [mauvais], META)).rejects.toThrow();
    expect((await etatBase(pg)).nbFonds).toBe(0);
  });

  it("refuse un nouveau fonds sans nom", async () => {
    await expect(ecrireFonds(pg, [{ isin: isin(1) }], META)).rejects.toThrow();
  });
});

describe("etatBase", () => {
  it("base vide : aucun dépôt, rien à rafraîchir", async () => {
    expect(await etatBase(pg)).toEqual({ nbFonds: 0, dernierDepot: null, aRafraichir: false });
  });

  it("aRafraichir : vrai à 46 jours, faux à 44", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-07T12:00:00Z"));
    await ecrireFonds(pg, trois(), { ...META, dateDonnees: "2026-10-22" }); // 46 jours
    expect((await etatBase(pg)).aRafraichir).toBe(true);
    await ecrireFonds(pg, trois(), { ...META, dateDonnees: "2026-10-24" }); // 44 jours
    expect((await etatBase(pg)).aRafraichir).toBe(false);
  });

  it("sans dateDonnees, se règle sur la date du dépôt", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-01T12:00:00Z"));
    await ecrireFonds(pg, trois(), { ...META, dateDonnees: null });
    vi.setSystemTime(new Date("2026-12-07T12:00:00Z"));
    expect((await etatBase(pg)).aRafraichir).toBe(true);
  });
});

describe("reinitialiserFonds", () => {
  it("supprime les fonds et le dernier dépôt, garde le reste", async () => {
    await ecrireFonds(pg, trois(), META);
    await ecrireParametre("cle_ia", "sk-fictive", createDb(async () => pg));
    await pg.query("INSERT INTO investissement_fund_geos (isin, country_code, country_label, weight) VALUES ($1, 'FR', 'France', 1)", [isin(1)]);
    await pg.query("INSERT INTO investissement_av_lux_eligibility (isin, company_name, contract_name, source_url) VALUES ($1, 'Assureur Test', 'Contrat Test', 'https://exemple.test')", [isin(1)]);
    expect(await reinitialiserFonds(pg)).toBe(3);
    expect(await etatBase(pg)).toEqual({ nbFonds: 0, dernierDepot: null, aRafraichir: false });
    expect(await lireParametre("cle_ia", createDb(async () => pg))).toBe("sk-fictive");
    const geos = await pg.query("SELECT 1 FROM investissement_fund_geos WHERE isin = $1", [isin(1)]);
    expect(geos.rows.length).toBe(0);
    // Donnée de référence sans clé étrangère : conservée.
    const ref = await pg.query("SELECT 1 FROM investissement_av_lux_eligibility WHERE isin = $1", [isin(1)]);
    expect(ref.rows.length).toBe(1);
  });
});

describe("volume", () => {
  it("3 000 fonds s'écrivent en quelques secondes", async () => {
    const lot: FondsConverti[] = Array.from({ length: 3000 }, (_, n) => ({
      isin: fakeIsin("FR", 800000 + n), name: `Fonds fictif ${n}`, performance_1y: n % 40, ter: 0.01, labels: ["ISR"],
    }));
    const t0 = performance.now();
    const r = await ecrireFonds(pg, lot, META);
    const ms = Math.round(performance.now() - t0);
    process.stderr.write(`TIMING 3000 fonds écrits en ${ms} ms\n`);
    expect(r.ajoutes).toBe(3000);
    expect(ms).toBeLessThan(30_000);
  }, 120_000);
});

describe("dépôt du mois : fonds absents et listes d'assureur", () => {
  it("compte les fonds de la base absents du fichier, hors démonstration", async () => {
    await ecrireFonds(pg, trois(), META);
    await ecrireFonds(pg, [{ isin: isin(9), name: "Démo" }], { ...META, source: "demo" }, { noterDepot: false });
    expect(await fondsAbsents(pg, [isin(1)])).toBe(2);
  });
  it("retire sur demande les fonds absents du nouveau fichier, jamais ceux de démonstration", async () => {
    await ecrireFonds(pg, trois(), META);
    await ecrireFonds(pg, [{ isin: isin(9), name: "Démo" }], { ...META, source: "demo" }, { noterDepot: false });
    const r = await ecrireFonds(pg, [{ isin: isin(1), performance_1y: 4 }], META, { retirerAbsents: true });
    expect(r).toMatchObject({ misAJour: 1, retires: 2 });
    const restants = (await pg.query<{ isin: string }>("SELECT isin FROM investissement_funds ORDER BY isin")).rows.map((x) => x.isin);
    expect(restants).toEqual([isin(1), isin(9)].sort());
  });
  it("sans la demande, rien n'est retiré", async () => {
    await ecrireFonds(pg, trois(), META);
    const r = await ecrireFonds(pg, [{ isin: isin(1), performance_1y: 4 }], META);
    expect(r.retires).toBe(0);
    expect((await pg.query("SELECT 1 FROM investissement_funds")).rows).toHaveLength(3);
  });
  it("compte les UC des listes d'assureur toujours absentes des données", async () => {
    await ecrireFonds(pg, trois(), META);
    await pg.query("INSERT INTO gamme_contrats (cle, assureur, contrat, origine, liste_fichier, liste_le) VALUES ('A::C', 'A', 'C', 'manuel', 'l.xlsx', now())");
    await pg.query("INSERT INTO gamme_supports (cle, isin) VALUES ('A::C', $1), ('A::C', $2)", [isin(1), isin(42)]);
    expect(await ucGammeIntrouvables(pg)).toBe(1);
    await pg.query("DELETE FROM gamme_contrats");
  });
});
