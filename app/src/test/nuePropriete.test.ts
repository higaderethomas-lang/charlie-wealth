// Investissement en nue-propriété — la plaquette vend une décote, le simulateur
// doit rendre un rendement comparable à un placement. Ces tests vérifient la
// clé ÉCONOMIQUE (et non un forfait), la comparaison à mise égale, et que
// l'impôt sur la fortune immobilière n'entre pas dans le calcul (hors périmètre).

import { describe, it, expect } from "vitest";
import { calculerNuePropriete, cleEconomique } from "@/lib/simulateurs/defs/nue-propriete";
import { PS_TAUX_MAINTENU } from "@/lib/simulateurs/fiscal";
import { SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";
import { withDefaults } from "@/lib/simulateurs/types";

const def = SIMULATEUR_BY_ID["nue-propriete"];

const BASE = {
  valeurPleinePropriete: 300_000,
  decote: 0.35,
  annees: 15,
  revalorisation: 0.01,
  rendementLocatif: 0.045,
  tmi: 0.41,
  rendementReplacement: 0.04,
};

describe("clé économique du démembrement temporaire", () => {
  it("croît avec la durée et avec le rendement locatif", () => {
    const court = cleEconomique({ rendementLocatif: 0.045, annees: 10, tauxActualisation: 0.04 });
    const long = cleEconomique({ rendementLocatif: 0.045, annees: 20, tauxActualisation: 0.04 });
    expect(long).toBeGreaterThan(court);
    const faible = cleEconomique({ rendementLocatif: 0.02, annees: 15, tauxActualisation: 0.04 });
    expect(cleEconomique({ rendementLocatif: 0.06, annees: 15, tauxActualisation: 0.04 })).toBeGreaterThan(faible);
  });

  it("🛑 dépend de la rentabilité du bien, pas d'un forfait", () => {
    // Un forfait rendrait la même part d'usufruit quelle que soit la
    // rentabilité du bien. La clé économique, elle, en dépend.
    const a = cleEconomique({ rendementLocatif: 0.02, annees: 15, tauxActualisation: 0.04 });
    const b = cleEconomique({ rendementLocatif: 0.07, annees: 15, tauxActualisation: 0.04 });
    expect(a).not.toBeCloseTo(b, 2);
  });

  it("reste bornée à 95 % de la valeur du bien", () => {
    expect(cleEconomique({ rendementLocatif: 0.2, annees: 30, tauxActualisation: 0.01 })).toBeLessThanOrEqual(0.95);
  });

  it("durée nulle : aucun usufruit à valoriser", () => {
    expect(cleEconomique({ rendementLocatif: 0.045, annees: 0, tauxActualisation: 0.04 })).toBe(0);
  });
});

describe("calculerNuePropriete", () => {
  it("le rendement vient de la décote et de la revalorisation", () => {
    const r = calculerNuePropriete(BASE);
    expect(r.prixNue).toBeCloseTo(195_000, 6);
    expect(r.valeurTerme).toBeCloseTo(300_000 * Math.pow(1.01, 15), 4);
    expect(r.rendementAnnualise).toBeCloseTo(
      Math.pow(r.valeurTerme / 195_000, 1 / 15) - 1, 9,
    );
  });

  it("🛑 sans revalorisation, toute la performance vient de la décote", () => {
    const r = calculerNuePropriete({ ...BASE, revalorisation: 0 });
    expect(r.valeurTerme).toBe(300_000);
    // (1 / 0,65)^(1/15) − 1 ≈ 2,90 %.
    expect(r.rendementAnnualise).toBeCloseTo(Math.pow(1 / 0.65, 1 / 15) - 1, 9);
    expect(r.rendementAnnualise).toBeGreaterThan(0);
  });

  it("une décote plus forte augmente le rendement", () => {
    const faible = calculerNuePropriete({ ...BASE, decote: 0.2 });
    const forte = calculerNuePropriete({ ...BASE, decote: 0.45 });
    expect(forte.rendementAnnualise).toBeGreaterThan(faible.rendementAnnualise);
  });

  it("l'impôt évité se calcule sur les loyers ET les prélèvements fonciers", () => {
    const r = calculerNuePropriete(BASE);
    const loyer = 300_000 * 0.045;
    expect(r.impotEvite).toBeCloseTo(loyer * (0.41 + PS_TAUX_MAINTENU) * 15, 4);
  });

  it("la pleine propriété replace ses loyers nets, sans autre ponction", () => {
    const r = calculerNuePropriete({ ...BASE, rendementReplacement: 0 });
    const loyerNet = 300_000 * 0.045 * (1 - 0.41 - PS_TAUX_MAINTENU);
    expect(r.patrimoinePleinePropriete).toBeCloseTo(r.valeurTerme + loyerNet * 15, 4);
  });

  it("valeur nulle : aucun rendement, aucune exception", () => {
    const r = calculerNuePropriete({ ...BASE, valeurPleinePropriete: 0 });
    expect(r.rendementAnnualise).toBe(0);
    expect(r.prixNue).toBe(0);
  });
});

describe("nue-propriete — restitution", () => {
  const valeurs = withDefaults(def, {
    valeur_pleine_propriete: 300_000, decote: 35, duree: 15,
    rendement_locatif: 4.5, revalorisation: 1, tmi: 41,
    rendement_replacement: 4,
  });

  it("🛑 compare à MISE DE DÉPART ÉGALE, solde replacé", () => {
    // Sans replacer le solde, la nue-propriété gagnerait par construction :
    // elle mobilise moins de capital.
    const r = def.compute(valeurs);
    const table = r.tables![0];
    expect(table.rows[1][0]).toContain("Solde disponible");
    // Le solde du nu-propriétaire vaut la décote, celui du plein propriétaire zéro.
    expect(table.rows[1][1].replace(/\s/g, "")).toContain("105000");
    expect(table.rows[1][2].replace(/\s/g, "")).toBe("0€");
    expect(r.diagnostics!.some((d) => d.detail.includes("Comparaison honnête"))).toBe(true);
  });

  it("🛑 plus aucun champ, indicateur ni ligne liés à l'IFI (hors périmètre)", () => {
    expect(def.fields.map((f) => f.key)).not.toContain("assujetti_ifi");
    expect(def.fields.map((f) => f.key)).not.toContain("taux_ifi");
    const r = def.compute(valeurs);
    expect(JSON.stringify(r)).not.toMatch(/\bIFI\b|968/);
  });

  it("situe la décote proposée face à sa valeur économique", () => {
    // Décote très faible : le simulateur doit le dire, c'est le point à négocier.
    const r = def.compute(withDefaults(def, { ...valeurs, decote: 10 }));
    const diag = r.diagnostics!.find((d) => d.label.includes("inférieure"))!;
    expect(diag.tone).toBe("bad");
    expect(diag.detail).toContain("à négocier");
  });

  it("rappelle l'absence totale de revenus pendant la durée", () => {
    const r = def.compute(valeurs);
    const diag = r.diagnostics!.find((d) => d.label.includes("Aucun revenu"))!;
    expect(diag.tone).toBe("warn");
    expect(diag.detail).toContain("risque locatif");
  });

  it("dit que la plus-value ultérieure se calcule sur le prix décoté", () => {
    const r = def.compute(valeurs);
    expect(r.notes!.some((n) => n.includes("prix payé pour la nue-propriété"))).toBe(true);
  });

  it("la cascade part du prix payé et arrive à la valeur au terme", () => {
    const r = def.compute(valeurs);
    const cascade = r.charts!.find((c) => c.type === "waterfall")!;
    const solde = cascade.start!.value + cascade.items!.reduce((s, i) => s + i.value, 0);
    const terme = Number(r.kpis.find((k) => k.label === "Valeur au terme")!.value.replace(/[^\d]/g, ""));
    expect(Math.round(solde)).toBe(terme);
  });

  it("🛑 les alias portent tous l'idée d'ACHETER", () => {
    // « Donner la nue-propriété » est une transmission, sujet hors périmètre :
    // rien ici ne doit l'attirer.
    expect(def.aliases!.some((a) => a === "nue-propriété")).toBe(false);
    expect(def.aliases!.every((a) => !/^nue.propriété$/i.test(a))).toBe(true);
  });

  it("aucun KPI illisible, sur toute la plage", () => {
    for (const decote of [0, 35, 90]) {
      for (const valeur of [0, 100_000, 10_000_000]) {
        const r = def.compute(withDefaults(def, {
          ...valeurs, decote, valeur_pleine_propriete: valeur,
        }));
        for (const k of r.kpis) expect(k.value).not.toMatch(/NaN|Infinity|undefined/);
      }
    }
  });
});
