// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createPg, applySchema, refreshDerived } from "@/lib/db/engine";
import {
  ajouterContrat,
  enregistrerListe,
  lireContratGamme,
  listerGamme,
  listerPropositions,
  retirerContrat,
  revenirAuCatalogue,
} from "@/lib/gamme/donnees";
import { fakeIsin, insertFunds } from "@/test/fixtures/fakeFunds";

let pg: PGlite;
const F1 = { isin: fakeIsin("FR", 920001), name: "Fonds 1", product_type: "opcvm", currency: "EUR", performance_1y: 5 };
const INCONNU = fakeIsin("LU", 920002);

beforeAll(async () => {
  pg = await createPg();
  await applySchema(pg, { seed: false });
  await insertFunds(pg, [F1]);
  await pg.query(
    `INSERT INTO investissement_av_lux_eligibility (isin, company_name, contract_name) VALUES ($1, 'Générali', 'Espace Invest')`,
    [F1.isin],
  );
  // Le référentiel réel est chargé par la migration 006 : on le remplace par un jeu connu.
  await pg.exec("DELETE FROM gamme_referentiel_contrats");
  await pg.exec(`INSERT INTO gamme_referentiel_contrats (contrat, assureur, confiance) VALUES
    ('ESPACE INVEST', 'generali', 'sûr'),
    ('Vie Plus', 'GENERALI', 'probable'),
    ('Sans Assureur', NULL, 'inconnu'),
    ('Douteux', 'Autre Assureur', 'inconnu'),
    ('Nouveau Contrat', 'Nouvel Assureur', 'sûr')`);
  await refreshDerived(pg);
}, 300_000);

afterAll(async () => {
  await pg?.close();
});

beforeEach(async () => {
  await pg.exec("DELETE FROM gamme_contrats");
});

describe("propositions", () => {
  it("réunit catalogue et référentiel sans doublon, le catalogue l'emporte", async () => {
    const p = await listerPropositions(pg);
    const espace = p.filter((x) => x.contrat.toLowerCase() === "espace invest");
    expect(espace).toHaveLength(1);
    expect(espace[0]).toMatchObject({ assureur: "Générali", contrat: "Espace Invest", source: "catalogue" });
  });
  it("reprend le nom d'assureur du catalogue et signale les « probable »", async () => {
    const p = await listerPropositions(pg);
    expect(p.find((x) => x.contrat === "Vie Plus")).toMatchObject({
      assureur: "Générali",
      cle: "Générali::Vie Plus",
      source: "referentiel",
      aConfirmer: true,
    });
  });
  it("écarte les contrats sans assureur ou de confiance « inconnu »", async () => {
    const noms = (await listerPropositions(pg)).map((x) => x.contrat);
    expect(noms).not.toContain("Sans Assureur");
    expect(noms).not.toContain("Douteux");
    expect(noms).toContain("Nouveau Contrat");
  });
});

describe("ajout et retrait", () => {
  it("un ajout manuel d'un contrat connu renvoie la proposition sans rien écrire", async () => {
    const r = await ajouterContrat(pg, { assureur: "GENERALI ", contrat: "espace  invest", origine: "manuel" });
    expect(r).toEqual({ existe: expect.objectContaining({ cle: "Générali::Espace Invest" }) });
    expect(await listerGamme(pg)).toHaveLength(0);
  });
  it("un ajout manuel reprend le nom d'assureur connu", async () => {
    const r = await ajouterContrat(pg, { assureur: "generali", contrat: "Mon Contrat", origine: "manuel" });
    expect(r).toEqual({ cle: "Générali::Mon Contrat" });
  });
  it("retirer un contrat supprime aussi sa liste", async () => {
    await ajouterContrat(pg, { assureur: "Générali", contrat: "Espace Invest", origine: "catalogue" });
    await enregistrerListe(pg, "Générali::Espace Invest", [F1.isin], "liste.xlsx");
    await retirerContrat(pg, "Générali::Espace Invest");
    expect(await listerGamme(pg)).toHaveLength(0);
    const n = (await pg.query<{ n: number }>("SELECT count(*)::int AS n FROM gamme_supports")).rows[0].n;
    expect(n).toBe(0);
  });
});

describe("liste déposée", () => {
  it("compte les UC lues, trouvées et non trouvées", async () => {
    await ajouterContrat(pg, { assureur: "Générali", contrat: "Espace Invest", origine: "catalogue" });
    await enregistrerListe(pg, "Générali::Espace Invest", [F1.isin, INCONNU], "liste.xlsx");
    const g = await lireContratGamme(pg, "Générali::Espace Invest");
    expect(g).toMatchObject({ listeFichier: "liste.xlsx", ucListe: 2, ucTrouvees: 1, nonTrouvees: [INCONNU] });
    expect(g?.listeLe).toMatch(/^\d{4}-\d{2}-\d{2}/);
  });
  it("revenir au catalogue efface la liste", async () => {
    await ajouterContrat(pg, { assureur: "Générali", contrat: "Espace Invest", origine: "catalogue" });
    await enregistrerListe(pg, "Générali::Espace Invest", [F1.isin, INCONNU], "liste.xlsx");
    await revenirAuCatalogue(pg, "Générali::Espace Invest");
    expect(await lireContratGamme(pg, "Générali::Espace Invest")).toMatchObject({
      listeFichier: null,
      listeLe: null,
      ucListe: 0,
      ucTrouvees: 0,
      nonTrouvees: [],
    });
  });
  it("liste la gamme triée par assureur puis contrat", async () => {
    await ajouterContrat(pg, { assureur: "Nouvel Assureur", contrat: "Nouveau Contrat", origine: "referentiel" });
    await ajouterContrat(pg, { assureur: "Générali", contrat: "Vie Plus", origine: "referentiel" });
    await ajouterContrat(pg, { assureur: "Générali", contrat: "Espace Invest", origine: "catalogue" });
    expect((await listerGamme(pg)).map((g) => g.cle)).toEqual([
      "Générali::Espace Invest",
      "Générali::Vie Plus",
      "Nouvel Assureur::Nouveau Contrat",
    ]);
  });
});
