// PER en sortie — le piège du produit. Ces tests vérifient que le simulateur
// dit la vérité sur le point qui coûte le plus cher au client : la réintégration
// des versements déduits au barème de l'année, et l'effet de tranche qu'elle
// provoque.

import { describe, it, expect } from "vitest";
import { sortieCapital, sortieRente } from "@/lib/simulateurs/defs/per-sortie";
import {
  computeIR,
  nombreParts,
  abattementPensions,
  PS_RENTE_RETRAITE,
  PS_TAUX_MOBILIER,
  PFU_IR,
} from "@/lib/simulateurs/fiscal";
import { SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";
import { withDefaults } from "@/lib/simulateurs/types";

const def = SIMULATEUR_BY_ID["per-sortie"];
const { parts, partsBase } = nombreParts("couple", 0);

describe("abattement de 10 % sur les pensions", () => {
  it("plafonné au foyer, minimum par pensionné", () => {
    expect(abattementPensions(20_000, 2026)).toBeCloseTo(2_000, 6);
    // Au-delà de 44 390 €, le plafond de 4 439 € mord.
    expect(abattementPensions(80_000, 2026)).toBe(4_439);
    // Sous le plancher, le minimum s'applique — sans dépasser la pension.
    expect(abattementPensions(2_000, 2026)).toBe(454);
    expect(abattementPensions(200, 2026)).toBe(200);
    // Deux pensionnés : deux fois le minimum, un seul plafond.
    expect(abattementPensions(2_000, 2026, 2)).toBe(908);
    expect(abattementPensions(80_000, 2026, 2)).toBe(4_439);
  });
  it("suit le millésime", () => {
    expect(abattementPensions(80_000, 2025)).toBe(4_399);
    expect(abattementPensions(80_000, 2026)).toBe(4_439);
  });
});

describe("sortieCapital — la part déduite passe au barème", () => {
  const commun = {
    partDeduite: 150_000, partNonDeduite: 0, gains: 50_000,
    autresRevenus: 30_000, parts, partsBase, millesime: 2026 as const,
  };

  it("l'impôt sur la part déduite se calcule PAR DIFFÉRENCE, pas par TMI × montant", () => {
    const r = sortieCapital({ ...commun, annees: 1 });
    // Contrôle indépendant : IR(30 000 + 150 000) − IR(30 000), couple 2 parts.
    const attendu = computeIR(180_000, parts, partsBase, 2026).impot
      - computeIR(30_000, parts, partsBase, 2026).impot;
    const irGains = 50_000 * PFU_IR;
    expect(r.ir).toBeCloseTo(attendu + irGains, 4);
    expect(r.ps).toBeCloseTo(50_000 * PS_TAUX_MOBILIER, 6);
  });

  it("🛑 l'étalement réduit l'impôt : c'est tout l'objet du simulateur", () => {
    const uneFois = sortieCapital({ ...commun, annees: 1 });
    const etale = sortieCapital({ ...commun, annees: 5 });
    expect(etale.impotTotal).toBeLessThan(uneFois.impotTotal);
  });

  it("les gains ne gagnent RIEN à l'étalement : le PFU ignore les tranches", () => {
    const uneFois = sortieCapital({ ...commun, annees: 1 });
    const etale = sortieCapital({ ...commun, annees: 10 });
    // La part de prélèvements sociaux, assise sur les seuls gains, ne bouge pas.
    expect(etale.ps).toBeCloseTo(uneFois.ps, 6);
  });

  it("versements NON déduits : aucun impôt sur le revenu sur le capital", () => {
    const r = sortieCapital({
      partDeduite: 0, partNonDeduite: 150_000, gains: 50_000,
      autresRevenus: 30_000, parts, partsBase, annees: 1, millesime: 2026,
    });
    // Seuls les gains sont taxés, au PFU.
    expect(r.ir).toBeCloseTo(50_000 * PFU_IR, 6);
    expect(r.impotTotal).toBeCloseTo(50_000 * (PFU_IR + PS_TAUX_MOBILIER), 6);
  });

  it("capital nul : aucun impôt, aucune exception", () => {
    const r = sortieCapital({
      partDeduite: 0, partNonDeduite: 0, gains: 0,
      autresRevenus: 30_000, parts, partsBase, annees: 1, millesime: 2026,
    });
    expect(r.impotTotal).toBe(0);
    expect(r.tauxEffectif).toBe(0);
  });
});

describe("sortieRente — deux régimes selon l'origine des versements", () => {
  it("🛑 une rente issue de versements déduits supporte 10,1 %, PAS 18,6 %", () => {
    const r = sortieRente({
      partDeduite: 200_000, partNonDeduite: 0, gains: 0,
      autresRevenus: 30_000, parts, partsBase,
      tauxConversion: 0.05, age: 64, dureeService: 20, millesime: 2026,
    });
    // Toute la rente relève des pensions : PS = rente brute × 10,1 %.
    expect(r.renteBrute).toBeCloseTo(10_000, 6);
    expect(r.ps / 20).toBeCloseTo(10_000 * PS_RENTE_RETRAITE, 6);
    // Et surtout pas le taux du capital.
    expect(r.ps / 20).not.toBeCloseTo(10_000 * PS_TAUX_MOBILIER, 1);
  });

  it("une rente issue de versements non déduits relève du titre onéreux", () => {
    const r = sortieRente({
      partDeduite: 0, partNonDeduite: 200_000, gains: 0,
      autresRevenus: 30_000, parts, partsBase,
      tauxConversion: 0.05, age: 64, dureeService: 20, millesime: 2026,
    });
    // 40 % imposables à 64 ans, prélèvements du capital sur cette fraction.
    expect(r.ps / 20).toBeCloseTo(10_000 * 0.4 * PS_TAUX_MOBILIER, 6);
  });

  it("un contrat mixte ventile la rente entre les deux régimes", () => {
    const r = sortieRente({
      partDeduite: 100_000, partNonDeduite: 100_000, gains: 0,
      autresRevenus: 30_000, parts, partsBase,
      tauxConversion: 0.05, age: 64, dureeService: 20, millesime: 2026,
    });
    const psAnnuel = r.ps / 20;
    // Moitié pension (10,1 % du brut), moitié onéreux (18,6 % de 40 %).
    expect(psAnnuel).toBeCloseTo(5_000 * PS_RENTE_RETRAITE + 5_000 * 0.4 * PS_TAUX_MOBILIER, 6);
  });
});

describe("per-sortie — restitution", () => {
  const valeurs = withDefaults(def, {
    capital: 200_000, versements: 150_000, deduits: "oui",
    autres_revenus: 30_000, situation: "couple", enfants: 0,
    etalement: 5, age: 64, millesime: 2026,
  });

  it("alerte sur le saut de tranche d'une sortie en une fois", () => {
    const r = def.compute(valeurs);
    const diag = r.diagnostics!.find((d) => d.label.includes("une fois"))!;
    expect(diag.tone).toBe("bad");
    expect(diag.detail).toContain("piège du PER");
  });

  it("chiffre l'économie de l'étalement", () => {
    const r = def.compute(valeurs);
    const eco = Number(r.kpis.find((k) => k.label === "Économie de l'étalement")!.value.replace(/[^\d]/g, ""));
    expect(eco).toBeGreaterThan(0);
    expect(r.diagnostics!.some((d) => d.label.includes("Étaler sur 5 ans"))).toBe(true);
  });

  it("dit que les gains échappent à l'étalement", () => {
    const r = def.compute(valeurs);
    expect(r.diagnostics!.some((d) => d.label.includes("jamais de l'étalement"))).toBe(true);
  });

  it("versements non déduits : annonce la franchise d'impôt", () => {
    const r = def.compute(withDefaults(def, { ...valeurs, deduits: "non" }));
    expect(r.diagnostics![0].label).toContain("franchise d'impôt");
    expect(r.diagnostics![0].tone).toBe("ok");
  });

  it("les versements ne peuvent pas dépasser le capital", () => {
    const r = def.compute(withDefaults(def, { ...valeurs, versements: 500_000 }));
    const table = r.tables!.find((t) => t.title?.includes("trois poches"))!;
    // Gains ramenés à zéro, versements plafonnés au capital.
    expect(table.total![1].replace(/\s/g, "")).toContain("200000");
    expect(table.rows[1][1].replace(/\s/g, "")).toBe("0€");
  });

  it("la cascade part du capital et arrive au net", () => {
    const r = def.compute(valeurs);
    const cascade = r.charts!.find((c) => c.type === "waterfall")!;
    expect(cascade.start!.value).toBe(200_000);
    const solde = cascade.start!.value + cascade.items!.reduce((s, i) => s + i.value, 0);
    const net = Number(r.kpis.find((k) => k.label === "Net perçu, une fois")!.value.replace(/[^\d]/g, ""));
    expect(Math.round(solde)).toBe(net);
  });

  it("aucun KPI illisible, quel que soit le dossier", () => {
    for (const capital of [0, 1_000, 5_000_000]) {
      const r = def.compute(withDefaults(def, { ...valeurs, capital, versements: capital }));
      for (const k of r.kpis) expect(k.value).not.toMatch(/NaN|Infinity|undefined/);
    }
  });
});
