import { describe, it, expect } from "vitest";
import {
  fiscaliteRachatAv,
  pfuVsBareme,
  abattementDureeMobiliere,
  impotPlusValueImmo,
  abattementPvImmoIr,
  abattementPvImmoPs,
  surtaxePvImmo,
} from "../lib/simulateurs/fiscal";
import { mensualite, capitalEmpruntable, capitalEmpruntableAvecAssurance } from "../lib/simulateurs/defs/credit-immobilier";
import { comparerEnveloppes } from "../lib/simulateurs/defs/comparateur-enveloppes";
import { SIMULATEUR_BY_ID } from "../lib/simulateurs/registry";
import { eur } from "../lib/simulateurs/types";

describe("AV — fiscaliteRachatAv", () => {
  it("rachat 20 k€, contrat > 8 ans : gain sous abattement → PS seuls", () => {
    const r = fiscaliteRachatAv({ valeurContrat: 100_000, primesVersees: 80_000, montantRachat: 20_000, plus8ans: true, couple: false });
    expect(Math.round(r.gainRachat)).toBe(4_000); // 20 000 × 20 % de PV
    expect(r.ir).toBe(0); // 4 000 < abattement 4 600
    expect(Math.round(r.ps)).toBe(688); // 4 000 × 17,2 %
    expect(Math.round(r.impot)).toBe(688);
  });
  it("contrat < 8 ans : PFU 12,8 % + PS, sans abattement", () => {
    const r = fiscaliteRachatAv({ valeurContrat: 100_000, primesVersees: 80_000, montantRachat: 20_000, plus8ans: false, couple: false });
    expect(Math.round(r.impot)).toBe(Math.round(4_000 * 0.128 + 4_000 * 0.172)); // 1 200
  });
  it("gain nul si le contrat n'a pas de plus-value", () => {
    const r = fiscaliteRachatAv({ valeurContrat: 80_000, primesVersees: 80_000, montantRachat: 20_000, plus8ans: true, couple: false });
    expect(r.impot).toBe(0);
  });
});

describe("PV mobilière — pfuVsBareme", () => {
  it("PV à TMI 30 % : le PFU l'emporte, à 31,4 % depuis 2026", () => {
    const r = pfuVsBareme({ montant: 20_000, type: "pv", tmi: 0.3 });
    // 20 000 × 31,4 % — la plus-value mobilière relève du taux MOBILIER.
    expect(r.pfu).toBeCloseTo(6_280, 6);
    expect(r.meilleur).toBe("pfu");
  });
  it("PV à TMI 11 % : le barème l'emporte", () => {
    const r = pfuVsBareme({ montant: 20_000, type: "pv", tmi: 0.11 });
    expect(r.meilleur).toBe("bareme");
    expect(r.bareme).toBeLessThan(r.pfu);
  });
  it("abattement pour durée : 50 % (2-8 ans), 65 % (> 8 ans)", () => {
    expect(abattementDureeMobiliere(5)).toBe(0.5);
    expect(abattementDureeMobiliere(9)).toBe(0.65);
    expect(abattementDureeMobiliere(1)).toBe(0);
  });
  it("dividende : abattement de 40 % appliqué au barème", () => {
    const r = pfuVsBareme({ montant: 20_000, type: "dividende", tmi: 0.3 });
    // base IR = 12 000 ; barème = 3 600 + 3 440 − 408 = 6 632
    expect(Math.round(r.detailBareme.ir)).toBe(3_600);
  });
});

describe("crédit immobilier — math financière", () => {
  it("mensualité d'un prêt 250 k€ à 3,5 % sur 20 ans ≈ 1 450 €", () => {
    const m = mensualite(250_000, 0.035, 240);
    expect(m).toBeGreaterThan(1_445);
    expect(m).toBeLessThan(1_455);
  });
  it("taux nul : mensualité = capital / durée", () => {
    expect(mensualite(120_000, 0, 240)).toBeCloseTo(500, 6);
  });
  it("capacité d'emprunt est l'inverse de la mensualité", () => {
    const m = mensualite(200_000, 0.035, 240);
    expect(capitalEmpruntable(m, 0.035, 240)).toBeCloseTo(200_000, 2);
  });
  // Régression : la capacité d'emprunt en mode HCSF ignorait
  // l'assurance emprunteur, alors que le plafond de 35 % porte sur la
  // mensualité ASSURANCE COMPRISE — la capacité était donc surestimée.
  it("l'assurance emprunteur réduit la capacité d'emprunt à mensualité HCSF fixée", () => {
    const sansAssurance = capitalEmpruntableAvecAssurance(1_750, 0.035, 240, 0);
    const avecAssurance = capitalEmpruntableAvecAssurance(1_750, 0.035, 240, 0.003);
    expect(avecAssurance).toBeLessThan(sansAssurance);
    // Cohérence : mensualité crédit + assurance sur le capital retenu ≈ le budget fixé.
    const mCredit = mensualite(avecAssurance, 0.035, 240);
    const mAssurance = (avecAssurance * 0.003) / 12;
    expect(mCredit + mAssurance).toBeCloseTo(1_750, 0);
  });
});

describe("plus-value immobilière", () => {
  it("abattements : exonération IR à 22 ans, PS à 30 ans", () => {
    expect(abattementPvImmoIr(22)).toBe(1);
    expect(abattementPvImmoIr(10)).toBeCloseTo(0.3, 9); // (10-5)×6 %
    expect(abattementPvImmoPs(30)).toBe(1);
    expect(abattementPvImmoPs(10)).toBeCloseTo(0.0825, 9); // 5×1,65 %
  });
  it("surtaxe déclenchée au-delà de 50 000 € de PV imposable", () => {
    expect(surtaxePvImmo(40_000)).toBe(0);
    expect(surtaxePvImmo(70_000)).toBeCloseTo(1_400, 6); // 2 % × 70 000
  });
  it("PV 100 k€ détenue 10 ans → 30 481 € d'impôt", () => {
    const r = impotPlusValueImmo({ pvBrute: 100_000, dureeDetention: 10, residencePrincipale: false });
    expect(Math.round(r.impot)).toBe(30_481);
  });
  it("détention 30 ans → exonération totale", () => {
    const r = impotPlusValueImmo({ pvBrute: 100_000, dureeDetention: 30, residencePrincipale: false });
    expect(r.impot).toBe(0);
  });
  it("résidence principale → exonérée", () => {
    const r = impotPlusValueImmo({ pvBrute: 100_000, dureeDetention: 3, residencePrincipale: true });
    expect(r.impot).toBe(0);
  });
});

describe("comparateur d'enveloppes", () => {
  const rows = comparerEnveloppes({ capitalInitial: 50_000, versementMensuel: 0, horizon: 15, rendement: 0.04, tauxLivret: 0.024, couple: false });
  it("quatre enveloppes, capital brut identique pour les enveloppes de risque", () => {
    expect(rows).toHaveLength(4);
    const risque = rows.filter((r) => r.enveloppe !== "Livret A");
    expect(new Set(risque.map((r) => Math.round(r.brut))).size).toBe(1);
  });
  it("à performance égale, le PEA sort net devant le compte-titres", () => {
    const pea = rows.find((r) => r.enveloppe.startsWith("PEA"))!;
    const cto = rows.find((r) => r.enveloppe === "Compte-titres")!;
    expect(pea.net).toBeGreaterThan(cto.net);
  });

  // Régression : 4 défauts cumulés trouvés en QA.

  it("plafond PEA non respecté → l'enveloppe est marquée inéligible, pas silencieusement gagnante", () => {
    const r = comparerEnveloppes({ capitalInitial: 500_000, versementMensuel: 0, horizon: 15, rendement: 0.04, tauxLivret: 0.024, couple: false });
    const pea = r.find((x) => x.enveloppe.startsWith("PEA"))!;
    expect(pea.eligible).toBe(false);
    // Le compute() du def doit alors retenir une AUTRE enveloppe comme meilleure.
    const def = SIMULATEUR_BY_ID["comparateur-enveloppes"];
    const res = def.compute({ capital_initial: 500_000, versement_mensuel: 0, horizon: 15, rendement: 4, taux_livret: 2.4, couple: false });
    const meilleure = res.kpis.find((k) => k.label === "Meilleure enveloppe")!;
    expect(meilleure.value).not.toContain("PEA");
  });

  it("régime préférentiel AV/PEA conditionné à l'horizon réel : sous 8/5 ans, PFU plein", () => {
    const court = comparerEnveloppes({ capitalInitial: 100_000, versementMensuel: 0, horizon: 3, rendement: 0.04, tauxLivret: 0.024, couple: false });
    const av = court.find((r) => r.enveloppe.startsWith("Assurance-vie"))!;
    const pea = court.find((r) => r.enveloppe.startsWith("PEA"))!;
    expect(av.enveloppe).toContain("< 8 ans");
    expect(pea.enveloppe).toContain("< 5 ans");
    // Sous les deux seuils, AV et PEA doivent supporter le même impôt (PFU
    // plein) que le compte-titres, à gains égaux.
    const cto = court.find((r) => r.enveloppe === "Compte-titres")!;
    // Le PEA clôturé avant 5 ans retombe exactement sur le régime du
    // compte-titres. L'assurance-vie, elle, garde son taux de prélèvements
    // sociaux propre (17,2 %, exclue de la hausse de 2026) même sous 8 ans :
    // seule la part d'IR bascule au PFU. Elle reste donc moins taxée.
    expect(pea.impot).toBeCloseTo(cto.impot, 6);
    expect(av.impot).toBeLessThan(cto.impot);
    expect(cto.impot - av.impot).toBeCloseTo((cto.brut - 100_000) * (0.186 - 0.172), 6);
  });

  it("seuil des 150 000 € de primes AV : IR à 12,8 % au lieu de 7,5 % au-delà", () => {
    const gros = comparerEnveloppes({ capitalInitial: 300_000, versementMensuel: 0, horizon: 10, rendement: 0.04, tauxLivret: 0.024, couple: false });
    const petit = comparerEnveloppes({ capitalInitial: 100_000, versementMensuel: 0, horizon: 10, rendement: 0.04, tauxLivret: 0.024, couple: false });
    const avGros = gros.find((r) => r.enveloppe.startsWith("Assurance-vie"))!;
    const avPetit = petit.find((r) => r.enveloppe.startsWith("Assurance-vie"))!;
    // Taux d'imposition effectif du gain AV plus élevé au-delà de 150 000 €
    // de primes versées (12,8 % d'IR au lieu de 7,5 %, à PS constants).
    const tauxGros = (avGros.impot) / (avGros.brut - 300_000);
    const tauxPetit = (avPetit.impot) / (avPetit.brut - 100_000);
    expect(tauxGros).toBeGreaterThan(tauxPetit);
  });

  it("rendement négatif : le net ne dépasse jamais le brut (pas d'impôt négatif)", () => {
    const r = comparerEnveloppes({ capitalInitial: 100_000, versementMensuel: 0, horizon: 5, rendement: -0.1, tauxLivret: 0.024, couple: false });
    for (const row of r) {
      expect(row.impot).toBeGreaterThanOrEqual(0);
      expect(row.net).toBeLessThanOrEqual(row.brut);
    }
  });
});

describe("defs vague 2 — restitution", () => {
  it("av-rachat produit impôt et net", () => {
    const r = SIMULATEUR_BY_ID["av-rachat"].compute({ valeur_contrat: 100_000, primes_versees: 80_000, montant_rachat: 20_000, plus_8_ans: true, couple: false, primes_sup_150k: false });
    expect(r.kpis[0].value).toBe(eur(688));
  });
  // Régression : un rachat demandé supérieur à la valeur du
  // contrat faisait apparaître un donut « Composition du rachat » dont le
  // total dépassait la valeur réelle du contrat (capital non taxable calculé
  // sur le montant demandé plutôt que sur le rachat réellement plafonné).
  it("rachat demandé > valeur du contrat : le capital affiché reste plafonné au contrat, jamais au montant demandé", () => {
    const r = SIMULATEUR_BY_ID["av-rachat"].compute({ valeur_contrat: 150_000, primes_versees: 100_000, montant_rachat: 500_000, plus_8_ans: true, couple: false, primes_sup_150k: false });
    const donut = r.charts!.find((c) => c.title === "Composition du rachat")!;
    const total = donut.items!.reduce((s, i) => s + i.value, 0);
    expect(total).toBeLessThanOrEqual(150_000 + 0.01);
    expect((r.diagnostics ?? []).some((d) => d.label.includes("supérieur à la valeur du contrat"))).toBe(true);
  });
  it("plus-value-immobiliere restitue l'impôt total", () => {
    const r = SIMULATEUR_BY_ID["plus-value-immobiliere"].compute({ prix_vente: 350_000, prix_achat: 250_000, frais_achat: 0, travaux: 0, duree_detention: 10, residence_principale: false });
    // PV brute = 100 000 → 30 481 €
    expect(r.kpis[0].value).toBe(eur(30_481));
  });
  it("credit-immobilier bascule mensualité / capacité selon le mode", () => {
    const emprunt = SIMULATEUR_BY_ID["credit-immobilier"].compute({ mode: "emprunt", capital: 250_000, taux: 3.5, duree: 20, taux_assurance: 0 });
    expect(emprunt.kpis[0].label).toContain("Mensualité");
    const capacite = SIMULATEUR_BY_ID["credit-immobilier"].compute({ mode: "capacite", revenus_mensuels: 5_000, charges_credits: 0, taux: 3.5, duree: 20, apport: 30_000 });
    expect(capacite.kpis[0].label).toContain("Capacité");
  });
  // Régression : le mode « capacité d'emprunt » ignorait
  // taux_assurance dans son calcul HCSF (le champ était même masqué en mode
  // capacité), surestimant la capacité réelle.
  it("mode capacité : l'assurance emprunteur réduit la capacité d'emprunt affichée", () => {
    const sansAssurance = SIMULATEUR_BY_ID["credit-immobilier"].compute({ mode: "capacite", revenus_mensuels: 5_000, charges_credits: 0, taux: 3.5, duree: 20, apport: 30_000, taux_assurance: 0 });
    const avecAssurance = SIMULATEUR_BY_ID["credit-immobilier"].compute({ mode: "capacite", revenus_mensuels: 5_000, charges_credits: 0, taux: 3.5, duree: 20, apport: 30_000, taux_assurance: 0.3 });
    const capaciteKpi = (r: { kpis: { label: string; value: string }[] }) => r.kpis.find((k) => k.label === "Capacité d'emprunt")!.value;
    expect(parseFloat(capaciteKpi(avecAssurance).replace(/[^\d,-]/g, "").replace(",", "."))).toBeLessThan(
      parseFloat(capaciteKpi(sansAssurance).replace(/[^\d,-]/g, "").replace(",", "."))
    );
  });
});
