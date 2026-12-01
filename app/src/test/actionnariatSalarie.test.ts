// Actionnariat salarié — trois dispositifs, trois régimes, et la même erreur
// partout : ne calculer qu'un seul des deux gains. Ces tests vérifient la
// séparation acquisition / cession, puis chaque régime contre son texte.

import { describe, it, expect } from "vitest";
import {
  imposerGainAcquisition,
  imposerGainCession,
  AGA_SEUIL_BASCULE,
  AGA_ABATTEMENT,
  CONTRIBUTION_SALARIALE,
  BSPCE_TAUX_TROIS_ANS,
  BSPCE_TAUX_COURT,
} from "@/lib/simulateurs/defs/actionnariat-salarie";
import { PFU_IR, PS_TAUX_MOBILIER, PS_TAUX_ACTIVITE } from "@/lib/simulateurs/fiscal";
import { SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";
import { withDefaults } from "@/lib/simulateurs/types";

const def = SIMULATEUR_BY_ID["actionnariat-salarie"];
// Barème neutralisé : on isole les prélèvements du calcul de l'IR.
const sansBareme = () => 0;
const aTauxFixe = (taux: number) => (base: number) => base * taux;

describe("gain de cession — toujours le régime des plus-values", () => {
  it("prélèvement forfaitaire, quel que soit le dispositif", () => {
    const r = imposerGainCession(100_000);
    expect(r.ir).toBeCloseTo(100_000 * PFU_IR, 6);
    expect(r.ps).toBeCloseTo(100_000 * PS_TAUX_MOBILIER, 6);
    expect(r.contribution).toBe(0);
  });
  it("une moins-value ne génère aucun impôt", () => {
    expect(imposerGainCession(-50_000).total).toBe(0);
  });
});

describe("actions gratuites — le seuil de 300 000 € est une BASCULE", () => {
  it("sous le seuil : abattement de 50 % sur l'IR, PS sur le gain BRUT", () => {
    const r = imposerGainAcquisition({
      gain: 200_000, dispositif: "aga", irMarginal: aTauxFixe(0.41), ancienneteTroisAns: true,
    });
    // 🛑 L'abattement ne vaut QUE pour l'impôt sur le revenu.
    expect(r.baseIr).toBeCloseTo(100_000, 6);
    expect(r.ir).toBeCloseTo(100_000 * 0.41, 6);
    expect(r.ps).toBeCloseTo(200_000 * PS_TAUX_MOBILIER, 6);
    expect(r.contribution).toBe(0); // pas de contribution sous le seuil
  });

  it("au-delà : la fraction excédentaire perd l'abattement et gagne 10 %", () => {
    const r = imposerGainAcquisition({
      gain: 500_000, dispositif: "aga", irMarginal: aTauxFixe(0.41), ancienneteTroisAns: true,
    });
    const auDela = 500_000 - AGA_SEUIL_BASCULE;
    // Assiette : 300 000 abattus de moitié, plus 200 000 en entier.
    expect(r.baseIr).toBeCloseTo(AGA_SEUIL_BASCULE * (1 - AGA_ABATTEMENT) + auDela, 6);
    // PS : capital sous le seuil, activité au-dessus.
    expect(r.ps).toBeCloseTo(AGA_SEUIL_BASCULE * PS_TAUX_MOBILIER + auDela * PS_TAUX_ACTIVITE, 6);
    expect(r.contribution).toBeCloseTo(auDela * CONTRIBUTION_SALARIALE, 6);
  });

  it("🛑 le seuil scinde, il ne bascule pas tout le gain", () => {
    // Erreur symétrique de celle du seuil AV : si le franchissement faisait
    // basculer l'intégralité, l'assiette bondirait au lieu de croître.
    const juste = imposerGainAcquisition({
      gain: AGA_SEUIL_BASCULE, dispositif: "aga", irMarginal: aTauxFixe(0.41), ancienneteTroisAns: true,
    });
    const unPeuPlus = imposerGainAcquisition({
      gain: AGA_SEUIL_BASCULE + 1_000, dispositif: "aga", irMarginal: aTauxFixe(0.41), ancienneteTroisAns: true,
    });
    // 1 000 € de plus ne coûtent que le régime salaire sur ces 1 000 €.
    expect(unPeuPlus.baseIr - juste.baseIr).toBeCloseTo(1_000, 6);
    expect(unPeuPlus.contribution).toBeCloseTo(100, 6);
  });

  it("gain nul : aucun impôt, aucune exception", () => {
    const r = imposerGainAcquisition({
      gain: 0, dispositif: "aga", irMarginal: sansBareme, ancienneteTroisAns: true,
    });
    expect(r.total).toBe(0);
  });
});

describe("stock-options — le gain de levée est un salaire", () => {
  it("barème sans abattement, PS d'activité, contribution salariale", () => {
    const r = imposerGainAcquisition({
      gain: 200_000, dispositif: "stock_options", irMarginal: aTauxFixe(0.41), ancienneteTroisAns: true,
    });
    expect(r.baseIr).toBe(200_000); // aucun abattement
    expect(r.ps).toBeCloseTo(200_000 * PS_TAUX_ACTIVITE, 6);
    expect(r.contribution).toBeCloseTo(200_000 * CONTRIBUTION_SALARIALE, 6);
  });

  it("plus lourd qu'une AGA de même montant sous le seuil", () => {
    const params = { gain: 200_000, irMarginal: aTauxFixe(0.41), ancienneteTroisAns: true };
    const so = imposerGainAcquisition({ ...params, dispositif: "stock_options" });
    const aga = imposerGainAcquisition({ ...params, dispositif: "aga" });
    expect(so.total).toBeGreaterThan(aga.total);
  });
});

describe("BSPCE — taux forfaitaire selon l'ancienneté", () => {
  it("12,8 % avec trois ans, 30 % sans", () => {
    const avec = imposerGainAcquisition({
      gain: 200_000, dispositif: "bspce", irMarginal: sansBareme, ancienneteTroisAns: true,
    });
    const sans = imposerGainAcquisition({
      gain: 200_000, dispositif: "bspce", irMarginal: sansBareme, ancienneteTroisAns: false,
    });
    expect(avec.ir).toBeCloseTo(200_000 * BSPCE_TAUX_TROIS_ANS, 6);
    expect(sans.ir).toBeCloseTo(200_000 * BSPCE_TAUX_COURT, 6);
    expect(sans.total - avec.total).toBeCloseTo(200_000 * (BSPCE_TAUX_COURT - BSPCE_TAUX_TROIS_ANS), 6);
  });

  it("aucune contribution salariale, aucun barème", () => {
    const r = imposerGainAcquisition({
      gain: 500_000, dispositif: "bspce", irMarginal: aTauxFixe(0.45), ancienneteTroisAns: true,
    });
    expect(r.contribution).toBe(0);
    // Le barème n'est pas appelé : le taux reste forfaitaire même à 500 k€.
    expect(r.ir).toBeCloseTo(500_000 * BSPCE_TAUX_TROIS_ANS, 6);
  });

  it("c'est le régime le plus favorable des trois", () => {
    const params = { gain: 400_000, irMarginal: aTauxFixe(0.41), ancienneteTroisAns: true };
    const bspce = imposerGainAcquisition({ ...params, dispositif: "bspce" });
    const aga = imposerGainAcquisition({ ...params, dispositif: "aga" });
    const so = imposerGainAcquisition({ ...params, dispositif: "stock_options" });
    expect(bspce.total).toBeLessThan(aga.total);
    expect(bspce.total).toBeLessThan(so.total);
  });
});

describe("actionnariat-salarie — restitution", () => {
  const valeurs = withDefaults(def, {
    dispositif: "aga", nombre_titres: 5_000, prix_acquisition: 0,
    valeur_attribution: 40, prix_cession: 60, autres_revenus: 60_000,
    situation: "couple", enfants: 0, millesime: 2026,
  });

  it("🛑 sépare toujours les deux gains", () => {
    const r = def.compute(valeurs);
    const table = r.tables![0];
    expect(table.rows[0][0]).toBe("Acquisition");
    expect(table.rows[1][0]).toBe("Cession");
    // Gain d'acquisition : 5 000 × 40 = 200 000. Cession : 5 000 × 20 = 100 000.
    expect(table.rows[0][1].replace(/\s/g, "")).toContain("200000");
    expect(table.rows[1][1].replace(/\s/g, "")).toContain("100000");
  });

  it("rappelle que l'abattement ne couvre pas les prélèvements sociaux", () => {
    const r = def.compute(valeurs);
    expect(r.diagnostics!.some((d) => d.label.includes("ne vaut que pour l'impôt"))).toBe(true);
  });

  it("annonce la marge restante avant la bascule", () => {
    const r = def.compute(valeurs);
    const diag = r.diagnostics!.find((d) => d.label.includes("sous le seuil"))!;
    // 300 000 − 200 000 = 100 000 € de marge.
    expect(diag.detail.replace(/\s/g, "")).toContain("100000");
  });

  it("alerte quand une partie bascule au régime du salaire", () => {
    const r = def.compute(withDefaults(def, { ...valeurs, nombre_titres: 10_000 }));
    const diag = r.diagnostics!.find((d) => d.label.includes("régime du salaire"))!;
    expect(diag.tone).toBe("bad");
    expect(diag.detail).toContain("étaler les attributions");
  });

  it("🛑 avertit qu'une moins-value ne compense pas le gain d'acquisition", () => {
    const r = def.compute(withDefaults(def, { ...valeurs, prix_cession: 20 }));
    const diag = r.diagnostics!.find((d) => d.label.includes("a perdu"))!;
    expect(diag.tone).toBe("bad");
    expect(diag.detail).toContain("valeur qu'il n'a plus");
  });

  it("rappelle que l'impôt est dû même sans vendre", () => {
    const r = def.compute(valeurs);
    expect(r.diagnostics!.some((d) => d.label.includes("même sans vendre"))).toBe(true);
  });

  it("la jauge du seuil n'existe que pour les actions gratuites", () => {
    const aga = def.compute(valeurs);
    expect(aga.charts!.some((c) => c.title?.includes("seuil de bascule"))).toBe(true);
    const bspce = def.compute(withDefaults(def, { ...valeurs, dispositif: "bspce" }));
    expect(bspce.charts!.some((c) => c.title?.includes("seuil de bascule"))).toBe(false);
  });

  it("la cascade boucle sur le net encaissé", () => {
    const r = def.compute(valeurs);
    const cascade = r.charts!.find((c) => c.type === "waterfall")!;
    const solde = cascade.start!.value + cascade.items!.reduce((s, i) => s + i.value, 0);
    const net = Number(r.kpis[0].value.replace(/[^\d]/g, ""));
    expect(Math.round(solde)).toBe(net);
  });

  it("aucun KPI illisible, sur les trois dispositifs", () => {
    for (const dispositif of ["aga", "stock_options", "bspce"]) {
      for (const nombre of [0, 100, 1_000_000]) {
        const r = def.compute(withDefaults(def, { ...valeurs, dispositif, nombre_titres: nombre }));
        for (const k of r.kpis) expect(k.value).not.toMatch(/NaN|Infinity|undefined/);
      }
    }
  });
});
