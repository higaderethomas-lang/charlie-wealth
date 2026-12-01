// Rachat de trimestres — la décision se prend sur un point mort, et l'écart
// entre les deux options se compte en milliers d'euros de pension. Ces tests
// vérifient la mécanique du régime général, puis que le simulateur refuse de
// vendre un rachat inutile.

import { describe, it, expect } from "vitest";
import {
  pensionRegimeGeneral,
  pensionApresRachat,
  TRIMESTRES_TAUX_PLEIN,
  TAUX_PLEIN,
  DECOTE_PAR_TRIMESTRE,
  DECOTE_MAX_TRIMESTRES,
} from "@/lib/simulateurs/defs/rachat-trimestres";
import { SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";
import { withDefaults } from "@/lib/simulateurs/types";

const def = SIMULATEUR_BY_ID["rachat-trimestres"];

describe("pensionRegimeGeneral", () => {
  it("taux plein et proratisation entière à 172 trimestres", () => {
    const r = pensionRegimeGeneral(42_000, TRIMESTRES_TAUX_PLEIN);
    expect(r.manquants).toBe(0);
    expect(r.taux).toBeCloseTo(TAUX_PLEIN, 9);
    expect(r.proratisation).toBe(1);
    expect(r.pensionAnnuelle).toBeCloseTo(21_000, 6);
  });

  it("la décote retire 0,625 point de taux par trimestre manquant", () => {
    const r = pensionRegimeGeneral(42_000, TRIMESTRES_TAUX_PLEIN - 8);
    expect(r.manquants).toBe(8);
    expect(r.taux).toBeCloseTo(TAUX_PLEIN - 8 * DECOTE_PAR_TRIMESTRE, 9);
  });

  it("🛑 la décote plafonne à 20 trimestres manquants", () => {
    const a20 = pensionRegimeGeneral(42_000, TRIMESTRES_TAUX_PLEIN - 20);
    const a40 = pensionRegimeGeneral(42_000, TRIMESTRES_TAUX_PLEIN - 40);
    expect(a20.taux).toBeCloseTo(a40.taux, 9);
    expect(a40.manquants).toBe(DECOTE_MAX_TRIMESTRES);
    // Au-delà, seule la proratisation continue de baisser.
    expect(a40.proratisation).toBeLessThan(a20.proratisation);
  });

  it("la proratisation ne dépasse jamais 100 %", () => {
    expect(pensionRegimeGeneral(42_000, 200).proratisation).toBe(1);
  });

  it("un salaire moyen nul donne une pension nulle, sans exception", () => {
    expect(pensionRegimeGeneral(0, 150).pensionAnnuelle).toBe(0);
  });
});

describe("pensionApresRachat — l'option change tout", () => {
  const SAM = 42_000;
  const VALIDES = 156; // 16 trimestres manquants

  it("« taux et durée » corrige la décote ET la proratisation", () => {
    const avant = pensionRegimeGeneral(SAM, VALIDES);
    const apres = pensionApresRachat(SAM, VALIDES, 8, "taux_duree");
    expect(apres.taux).toBeGreaterThan(avant.taux);
    expect(apres.proratisation).toBeGreaterThan(avant.proratisation);
  });

  it("🛑 « taux seul » NE touche PAS la proratisation", () => {
    const avant = pensionRegimeGeneral(SAM, VALIDES);
    const apres = pensionApresRachat(SAM, VALIDES, 8, "taux");
    expect(apres.taux).toBeGreaterThan(avant.taux);
    expect(apres.proratisation).toBe(avant.proratisation);
    // Elle rapporte donc strictement moins que « taux et durée ».
    expect(apres.pensionAnnuelle).toBeLessThan(
      pensionApresRachat(SAM, VALIDES, 8, "taux_duree").pensionAnnuelle,
    );
  });

  it("🛑 « taux seul » ne rapporte RIEN à qui a déjà sa durée d'assurance", () => {
    // Sans décote à effacer, l'option ne peut rien corriger.
    const avant = pensionRegimeGeneral(SAM, TRIMESTRES_TAUX_PLEIN);
    const apres = pensionApresRachat(SAM, TRIMESTRES_TAUX_PLEIN, 8, "taux");
    expect(apres.pensionAnnuelle).toBeCloseTo(avant.pensionAnnuelle, 6);
  });

  it("racheter zéro trimestre ne change rien", () => {
    const avant = pensionRegimeGeneral(SAM, VALIDES);
    for (const option of ["taux", "taux_duree"] as const) {
      expect(pensionApresRachat(SAM, VALIDES, 0, option).pensionAnnuelle)
        .toBeCloseTo(avant.pensionAnnuelle, 6);
    }
  });
});

describe("rachat-trimestres — restitution", () => {
  const valeurs = withDefaults(def, {
    sam: 42_000, trimestres_valides: 156, trimestres_rachetes: 8,
    option: "taux_duree", cout_unitaire: 4_000, tmi: 30, tmi_retraite: 11,
    age_rachat: 58, age_depart: 64,
  });

  it("le coût net retranche la déduction du revenu professionnel", () => {
    const r = def.compute(valeurs);
    const brut = Number(r.kpis.find((k) => k.label === "Coût brut")!.value.replace(/[^\d]/g, ""));
    const net = Number(r.kpis.find((k) => k.label === "Coût net du rachat")!.value.replace(/[^\d]/g, ""));
    expect(brut).toBe(32_000);
    expect(net).toBe(Math.round(32_000 * 0.7));
  });

  it("le gain affiché est NET d'impôt et de prélèvements", () => {
    const r = def.compute(valeurs);
    const diag = r.diagnostics!.find((d) => d.label.includes("nets de pension"))!;
    expect(diag.detail).toContain("jamais le brut");
  });

  it("annonce l'âge de remboursement, seul critère de décision", () => {
    const r = def.compute(valeurs);
    const kpi = r.kpis.find((k) => k.label === "Remboursé à")!;
    expect(kpi.value).toMatch(/^\d+ ans$/);
  });

  it("🛑 refuse de vendre un rachat « taux seul » à qui n'a pas de décote", () => {
    const r = def.compute(withDefaults(def, {
      ...valeurs, trimestres_valides: TRIMESTRES_TAUX_PLEIN, option: "taux",
    }));
    const diag = r.diagnostics!.find((d) => d.label.includes("n'apporte rien"))!;
    expect(diag.tone).toBe("bad");
    expect(diag.detail).toContain("le rachat serait perdu");
  });

  it("compare systématiquement les deux options", () => {
    const r = def.compute(withDefaults(def, { ...valeurs, option: "taux" }));
    const diag = r.diagnostics!.find((d) => d.label.includes("taux et durée"))!;
    expect(diag).toBeDefined();
    const table = r.tables!.find((t) => t.title?.includes("options comparées"))!;
    expect(table.rows).toHaveLength(2);
  });

  it("alerte quand la déduction est perdue faute de revenu", () => {
    const r = def.compute(withDefaults(def, { ...valeurs, tmi: 0 }));
    const diag = r.diagnostics!.find((d) => d.label.includes("Aucune économie"))!;
    expect(diag.tone).toBe("bad");
    expect(diag.detail).toContain("revenu PROFESSIONNEL");
  });

  it("🛑 rappelle que le taux plein automatique à 67 ans annule l'intérêt", () => {
    const r = def.compute(valeurs);
    const diag = r.diagnostics!.find((d) => d.label.includes("taux plein automatique"))!;
    expect(diag.tone).toBe("bad");
  });

  it("la cascade boucle sur le coût net", () => {
    const r = def.compute(valeurs);
    const cascade = r.charts!.find((c) => c.type === "waterfall")!;
    const solde = cascade.start!.value + cascade.items!.reduce((s, i) => s + i.value, 0);
    const net = Number(r.kpis.find((k) => k.label === "Coût net du rachat")!.value.replace(/[^\d]/g, ""));
    expect(Math.round(solde)).toBe(net);
  });

  it("aucun KPI illisible, même sans gain possible", () => {
    for (const valides of [0, TRIMESTRES_TAUX_PLEIN, 200]) {
      for (const option of ["taux", "taux_duree"]) {
        const r = def.compute(withDefaults(def, { ...valeurs, trimestres_valides: valides, option }));
        for (const k of r.kpis) expect(k.value).not.toMatch(/NaN|Infinity|undefined/);
      }
    }
  });
});
