// Cession d'entreprise — vérification des montants contre un calcul à la main.
// C'est l'opération d'une vie pour le client : chaque ligne du barème est
// recalculée ici hors du code testé, jamais reprise de sa sortie.

import { describe, it, expect } from "vitest";
import { imposerCession, ABATTEMENT_DIRIGEANT } from "@/lib/simulateurs/defs/cession-entreprise";
import { SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";
import { withDefaults } from "@/lib/simulateurs/types";

const PS = 0.186;
const def = SIMULATEUR_BY_ID["cession-entreprise"];

describe("imposerCession — assiettes", () => {
  it("PFU sec : 12,8 % d'IR sur la plus-value, 18,6 % de PS", () => {
    const r = imposerCession({ plusValue: 1_000_000, abattementProportionnel: 0, abattementFixe: 0, tmi: null, nom: "PFU" });
    expect(r.ir).toBeCloseTo(128_000, 6);
    expect(r.ps).toBeCloseTo(186_000, 6);
    expect(r.impot).toBeCloseTo(314_000, 6);
    expect(r.csgDeductible).toBe(0); // pas de CSG déductible au PFU
  });

  it("🛑 l'abattement dirigeant ne réduit QUE l'impôt sur le revenu", () => {
    const r = imposerCession({ plusValue: 1_000_000, abattementProportionnel: 0, abattementFixe: 500_000, tmi: null, nom: "PFU+" });
    expect(r.baseIr).toBe(500_000);
    expect(r.ir).toBeCloseTo(64_000, 6);
    // Les prélèvements sociaux restent sur la plus-value ENTIÈRE.
    expect(r.ps).toBeCloseTo(186_000, 6);
    expect(r.impot).toBeCloseTo(250_000, 6);
  });

  it("l'abattement fixe s'impute AVANT le proportionnel", () => {
    // 1 000 000 − 500 000 = 500 000, puis 65 % d'abattement → base 175 000.
    const r = imposerCession({ plusValue: 1_000_000, abattementProportionnel: 0.65, abattementFixe: 500_000, tmi: 0.41, nom: "x" });
    expect(r.baseIr).toBeCloseTo(175_000, 6);
    // Ordre inverse (proportionnel d'abord) aurait donné 350 000 − 500 000 → 0.
    expect(r.baseIr).not.toBe(0);
  });

  it("au barème, la CSG déductible suit l'assiette d'IR", () => {
    const r = imposerCession({ plusValue: 1_000_000, abattementProportionnel: 0, abattementFixe: 500_000, tmi: 0.41, nom: "x" });
    expect(r.csgDeductible).toBeCloseTo(500_000 * 0.068 * 0.41, 6);
  });

  it("plus-value nulle ou négative : aucun impôt", () => {
    const r = imposerCession({ plusValue: -50_000, abattementProportionnel: 0, abattementFixe: 0, tmi: null, nom: "x" });
    expect(r.impot).toBe(0);
    expect(r.net).toBe(0);
  });

  it("l'abattement ne peut pas dépasser la plus-value", () => {
    const r = imposerCession({ plusValue: 200_000, abattementProportionnel: 0, abattementFixe: ABATTEMENT_DIRIGEANT, tmi: null, nom: "x" });
    expect(r.baseIr).toBe(0);
    expect(r.ir).toBe(0);
    expect(r.ps).toBeCloseTo(200_000 * PS, 6);
  });
});

describe("cession-entreprise — dossier complet", () => {
  const valeurs = withDefaults(def, {
    prix_cession: 2_000_000,
    prix_acquisition: 100_000,
    frais_cession: 0,
    dirigeant_retraite: true,
    tmi: 41,
    situation: "seul",
    autres_revenus: 0,
    titres_pre_2018: false,
  });

  it("retient le PFU avec abattement dirigeant, et le chiffre juste", () => {
    const r = def.compute(valeurs);
    // PV = 1 900 000. PFU + abattement : IR 1 400 000 × 12,8 % = 179 200 ;
    // PS 1 900 000 × 18,6 % = 353 400 → 532 600 €.
    expect(r.kpis.find((k) => k.label === "Régime retenu")!.value).toContain("abattement dirigeant");
    const impot = Number(r.kpis.find((k) => k.label === "Impôt total")!.value.replace(/[^\d]/g, ""));
    // CEHR sur un RFR de 1 900 000 (plus-value BRUTE, abattement réintégré) :
    // 3 % × 250 000 + 4 % × 1 400 000 = 7 500 + 56 000 = 63 500.
    // CDHR (art. 224) : plancher 20 % × 1 900 000 = 380 000, contre 179 200
    // d'IR + 63 500 de CEHR = 242 700 déjà acquittés → 137 300. 🛑 Les
    // prélèvements sociaux n'entrent PAS dans l'imposition retenue.
    expect(impot).toBe(532_600 + 63_500 + 137_300);
  });

  it("🔴 la contribution différentielle NEUTRALISE l'abattement dirigeant", () => {
    // Le résultat le plus contre-intuitif du dossier, et la raison pour laquelle
    // le régime se choisit sur le total : l'abattement abaisse l'impôt sur le
    // revenu sans toucher au revenu de référence, donc il creuse l'écart au
    // plancher de 20 % — que la contribution comble à l'euro près. Sans
    // abattement : IR 243 200 + CEHR 63 500 = 306 700, CDHR 73 300. Avec :
    // IR 179 200 + CEHR 63 500 = 242 700, CDHR 137 300. Total identique.
    const r = def.compute(valeurs);
    const sans = def.compute(withDefaults(def, { ...valeurs, dirigeant_retraite: false }));
    const total = (x: typeof r) =>
      Number(x.kpis.find((k) => k.label === "Impôt total")!.value.replace(/[^\d]/g, ""));
    expect(total(r)).toBe(total(sans));

    const diag = r.diagnostics!.find((d) => d.label.includes("500 000"))!;
    expect(diag.label).toContain("ne fait plus rien gagner");
  });

  it("🛑 la contribution hauts revenus porte sur la plus-value AVANT abattement", () => {
    const r = def.compute(valeurs);
    // Si le RFR avait été pris après abattement (1 400 000), la contribution
    // aurait valu 43 500 € au lieu de 63 500 € — 20 000 € d'écart.
    const diag = r.diagnostics!.find((d) => d.label.includes("hauts revenus"))!;
    expect(diag.detail).toContain("réintégré");
    const impot = Number(r.kpis.find((k) => k.label === "Impôt total")!.value.replace(/[^\d]/g, ""));
    expect(impot).toBeGreaterThan(532_600 + 43_500);
  });

  it("dit que l'abattement fait gagner l'impôt épargné, pas 500 000 €", () => {
    // Dossier volontairement SOUS les seuils des deux contributions (revenu de
    // référence de 240 000 €, contre 250 000 € d'entrée) : au-dessus, la
    // contribution différentielle reprend l'économie et le message devient
    // celui de la neutralisation, testé plus haut. C'est ici qu'on vérifie le
    // message nominal — l'abattement vaut l'impôt qu'il épargne, pas sa valeur.
    const petit = def.compute(withDefaults(def, { ...valeurs, prix_cession: 340_000 }));
    const diag = petit.diagnostics!.find((d) => d.label.includes("500 000"))!;
    // PV 240 000, entièrement abattue : 240 000 × 12,8 % = 30 720 € gagnés. Les
    // séparateurs de milliers sont des espaces INSÉCABLES (cf. `eur`) : on
    // compare sur les chiffres seuls, pas sur une chaîne à l'espace ASCII.
    expect(diag.label.replace(/\s/g, "")).toContain("30720€");
    expect(diag.label).toContain("pas 500");
  });

  it("sans départ à la retraite, aucun abattement n'est proposé", () => {
    const r = def.compute(withDefaults(def, { ...valeurs, dirigeant_retraite: false }));
    expect(r.tables![0].rows.every((ligne) => !ligne[0].includes("dirigeant"))).toBe(true);
    expect(r.diagnostics!.some((d) => d.label.includes("500 000"))).toBe(false);
  });

  it("met les deux abattements en concurrence sans trancher d'avance", () => {
    const r = def.compute(withDefaults(def, { ...valeurs, titres_pre_2018: true, duree_detention: 10 }));
    const regimes = r.tables![0].rows.map((l) => l[0]);
    expect(regimes.some((n) => n.includes("dirigeant"))).toBe(true);
    expect(regimes.some((n) => n.includes("durée"))).toBe(true);
    expect(r.diagnostics!.some((d) => d.label.includes("ne se cumulent pas"))).toBe(true);
  });

  it("un couple entre plus tard dans la contribution hauts revenus", () => {
    const seul = def.compute(valeurs);
    const couple = def.compute(withDefaults(def, { ...valeurs, situation: "couple" }));
    const impot = (r: ReturnType<typeof def.compute>) =>
      Number(r.kpis.find((k) => k.label === "Impôt total")!.value.replace(/[^\d]/g, ""));
    expect(impot(couple)).toBeLessThan(impot(seul));
  });

  it("prix de cession inférieur au prix d'acquisition : pas de plus-value", () => {
    const r = def.compute(withDefaults(def, { ...valeurs, prix_cession: 50_000 }));
    expect(r.kpis.find((k) => k.label === "Plus-value brute")!.value).toMatch(/^0/);
    expect(r.diagnostics!.some((d) => d.label.includes("Aucune plus-value"))).toBe(true);
  });

  it("la cascade part de la plus-value et arrive au net", () => {
    const r = def.compute(valeurs);
    const cascade = r.charts!.find((c) => c.type === "waterfall")!;
    expect(cascade.start!.value).toBe(1_900_000);
    // Les ponctions sont négatives, la CSG déductible (barème) positive.
    expect(cascade.items!.every((i) => i.value !== 0)).toBe(true);
    const solde = cascade.start!.value + cascade.items!.reduce((s, i) => s + i.value, 0);
    const net = Number(r.kpis.find((k) => k.label === "Net encaissé")!.value.replace(/[^\d]/g, ""));
    expect(Math.round(solde)).toBe(net);
  });
});
