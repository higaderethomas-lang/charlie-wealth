// Apport-cession — le montage se présente comme une exonération alors qu'il
// n'est qu'un différé, et son prix se paie en contraintes de remploi. Ces tests
// vérifient que le simulateur dit les deux, et que le durcissement du
// 21/02/2026 est bien porté.

import { describe, it, expect } from "vitest";
import {
  calculerApportCession,
  paramsRegime,
  DELAI_CESSION_LIBRE,
} from "@/lib/simulateurs/defs/apport-cession";
import { PFU_IR, PS_TAUX_MOBILIER, computeCehr, computeCdhr } from "@/lib/simulateurs/fiscal";
import { SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";
import { withDefaults } from "@/lib/simulateurs/types";

const def = SIMULATEUR_BY_ID["apport-cession"];
const PFU = PFU_IR + PS_TAUX_MOBILIER;

describe("paramsRegime — le durcissement du 21/02/2026", () => {
  it("le quota passe de 60 % à 70 %, le délai de 2 à 3 ans", () => {
    expect(paramsRegime("avant_2026")).toEqual({ quota: 0.6, delaiReinvestissement: 2, conservation: 5 });
    expect(paramsRegime("depuis_2026")).toEqual({ quota: 0.7, delaiReinvestissement: 3, conservation: 5 });
  });
});

describe("calculerApportCession", () => {
  const BASE = {
    prixCession: 3_000_000,
    prixAcquisition: 100_000,
    cessionDansLesTroisAns: true,
    regime: "depuis_2026" as const,
    situation: "seul" as const,
    autresRevenus: 0,
  };

  it("l'impôt en report vaut EXACTEMENT celui d'une cession directe", () => {
    // 🛑 Le report ne réduit rien : il décale. Toute autre valeur laisserait
    // croire à une exonération partielle.
    const r = calculerApportCession(BASE);
    const pv = 2_900_000;
    const cehr = computeCehr(pv, "seul").contribution;
    const cdhr = computeCdhr({
      rfr: pv,
      situation: "seul",
      impotRevenu: 0,
      cehr,
      prelevementsLiberatoires: pv * PFU_IR,
    }).contribution;
    const attendu = pv * PFU + cehr + cdhr;
    expect(r.plusValue).toBe(pv);
    expect(r.impotDirect).toBeCloseTo(attendu, 4);
    expect(r.impotReporte).toBe(r.impotDirect);
  });

  it("🔴 la contribution différentielle pèse sur la CESSION DIRECTE", () => {
    // Elle vise exactement ce cas : une plus-value au prélèvement forfaitaire de
    // 12,8 % laisse le taux moyen sous le plancher de 20 % du revenu de
    // référence. L'omettre sous-estimait le coût de la cession directe, donc
    // sous-vendait le report. Cible 20 % × 2 900 000 = 580 000, contre
    // 371 200 d'impôt forfaitaire + 103 500 de contribution exceptionnelle
    // = 474 700 déjà acquittés → 105 300. 🛑 Prélèvements sociaux exclus.
    const r = calculerApportCession(BASE);
    expect(r.cdhr).toBeCloseTo(105_300, 4);
    expect(r.impotDirect).toBeCloseTo(r.plusValue * PFU + r.cehr + r.cdhr, 4);
  });

  it("la holding encaisse le prix ENTIER, sans fiscalité immédiate", () => {
    const r = calculerApportCession(BASE);
    expect(r.tresorerieHolding).toBe(3_000_000);
    expect(r.disponibleDirect).toBeCloseTo(3_000_000 - r.impotDirect, 4);
    expect(r.tresorerieHolding).toBeGreaterThan(r.disponibleDirect);
  });

  it("🛑 le remploi porte sur le PRIX DE CESSION, pas sur la plus-value", () => {
    // Erreur classique : appliquer le quota à la plus-value donnerait un montant
    // bien plus faible, et un « libre » très surestimé.
    const r = calculerApportCession(BASE);
    expect(r.aReinvestir).toBeCloseTo(3_000_000 * 0.7, 6);
    expect(r.aReinvestir).not.toBeCloseTo(2_900_000 * 0.7, 0);
    expect(r.libre).toBeCloseTo(900_000, 6);
  });

  it("l'ancien régime laissait 40 % libres, le nouveau n'en laisse que 30", () => {
    const ancien = calculerApportCession({ ...BASE, regime: "avant_2026" });
    const nouveau = calculerApportCession(BASE);
    expect(ancien.libre).toBeCloseTo(1_200_000, 6);
    expect(nouveau.libre).toBeCloseTo(900_000, 6);
    expect(nouveau.libre).toBeLessThan(ancien.libre);
  });

  it(`au-delà de ${DELAI_CESSION_LIBRE} ans, aucun réinvestissement n'est imposé`, () => {
    const r = calculerApportCession({ ...BASE, cessionDansLesTroisAns: false });
    expect(r.aReinvestir).toBe(0);
    expect(r.libre).toBe(3_000_000);
  });

  it("un couple entre plus tard dans la contribution sur les hauts revenus", () => {
    const seul = calculerApportCession(BASE);
    const couple = calculerApportCession({ ...BASE, situation: "couple" });
    expect(couple.impotDirect).toBeLessThan(seul.impotDirect);
  });

  it("sans plus-value, il n'y a rien à reporter", () => {
    const r = calculerApportCession({ ...BASE, prixCession: 80_000, prixAcquisition: 100_000 });
    expect(r.plusValue).toBe(0);
    expect(r.impotReporte).toBe(0);
  });
});

describe("apport-cession — restitution", () => {
  const valeurs = withDefaults(def, {
    prix_cession: 3_000_000, prix_acquisition: 100_000, delai_cession: "avant",
    regime: "depuis_2026", situation: "seul", autres_revenus: 0,
    rendement: 5, duree_report: 10,
  });

  it("🛑 dit que l'impôt est DIFFÉRÉ, pas effacé", () => {
    const r = def.compute(valeurs);
    const diag = r.diagnostics!.find((d) => d.label.includes("différés"))!;
    expect(diag.label).toContain("pas effacés");
    expect(diag.detail).toContain("redevient exigible");
  });

  it("chiffre la valeur du report plutôt que de la proclamer", () => {
    const r = def.compute(valeurs);
    const gain = Number(
      r.kpis.find((k) => k.label.includes("Gain du report"))!.value.replace(/[^\d]/g, ""),
    );
    // L'impôt différé placé à 5 % pendant 10 ans : il produit environ 63 % de
    // sa valeur.
    const impot = Number(r.kpis[0].value.replace(/[^\d]/g, ""));
    expect(gain).toBeCloseTo(Math.round(impot * (Math.pow(1.05, 10) - 1)), -2);
  });

  it("annonce ce qui est réellement libre, distinct du prix de vente", () => {
    const r = def.compute(valeurs);
    const libre = Number(r.kpis.find((k) => k.label === "Réellement libre")!.value.replace(/[^\d]/g, ""));
    expect(libre).toBe(900_000);
    const diag = r.diagnostics!.find((d) => d.label.includes("réinvestis"))!;
    expect(diag.tone).toBe("bad");
    expect(diag.detail).toContain("confond avec le prix de vente");
  });

  it("signale le durcissement quand le régime 2026 s'applique", () => {
    const r = def.compute(valeurs);
    expect(r.diagnostics!.some((d) => d.label.includes("21 février 2026"))).toBe(true);
    // Et pas sur l'ancien régime.
    const ancien = def.compute(withDefaults(def, { ...valeurs, regime: "avant_2026" }));
    expect(ancien.diagnostics!.some((d) => d.label.includes("21 février 2026"))).toBe(false);
  });

  it("avertit que le remploi échoue plus souvent que le montage", () => {
    const r = def.compute(valeurs);
    const diag = r.diagnostics!.find((d) => d.label.includes("remploi échoue"))!;
    expect(diag.tone).toBe("bad");
    expect(diag.detail).toContain("AVANT la cession");
  });

  it("rappelle l'exit tax, sans rien dire de la transmission (hors périmètre)", () => {
    const r = def.compute(valeurs);
    const textes = JSON.stringify(r);
    expect(textes).not.toMatch(/titre gratuit|décès|héritier/i);
    expect(r.diagnostics!.some((d) => d.label.includes("hors de France"))).toBe(true);
  });

  it("la jauge de remploi n'apparaît que si le remploi est dû", () => {
    const avec = def.compute(valeurs);
    expect(avec.charts!.some((c) => c.title?.includes("vraiment affecter"))).toBe(true);
    const sans = def.compute(withDefaults(def, { ...valeurs, delai_cession: "apres" }));
    expect(sans.charts!.some((c) => c.title?.includes("vraiment affecter"))).toBe(false);
    expect(sans.diagnostics!.some((d) => d.label.includes("aucun réinvestissement"))).toBe(true);
  });

  it("la cascade de cession directe boucle sur le capital disponible", () => {
    const r = def.compute(valeurs);
    const cascade = r.charts!.find((c) => c.type === "waterfall")!;
    const solde = cascade.start!.value + cascade.items!.reduce((s, i) => s + i.value, 0);
    const dispo = Number(
      r.kpis.find((k) => k.label === "Disponible en cession directe")!.value.replace(/[^\d]/g, ""),
    );
    expect(Math.round(solde)).toBe(dispo);
  });

  it("aucun KPI illisible, sur toute la plage", () => {
    for (const prix of [0, 100_000, 50_000_000]) {
      const r = def.compute(withDefaults(def, { ...valeurs, prix_cession: prix }));
      for (const k of r.kpis) expect(k.value).not.toMatch(/NaN|Infinity|undefined/);
    }
  });
});
