// Rémunération du dirigeant — la comparaison doit se faire à BUDGET ENTREPRISE
// égal, IS compris, sinon elle favorise mécaniquement les dividendes. Ces tests
// vérifient d'abord cette symétrie, puis les règles propres à chaque statut.

import { describe, it, expect } from "vitest";
import {
  impotSocietes,
  brancheRemuneration,
  brancheDividendes,
  IS_PLAFOND_REDUIT,
} from "@/lib/simulateurs/defs/remuneration-dirigeant";
import { nombreParts, PFU_IR, PS_TAUX_MOBILIER } from "@/lib/simulateurs/fiscal";
import { SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";
import { withDefaults } from "@/lib/simulateurs/types";

const def = SIMULATEUR_BY_ID["remuneration-dirigeant"];
const { parts, partsBase } = nombreParts("couple", 0);
const PFU = PFU_IR + PS_TAUX_MOBILIER;

describe("impôt sur les sociétés", () => {
  it("taux réduit jusqu'à 42 500 €, puis taux normal", () => {
    expect(impotSocietes(42_500, true)).toBeCloseTo(42_500 * 0.15, 6);
    expect(impotSocietes(100_000, true)).toBeCloseTo(42_500 * 0.15 + 57_500 * 0.25, 6);
  });
  it("sans éligibilité, tout au taux normal", () => {
    expect(impotSocietes(100_000, false)).toBeCloseTo(25_000, 6);
    expect(impotSocietes(IS_PLAFOND_REDUIT, false)).toBeCloseTo(IS_PLAFOND_REDUIT * 0.25, 6);
  });
  it("bénéfice nul ou négatif : aucun impôt", () => {
    expect(impotSocietes(0, true)).toBe(0);
    expect(impotSocietes(-50_000, true)).toBe(0);
  });
});

describe("brancheRemuneration", () => {
  it("le budget se partage entre net et cotisations, sans IS", () => {
    const r = brancheRemuneration({
      budget: 180_000, tauxCharges: 0.8, autresRevenus: 0, parts, partsBase, millesime: 2026,
    });
    // 180 000 / 1,8 = 100 000 € de net avant impôt sur le revenu.
    expect(r.cotisations).toBeCloseTo(80_000, 6);
    expect(r.is).toBe(0); // 🛑 la rémunération est déductible : aucun IS
    expect(r.net).toBeLessThan(100_000); // l'IR est ensuite retranché
  });

  it("des charges plus lourdes laissent moins au dirigeant", () => {
    const leger = brancheRemuneration({ budget: 150_000, tauxCharges: 0.45, autresRevenus: 0, parts, partsBase, millesime: 2026 });
    const lourd = brancheRemuneration({ budget: 150_000, tauxCharges: 0.8, autresRevenus: 0, parts, partsBase, millesime: 2026 });
    expect(lourd.net).toBeLessThan(leger.net);
  });

  it("budget nul : rien, et aucune exception", () => {
    const r = brancheRemuneration({ budget: 0, tauxCharges: 0.8, autresRevenus: 0, parts, partsBase, millesime: 2026 });
    expect(r.net).toBe(0);
    expect(r.rendement).toBe(0);
  });
});

describe("brancheDividendes", () => {
  it("🛑 l'IS est prélevé AVANT le prélèvement forfaitaire", () => {
    const r = brancheDividendes({
      budget: 100_000, statut: "assimile", tauxCotisationsTns: 0.45,
      assietteSeuil10: 0, tauxReduitEligible: false,
    });
    expect(r.is).toBeCloseTo(25_000, 6);
    // Le PFU ne porte que sur les 75 000 € distribuables.
    expect(r.impotPersonnel).toBeCloseTo(75_000 * PFU, 6);
    expect(r.net).toBeCloseTo(75_000 * (1 - PFU), 6);
  });

  it("en SAS, aucune cotisation sur les dividendes, quel que soit leur montant", () => {
    const r = brancheDividendes({
      budget: 500_000, statut: "assimile", tauxCotisationsTns: 0.45,
      assietteSeuil10: 10_000, tauxReduitEligible: false,
    });
    expect(r.cotisations).toBe(0);
  });

  it("🛑 en SARL, la fraction au-delà de 10 % du capital est cotisée", () => {
    // Budget 100 000, IS 25 % → 75 000 distribuables. Seuil = 10 % de 100 000 =
    // 10 000. Part cotisée = 65 000 × 45 % = 29 250 €.
    const r = brancheDividendes({
      budget: 100_000, statut: "tns", tauxCotisationsTns: 0.45,
      assietteSeuil10: 100_000, tauxReduitEligible: false,
    });
    expect(r.cotisations).toBeCloseTo(65_000 * 0.45, 6);
    expect(r.net).toBeLessThan(
      brancheDividendes({
        budget: 100_000, statut: "assimile", tauxCotisationsTns: 0.45,
        assietteSeuil10: 100_000, tauxReduitEligible: false,
      }).net,
    );
  });

  it("un capital plus élevé relève le seuil et réduit les cotisations", () => {
    const petit = brancheDividendes({
      budget: 100_000, statut: "tns", tauxCotisationsTns: 0.45,
      assietteSeuil10: 10_000, tauxReduitEligible: false,
    });
    const gros = brancheDividendes({
      budget: 100_000, statut: "tns", tauxCotisationsTns: 0.45,
      assietteSeuil10: 800_000, tauxReduitEligible: false,
    });
    expect(gros.cotisations).toBeLessThan(petit.cotisations);
    expect(gros.net).toBeGreaterThan(petit.net);
  });

  it("dividendes entièrement sous le seuil : aucune cotisation", () => {
    const r = brancheDividendes({
      budget: 100_000, statut: "tns", tauxCotisationsTns: 0.45,
      assietteSeuil10: 1_000_000, tauxReduitEligible: false,
    });
    expect(r.cotisations).toBe(0);
  });
});

describe("remuneration-dirigeant — restitution", () => {
  const sas = withDefaults(def, {
    budget: 150_000, statut: "assimile", taux_charges: 80, taux_cotisations_tns: 45,
    is_reduit: "oui", autres_revenus: 0, situation: "couple", enfants: 0, millesime: 2026,
  });

  it("les deux branches partent du même budget", () => {
    const r = def.compute(sas);
    const table = r.tables![0];
    expect(table.rows[0][1]).toBe(table.rows[0][2]);
  });

  it("rappelle que l'IS a déjà été payé sur le dividende", () => {
    const r = def.compute(sas);
    expect(r.diagnostics!.some((d) => d.label.includes("impôt sur les sociétés"))).toBe(true);
  });

  it("🛑 rappelle toujours que le dividende n'ouvre aucun droit", () => {
    const r = def.compute(sas);
    const diag = r.diagnostics!.find((d) => d.label.includes("aucun droit"))!;
    expect(diag.tone).toBe("warn");
    expect(diag.detail).toContain("retraite");
  });

  it("en SARL, annonce le seuil des 10 % et son assiette", () => {
    const r = def.compute(withDefaults(def, {
      ...sas, statut: "tns", capital_et_cca: 50_000,
    }));
    const diag = r.diagnostics!.find((d) => d.label.includes("cotisations TNS") || d.label.includes("seuil"))!;
    expect(diag).toBeDefined();
    expect(r.notes!.some((n) => n.includes("10 % du capital"))).toBe(true);
  });

  it("en SAS, dit que le dividende échappe aux cotisations", () => {
    const r = def.compute(sas);
    expect(r.diagnostics!.some((d) => d.label.includes("échappe aux cotisations"))).toBe(true);
  });

  it("les deux cascades bouclent sur leur net respectif", () => {
    const r = def.compute(sas);
    const cascades = r.charts!.filter((c) => c.type === "waterfall");
    expect(cascades).toHaveLength(2);
    for (const c of cascades) {
      const solde = c.start!.value + c.items!.reduce((s, i) => s + i.value, 0);
      const attendu = c.title!.startsWith("Dividendes")
        ? Number(r.kpis.find((k) => k.label === "Net en dividendes")!.value.replace(/[^\d]/g, ""))
        : Number(r.kpis.find((k) => k.label === "Net en rémunération")!.value.replace(/[^\d]/g, ""));
      expect(Math.round(solde)).toBe(attendu);
    }
  });

  it("aucun KPI illisible, sur tous les statuts et budgets", () => {
    for (const statut of ["assimile", "tns"]) {
      for (const budget of [0, 30_000, 2_000_000]) {
        const r = def.compute(withDefaults(def, { ...sas, statut, budget }));
        for (const k of r.kpis) expect(k.value).not.toMatch(/NaN|Infinity|undefined/);
      }
    }
  });
});
