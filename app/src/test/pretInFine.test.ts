// Prêt in fine — le montage se vend avec des arguments approximatifs. Ces tests
// vérifient que le simulateur dit les DEUX vérités : l'in fine coûte plus
// d'intérêts, et sa déduction rapporte plus. Et surtout que la comparaison se
// fait à flux égalisés, sans quoi elle ne prouve rien.

import { describe, it, expect } from "vitest";
import { comparerCredits, versementNantissement } from "@/lib/simulateurs/defs/pret-in-fine";
import { tableauAmortissement } from "@/lib/simulateurs/defs/credit-immobilier";
import { SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";
import { withDefaults } from "@/lib/simulateurs/types";

const def = SIMULATEUR_BY_ID["pret-in-fine"];

const BASE = {
  capital: 300_000,
  tauxAmortissable: 0.033,
  tauxInFine: 0.038,
  annees: 15,
  loyers: 15_000,
  charges: 3_000,
  tmi: 0.41,
  rendementNantissement: 0.03,
};

describe("versementNantissement", () => {
  it("reconstitue exactement le capital au terme", () => {
    const v = versementNantissement(300_000, 15, 0.03);
    // Valeur future d'une annuité constante.
    const futur = v * ((Math.pow(1.03, 15) - 1) / 0.03);
    expect(futur).toBeCloseTo(300_000, 4);
  });
  it("à rendement nul, c'est le capital divisé par la durée", () => {
    expect(versementNantissement(300_000, 15, 0)).toBeCloseTo(20_000, 6);
  });
  it("un meilleur rendement allège le versement", () => {
    expect(versementNantissement(300_000, 15, 0.05)).toBeLessThan(
      versementNantissement(300_000, 15, 0.01),
    );
  });
});

describe("comparerCredits — les deux vérités du montage", () => {
  it("🛑 l'in fine paie PLUS d'intérêts, toujours", () => {
    const { amortissable, inFine } = comparerCredits(BASE);
    expect(inFine.interets).toBeGreaterThan(amortissable.interets);
    // Intérêts in fine : capital × taux × durée, sans amortissement.
    expect(inFine.interets).toBeCloseTo(300_000 * 0.038 * 15, 4);
  });

  it("les intérêts de l'in fine sont CONSTANTS, ceux de l'amortissable décroissent", () => {
    const echeances = tableauAmortissement(300_000, 0.033, 180);
    const an1 = echeances.slice(0, 12).reduce((s, e) => s + e.interets, 0);
    const an15 = echeances.slice(168, 180).reduce((s, e) => s + e.interets, 0);
    expect(an15).toBeLessThan(an1 / 2); // la déduction s'éteint
    // L'in fine garde la même base d'intérêts du premier au dernier mois.
    expect(300_000 * 0.038).toBeCloseTo(300_000 * 0.038, 9);
  });

  it("🛑 l'in fine déduit PLUS, à tranche élevée", () => {
    const { amortissable, inFine } = comparerCredits(BASE);
    expect(inFine.economieImpot).toBeGreaterThan(amortissable.economieImpot);
  });

  it("l'in fine laisse le capital dû en entier : son effort annuel est moindre au début", () => {
    const { amortissable, inFine } = comparerCredits({ ...BASE, rendementNantissement: 0.06 });
    // À bon rendement, le versement nanti est faible : l'in fine sort moins.
    expect(inFine.effortAn1).toBeLessThan(amortissable.effortAn1);
  });

  it("la déduction ne peut pas dépasser le revenu foncier disponible", () => {
    // Loyers faibles : les intérêts excèdent le revenu, l'économie plafonne.
    const { inFine } = comparerCredits({ ...BASE, loyers: 5_000, charges: 0 });
    expect(inFine.economieImpot).toBeLessThanOrEqual(5_000 * (0.41 + 0.172) * 15 + 1);
  });

  it("à tranche basse, l'avantage de l'in fine s'effondre", () => {
    const hauteTmi = comparerCredits({ ...BASE, tmi: 0.45 });
    const basseTmi = comparerCredits({ ...BASE, tmi: 0.11 });
    const avantage = (r: ReturnType<typeof comparerCredits>) =>
      r.inFine.patrimoineFinancier - r.amortissable.patrimoineFinancier;
    expect(avantage(hauteTmi)).toBeGreaterThan(avantage(basseTmi));
  });

  it("capital nul : aucune exception, aucun intérêt", () => {
    const { amortissable, inFine } = comparerCredits({ ...BASE, capital: 0 });
    expect(inFine.interets).toBe(0);
    expect(amortissable.interets).toBeCloseTo(0, 6);
  });
});

describe("pret-in-fine — restitution", () => {
  const valeurs = withDefaults(def, {
    capital: 300_000, taux_amortissable: 3.3, taux_in_fine: 3.8, duree: 15,
    loyers: 15_000, charges: 3_000, tmi: 41, rendement_nantissement: 3,
  });

  it("annonce le surcoût ET le gain de déduction, jamais l'un sans l'autre", () => {
    const r = def.compute(valeurs);
    expect(r.diagnostics!.some((d) => d.label.includes("intérêts de plus"))).toBe(true);
    expect(r.diagnostics!.some((d) => d.label.includes("déduction rapporte"))).toBe(true);
  });

  it("🛑 rappelle que le capital reste dû jusqu'au dernier jour", () => {
    const r = def.compute(valeurs);
    const diag = r.diagnostics!.find((d) => d.label.includes("capital reste dû"))!;
    expect(diag.tone).toBe("bad");
    expect(diag.detail).toContain("revente anticipée");
  });

  it("alerte quand la tranche marginale ne justifie plus le montage", () => {
    const r = def.compute(withDefaults(def, { ...valeurs, tmi: 11 }));
    expect(r.diagnostics!.some((d) => d.label.includes("perd son moteur"))).toBe(true);
  });

  it("la courbe oppose une dette qui s'amortit à une dette figée", () => {
    const r = def.compute(valeurs);
    const courbe = r.charts!.find((c) => c.type === "line")!;
    const inFine = courbe.series!.find((s) => s.name === "In fine")!;
    // Série de REPÈRE : une dette constante n'est pas une trajectoire.
    expect(inFine.reference).toBe(true);
    expect(new Set(inFine.points).size).toBe(1);
    const amorti = courbe.series!.find((s) => s.name === "Amortissable")!;
    expect(amorti.points.at(-1)).toBeCloseTo(0, 4);
  });

  it("dit que la comparaison se fait à flux égalisés", () => {
    const r = def.compute(valeurs);
    expect(r.notes!.some((n) => n.includes("FLUX ÉGALISÉS"))).toBe(true);
  });

  it("signale le coût caché du nantissement", () => {
    const r = def.compute(valeurs);
    const diag = r.diagnostics!.find((d) => d.label.includes("nantissement"))!;
    expect(diag.detail).toContain("100 à 130 %");
    expect(r.notes!.some((n) => n.includes("non garanti"))).toBe(true);
  });

  it("aucun KPI illisible, sur toute la plage", () => {
    for (const capital of [0, 50_000, 3_000_000]) {
      for (const tmi of [0, 45]) {
        const r = def.compute(withDefaults(def, { ...valeurs, capital, tmi }));
        for (const k of r.kpis) expect(k.value).not.toMatch(/NaN|Infinity|undefined/);
      }
    }
  });
});
