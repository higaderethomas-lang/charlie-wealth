// Exit tax — un impôt sur une plus-value jamais encaissée. L'essentiel du
// conseil tient dans trois questions binaires : suis-je assujetti, ai-je le
// sursis, combien de temps dois-je conserver. Ces tests les verrouillent.

import { describe, it, expect } from "vitest";
import {
  calculerExitTax,
  EXIT_SEUIL_VALEUR,
  EXIT_SEUIL_PARTICIPATION,
  EXIT_ANNEES_RESIDENCE,
  EXIT_SEUIL_DEGREVEMENT,
  EXIT_DELAI_COURT,
  EXIT_DELAI_LONG,
} from "@/lib/simulateurs/defs/exit-tax";
import { PFU_IR, PS_TAUX_MOBILIER } from "@/lib/simulateurs/fiscal";
import { SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";
import { withDefaults } from "@/lib/simulateurs/types";

const def = SIMULATEUR_BY_ID["exit-tax"];

const BASE = {
  valeurTitres: 3_000_000,
  prixAcquisition: 200_000,
  participationMax: 0,
  anneesResidence: 10,
  destination: "ue_eee" as const,
  situation: "seul" as const,
  autresRevenus: 0,
};

describe("assujettissement — deux conditions CUMULATIVES", () => {
  it("la durée de résidence seule ne suffit pas", () => {
    const r = calculerExitTax({ ...BASE, valeurTitres: 500_000, participationMax: 0 });
    expect(r.assujetti).toBe(false);
  });

  it("le seuil de valeur seul ne suffit pas non plus", () => {
    const r = calculerExitTax({ ...BASE, anneesResidence: EXIT_ANNEES_RESIDENCE - 1 });
    expect(r.assujetti).toBe(false);
    expect(r.total).toBe(0);
  });

  it("🛑 une participation de 50 % déclenche l'impôt, quelle que soit la valeur", () => {
    // Un dirigeant de PME modeste est assujetti là où un épargnant diversifié
    // bien plus riche ne l'est pas.
    const r = calculerExitTax({
      ...BASE, valeurTitres: 400_000, prixAcquisition: 50_000,
      participationMax: EXIT_SEUIL_PARTICIPATION,
    });
    expect(r.assujetti).toBe(true);
    expect(r.total).toBeGreaterThan(0);
  });

  it("juste sous le seuil de valeur, sans participation : rien n'est dû", () => {
    const r = calculerExitTax({ ...BASE, valeurTitres: EXIT_SEUIL_VALEUR, participationMax: 0.4 });
    expect(r.assujetti).toBe(false);
  });
});

describe("montant de l'exit tax", () => {
  it("prélèvement forfaitaire sur la plus-value LATENTE", () => {
    const r = calculerExitTax(BASE);
    const pv = 2_800_000;
    expect(r.plusValueLatente).toBe(pv);
    expect(r.ir).toBeCloseTo(pv * PFU_IR, 4);
    expect(r.ps).toBeCloseTo(pv * PS_TAUX_MOBILIER, 4);
    expect(r.total).toBeCloseTo(r.ir + r.ps + r.cehr, 6);
  });

  it("la contribution sur les hauts revenus s'y ajoute", () => {
    const r = calculerExitTax(BASE);
    expect(r.cehr).toBeGreaterThan(0);
  });

  it("aucune plus-value latente : aucun impôt, même assujetti", () => {
    const r = calculerExitTax({ ...BASE, prixAcquisition: 3_000_000 });
    expect(r.assujetti).toBe(true);
    expect(r.plusValueLatente).toBe(0);
    expect(r.total).toBe(0);
  });
});

describe("sursis de paiement et dégrèvement", () => {
  it("le sursis est automatique vers l'Union et les États coopératifs", () => {
    expect(calculerExitTax({ ...BASE, destination: "ue_eee" }).sursisAutomatique).toBe(true);
    expect(calculerExitTax({ ...BASE, destination: "cooperatif" }).sursisAutomatique).toBe(true);
    expect(calculerExitTax({ ...BASE, destination: "autre" }).sursisAutomatique).toBe(false);
  });

  it("🛑 le délai de dégrèvement dépend de la VALEUR des titres", () => {
    expect(calculerExitTax({ ...BASE, valeurTitres: 1_000_000 }).delaiDegrevement).toBe(EXIT_DELAI_COURT);
    expect(calculerExitTax({ ...BASE, valeurTitres: EXIT_SEUIL_DEGREVEMENT }).delaiDegrevement).toBe(EXIT_DELAI_LONG);
    expect(calculerExitTax({ ...BASE, valeurTitres: 5_000_000 }).delaiDegrevement).toBe(EXIT_DELAI_LONG);
  });
});

describe("exit-tax — restitution", () => {
  const valeurs = withDefaults(def, {
    valeur_titres: 3_000_000, prix_acquisition: 200_000, participation_max: 0,
    annees_residence: 10, destination: "ue_eee", conservation: true,
    situation: "seul", autres_revenus: 0,
  });

  it("🛑 martèle que rien n'a été vendu", () => {
    const r = def.compute(valeurs);
    const diag = r.diagnostics!.find((d) => d.label.includes("jamais encaissée"))!;
    expect(diag.tone).toBe("bad");
    expect(diag.detail).toContain("Rien n'a été vendu");
  });

  it("la conservation ramène l'impôt à zéro, et le dit", () => {
    const r = def.compute(valeurs);
    const apres = Number(r.kpis.find((k) => k.label === "Après conservation")!.value.replace(/[^\d]/g, ""));
    expect(apres).toBe(0);
    expect(r.diagnostics!.some((d) => d.label.includes("tombe à zéro"))).toBe(true);
  });

  it("une cession anticipée rend l'impôt définitivement dû", () => {
    const r = def.compute(withDefaults(def, { ...valeurs, conservation: false }));
    const diag = r.diagnostics!.find((d) => d.label.includes("définitivement dus"))!;
    expect(diag.tone).toBe("bad");
    const apres = Number(r.kpis.find((k) => k.label === "Après conservation")!.value.replace(/[^\d]/g, ""));
    expect(apres).toBeGreaterThan(0);
  });

  it("alerte sur le coût des garanties hors zone coopérative", () => {
    const r = def.compute(withDefaults(def, { ...valeurs, destination: "autre" }));
    const diag = r.diagnostics!.find((d) => d.label.includes("garanties"))!;
    expect(diag.tone).toBe("bad");
    expect(r.kpis.find((k) => k.label === "Sursis de paiement")!.value).toBe("Sur garanties");
  });

  it("explique que c'est la participation qui déclenche, le cas échéant", () => {
    const r = def.compute(withDefaults(def, {
      ...valeurs, valeur_titres: 400_000, prix_acquisition: 50_000, participation_max: 60,
    }));
    expect(r.diagnostics!.some((d) => d.label.includes("PARTICIPATION"))).toBe(true);
  });

  it("le tableau des conditions est explicite sur chaque critère", () => {
    const r = def.compute(valeurs);
    const table = r.tables![0];
    expect(table.rows).toHaveLength(3);
    expect(table.total![1]).toBe("Oui");
  });

  it("non assujetti : la jauge situe face au seuil, sans cascade", () => {
    const r = def.compute(withDefaults(def, { ...valeurs, valeur_titres: 500_000 }));
    expect(r.charts!.some((c) => c.type === "waterfall")).toBe(false);
    const jauge = r.charts!.find((c) => c.type === "progress")!;
    expect(jauge.maxLabel).toBe("Seuil d'assujettissement");
  });

  it("rappelle les obligations déclaratives, cause de rappel n°1", () => {
    const r = def.compute(valeurs);
    const diag = r.diagnostics!.find((d) => d.label.includes("déclaratives"))!;
    expect(diag.detail).toContain("2074-ETD");
  });

  it("aucun KPI illisible, sur toute la plage", () => {
    for (const valeur of [0, 500_000, 50_000_000]) {
      for (const annees of [0, 10]) {
        const r = def.compute(withDefaults(def, {
          ...valeurs, valeur_titres: valeur, annees_residence: annees,
        }));
        for (const k of r.kpis) expect(k.value).not.toMatch(/NaN|Infinity|undefined/);
      }
    }
  });
});
