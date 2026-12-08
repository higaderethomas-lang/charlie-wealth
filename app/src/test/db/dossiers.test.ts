// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createPg, applySchema } from "@/lib/db/engine";
import {
  contenuValide, creerDossier, DossierInvalide, listerDossiers, lireDossier, modifierDossier, nomValide, supprimerDossier,
} from "@/lib/dossiers";

let pg: PGlite;
beforeAll(async () => {
  pg = await createPg();
  await applySchema(pg, { seed: false });
}, 120_000);
afterAll(async () => { await pg.close(); });
beforeEach(async () => { await pg.query("DELETE FROM dossiers"); });

const contenu = { local: { charlie_client_profile: '{"age":52}' }, session: { charlie_studio_snapshot: "{}" } };

describe("dossiers clients", () => {
  it("créer, relire, lister du plus récent au plus ancien", async () => {
    const a = await creerDossier(pg, "  M. et Mme   Durand ", contenu);
    expect(a.nom).toBe("M. et Mme Durand");
    expect((await lireDossier(pg, a.id))?.contenu).toEqual(contenu);
    const b = await creerDossier(pg, "Mme Martin", contenu);
    await pg.query("UPDATE dossiers SET modifie_le = now() - interval '1 day' WHERE id = $1", [a.id]);
    expect((await listerDossiers(pg)).map((d) => d.id)).toEqual([b.id, a.id]);
  });

  it("modifier le contenu ou le nom ; dossier absent : null", async () => {
    const a = await creerDossier(pg, "Durand", contenu);
    const m = await modifierDossier(pg, a.id, { contenu: { local: {}, session: { charlie_comparison: "[]" } } });
    expect(m?.contenu.session).toEqual({ charlie_comparison: "[]" });
    expect((await modifierDossier(pg, a.id, { nom: "Durand (succession)" }))?.nom).toBe("Durand (succession)");
    expect(await modifierDossier(pg, "inconnu", { nom: "x" })).toBeNull();
  });

  it("supprimer", async () => {
    const a = await creerDossier(pg, "Durand", contenu);
    expect(await supprimerDossier(pg, a.id)).toBe(true);
    expect(await supprimerDossier(pg, a.id)).toBe(false);
    expect(await lireDossier(pg, a.id)).toBeNull();
  });

  it("nom vide ou trop long : refusé", () => {
    expect(() => nomValide("   ")).toThrow(DossierInvalide);
    expect(() => nomValide("x".repeat(121))).toThrow(DossierInvalide);
  });

  it("contenu : seules les paires texte sont gardées", () => {
    expect(contenuValide({ local: { a: "1", b: 2 }, session: "x", autre: {} })).toEqual({ local: { a: "1" }, session: {} });
    expect(contenuValide(null)).toEqual({ local: {}, session: {} });
  });
});
