// Défiscalisation immobilière — la comparaison entre dispositifs est presque
// toujours faussée parce qu'on oppose un taux de RÉDUCTION à un taux de
// DÉDUCTION. Ces tests verrouillent cette distinction, puis les plafonds
// propres à chaque dispositif et le plafonnement global des niches.

import { describe, it, expect } from "vitest";
import {
  avantageDispositif,
  PLAFOND_NICHES,
  MALRAUX_PLAFOND_TRAVAUX,
  DENORMANDIE_PLAFOND,
  BAILLEUR_BASE_AMORTISSABLE,
} from "@/lib/simulateurs/defs/defisc-immobiliere";
import { PS_TAUX_MAINTENU } from "@/lib/simulateurs/fiscal";
import { SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";
import { withDefaults } from "@/lib/simulateurs/types";

const def = SIMULATEUR_BY_ID["defisc-immobiliere"];

describe("réduction contre déduction — la distinction fondatrice", () => {
  it("🛑 une RÉDUCTION vaut son montant, quelle que soit la tranche", () => {
    const a30 = avantageDispositif({ dispositif: "malraux", montant: 300_000, tmi: 0.3, taux: 0.3, annees: 4 });
    const a45 = avantageDispositif({ dispositif: "malraux", montant: 300_000, tmi: 0.45, taux: 0.3, annees: 4 });
    expect(a30.total).toBeCloseTo(90_000, 6);
    expect(a45.total).toBeCloseTo(a30.total, 6); // la TMI n'y change rien
    expect(a30.nature).toBe("reduction");
  });

  it("🛑 une DÉDUCTION ne vaut que la tranche marginale", () => {
    const a30 = avantageDispositif({ dispositif: "monument", montant: 300_000, tmi: 0.3, taux: 1, annees: 1 });
    const a45 = avantageDispositif({ dispositif: "monument", montant: 300_000, tmi: 0.45, taux: 1, annees: 1 });
    expect(a30.total).toBeCloseTo(90_000, 6);
    expect(a45.total).toBeCloseTo(135_000, 6);
    expect(a45.total).toBeGreaterThan(a30.total);
    expect(a30.nature).toBe("deduction");
  });

  it("100 % de déduction à 30 % de tranche vaut exactement 30 % de réduction", () => {
    // C'est le piège de la comparaison de comptoir : les deux se valent ici,
    // alors que les taux affichés (100 % contre 30 %) semblent incomparables.
    const deduction = avantageDispositif({ dispositif: "monument", montant: 300_000, tmi: 0.3, taux: 1, annees: 1 });
    const reduction = avantageDispositif({ dispositif: "malraux", montant: 300_000, tmi: 0.3, taux: 0.3, annees: 4 });
    expect(deduction.total).toBeCloseTo(reduction.total, 6);
  });
});

describe("plafonds propres à chaque dispositif", () => {
  it("Malraux plafonne les travaux à 400 000 €", () => {
    const a = avantageDispositif({ dispositif: "malraux", montant: 600_000, tmi: 0.41, taux: 0.3, annees: 4 });
    expect(a.assiette).toBe(MALRAUX_PLAFOND_TRAVAUX);
    expect(a.total).toBeCloseTo(120_000, 6); // le maximum du dispositif
  });

  it("Denormandie plafonne la base à 300 000 €", () => {
    const a = avantageDispositif({ dispositif: "denormandie", montant: 500_000, tmi: 0.41, taux: 0.21, annees: 12 });
    expect(a.assiette).toBe(DENORMANDIE_PLAFOND);
    expect(a.total).toBeCloseTo(63_000, 6);
  });

  it("Monument historique n'a AUCUN plafond d'assiette", () => {
    const a = avantageDispositif({ dispositif: "monument", montant: 2_000_000, tmi: 0.45, taux: 1, annees: 1 });
    expect(a.assiette).toBe(2_000_000);
    expect(a.total).toBeCloseTo(900_000, 6);
  });

  it("le bailleur privé amortit 80 % du prix, sous un plafond annuel", () => {
    const sans = avantageDispositif({
      dispositif: "bailleur_prive", montant: 300_000, tmi: 0.41, taux: 0.035, annees: 10,
    });
    expect(sans.assiette).toBeCloseTo(300_000 * BAILLEUR_BASE_AMORTISSABLE, 6);
    // 240 000 × 3,5 % = 8 400 € d'amortissement annuel.
    expect(sans.annuel).toBeCloseTo(8_400 * (0.41 + PS_TAUX_MAINTENU), 6);

    const avec = avantageDispositif({
      dispositif: "bailleur_prive", montant: 300_000, tmi: 0.41, taux: 0.035, annees: 10,
      plafondAnnuel: 8_000,
    });
    expect(avec.annuel).toBeCloseTo(8_000 * (0.41 + PS_TAUX_MAINTENU), 6);
    expect(avec.annuel).toBeLessThan(sans.annuel);
  });

  it("l'amortissement économise AUSSI les prélèvements sociaux fonciers", () => {
    // Déduit d'un revenu foncier, il évite la TMI et les 17,2 % maintenus.
    const a = avantageDispositif({
      dispositif: "bailleur_prive", montant: 100_000, tmi: 0.3, taux: 0.05, annees: 1,
    });
    const amortissement = 100_000 * BAILLEUR_BASE_AMORTISSABLE * 0.05;
    expect(a.annuel).toBeCloseTo(amortissement * (0.3 + PS_TAUX_MAINTENU), 6);
  });

  it("montant nul : aucun avantage, aucune exception", () => {
    for (const dispositif of ["malraux", "monument", "denormandie", "bailleur_prive"] as const) {
      const a = avantageDispositif({ dispositif, montant: 0, tmi: 0.41, taux: 0.3, annees: 4 });
      expect(a.total).toBe(0);
    }
  });
});

describe("plafonnement global des niches", () => {
  it("🛑 Malraux et Monument historique y échappent", () => {
    expect(avantageDispositif({ dispositif: "malraux", montant: 400_000, tmi: 0.41, taux: 0.3, annees: 4 }).plafonne).toBe(false);
    expect(avantageDispositif({ dispositif: "monument", montant: 400_000, tmi: 0.41, taux: 1, annees: 1 }).plafonne).toBe(false);
  });

  it("Denormandie y est soumis", () => {
    expect(avantageDispositif({ dispositif: "denormandie", montant: 300_000, tmi: 0.41, taux: 0.21, annees: 12 }).plafonne).toBe(true);
  });

  it("le simulateur ampute l'avantage plafonné, et le dit", () => {
    // 300 000 × 18 % sur 9 ans = 6 000 €/an : sous le plafond.
    const sous = def.compute(withDefaults(def, {
      dispositif: "denormandie", montant: 300_000, taux: 18, annees: 9, tmi: 41, autres_niches: 0,
    }));
    expect(sous.diagnostics!.some((d) => d.label.includes("tient dans le plafond"))).toBe(true);

    // Avec 6 000 € d'autres niches, la marge tombe à 4 000 € : 2 000 € perdus par an.
    const dessus = def.compute(withDefaults(def, {
      dispositif: "denormandie", montant: 300_000, taux: 18, annees: 9, tmi: 41, autres_niches: 6_000,
    }));
    const diag = dessus.diagnostics!.find((d) => d.label.includes("perdus chaque année"))!;
    expect(diag.tone).toBe("bad");
    expect(diag.detail.replace(/\s/g, "")).toContain("6000€");
  });

  it("un dispositif hors plafond n'est jamais amputé", () => {
    const r = def.compute(withDefaults(def, {
      dispositif: "malraux", montant: 400_000, taux: 30, annees: 4, tmi: 41, autres_niches: 9_000,
    }));
    const total = Number(r.kpis[0].value.replace(/[^\d]/g, ""));
    expect(total).toBe(120_000);
    expect(r.diagnostics!.some((d) => d.label.includes("échappe au plafonnement"))).toBe(true);
  });
});

describe("defisc-immobiliere — restitution", () => {
  it("alerte quand une déduction est vendue à une tranche basse", () => {
    const r = def.compute(withDefaults(def, {
      dispositif: "monument", montant: 300_000, taux: 100, annees: 1, tmi: 11,
    }));
    const diag = r.diagnostics!.find((d) => d.label.includes("rapporte peu"))!;
    expect(diag.tone).toBe("bad");
  });

  it("prévient qu'une réduction est PERDUE si l'impôt ne l'absorbe pas", () => {
    const r = def.compute(withDefaults(def, {
      dispositif: "malraux", montant: 400_000, taux: 30, annees: 4, tmi: 41,
    }));
    const diag = r.diagnostics!.find((d) => d.label.includes("RÉDUCTION"))!;
    expect(diag.detail).toContain("PERDUE");
  });

  it("signale la reprise des amortissements à la revente", () => {
    const r = def.compute(withDefaults(def, {
      dispositif: "bailleur_prive", montant: 300_000, taux: 3.5, annees: 10, tmi: 41, plafond_annuel: 8_000,
    }));
    const diag = r.diagnostics!.find((d) => d.label.includes("se reprend à la revente"))!;
    expect(diag.tone).toBe("bad");
  });

  it("signale le dépassement du plafond de travaux Malraux", () => {
    const r = def.compute(withDefaults(def, {
      dispositif: "malraux", montant: 600_000, taux: 30, annees: 4, tmi: 41,
    }));
    const diag = r.diagnostics!.find((d) => d.label.includes("hors assiette"))!;
    expect(diag.detail).toContain("second plafond");
  });

  it("la cascade boucle sur l'effort net", () => {
    const r = def.compute(withDefaults(def, {
      dispositif: "malraux", montant: 300_000, taux: 30, annees: 4, tmi: 41,
    }));
    const cascade = r.charts!.find((c) => c.type === "waterfall")!;
    const solde = cascade.start!.value + cascade.items!.reduce((s, i) => s + i.value, 0);
    const effort = Number(r.kpis.find((k) => k.label === "Effort net")!.value.replace(/[^\d]/g, ""));
    expect(Math.round(solde)).toBe(effort);
  });

  it("la jauge des niches n'apparaît que pour les dispositifs plafonnés", () => {
    const plafonne = def.compute(withDefaults(def, {
      dispositif: "denormandie", montant: 300_000, taux: 18, annees: 9, tmi: 41,
    }));
    expect(plafonne.charts!.some((c) => c.title?.includes("plafond des niches"))).toBe(true);
    const libre = def.compute(withDefaults(def, {
      dispositif: "malraux", montant: 300_000, taux: 30, annees: 4, tmi: 41,
    }));
    expect(libre.charts!.some((c) => c.title?.includes("plafond des niches"))).toBe(false);
  });

  it("aucun KPI illisible, sur les quatre dispositifs", () => {
    for (const dispositif of ["malraux", "monument", "denormandie", "bailleur_prive"]) {
      for (const montant of [0, 50_000, 5_000_000]) {
        const r = def.compute(withDefaults(def, { dispositif, montant, taux: 30, annees: 4, tmi: 41 }));
        for (const k of r.kpis) expect(k.value).not.toMatch(/NaN|Infinity|undefined/);
      }
    }
  });

  it("le plafond des niches reste à 10 000 €", () => {
    expect(PLAFOND_NICHES).toBe(10_000);
  });
});
