import { describe, it, expect } from "vitest";
import { lmnpImpots } from "../lib/simulateurs/defs/lmnp";
import { deficitFoncier } from "../lib/simulateurs/defs/deficit-foncier";
import { tauxParDispositif } from "../lib/simulateurs/defs/defisc-fcpi-fip";
import { SIMULATEUR_BY_ID } from "../lib/simulateurs/registry";
import { eur, pct, withDefaults, coerceValues } from "../lib/simulateurs/types";

describe("LMNP — micro-BIC vs réel", () => {
  it("réel avec amortissement bat le micro-BIC", () => {
    const r = lmnpImpots({ loyers: 12_000, charges: 3_000, valeurBien: 200_000, mobilier: 10_000, dureeAmortissement: 30, tmi: 0.3 });
    // La location meublée relève des bénéfices NON PROFESSIONNELS, passés à
    // 18,6 % de prélèvements sociaux en 2026 : 6 000 × (30 % + 18,6 %).
    expect(Math.round(r.impotMicro)).toBe(2_916);
    expect(Math.round(r.impotReel)).toBe(926);
    expect(r.meilleur).toBe("reel");
  });
  it("amortissement plafonné au résultat, excédent reporté", () => {
    const r = lmnpImpots({ loyers: 12_000, charges: 10_000, valeurBien: 200_000, mobilier: 10_000, dureeAmortissement: 30, tmi: 0.3 });
    expect(r.resultatReel).toBe(0);
    expect(r.impotReel).toBe(0);
    expect(r.amortissementReporte).toBeGreaterThan(0);
  });
});

describe("déficit foncier", () => {
  it("déficit hors intérêts plafonné à 10 700 €, excédent reporté", () => {
    const r = deficitFoncier({ revenus: 12_000, charges: 3_000, interets: 0, travaux: 20_000, tmi: 0.3, renoEnergetique: false });
    expect(r.imputableGlobal).toBe(10_700);
    expect(r.reportableFoncier).toBe(300);
    expect(Math.round(r.economieImpot)).toBe(3_210); // 10 700 × 30 %
  });
  it("rénovation énergétique : plafond porté à 21 400 €", () => {
    const r = deficitFoncier({ revenus: 12_000, charges: 3_000, interets: 0, travaux: 20_000, tmi: 0.3, renoEnergetique: true });
    expect(r.imputableGlobal).toBe(11_000); // déficit total < 21 400 → tout imputable
    expect(r.reportableFoncier).toBe(0);
  });
  it("les intérêts ne s'imputent que sur les revenus fonciers", () => {
    const r = deficitFoncier({ revenus: 5_000, charges: 2_000, interets: 8_000, travaux: 0, tmi: 0.3, renoEnergetique: false });
    expect(r.deficitInterets).toBe(3_000); // 8 000 − 5 000
    expect(r.imputableGlobal).toBe(2_000);
  });
  it("résultat bénéficiaire : imposé TMI + PS, pas de déficit", () => {
    const r = deficitFoncier({ revenus: 12_000, charges: 2_000, interets: 0, travaux: 0, tmi: 0.3, renoEnergetique: false });
    expect(r.imputableGlobal).toBe(0);
    expect(Math.round(r.impotSiBenefice)).toBe(Math.round(10_000 * 0.472));
  });
});

describe("SCPI", () => {
  it("revenu net et rendement net après fiscalité foncière", () => {
    const r = SIMULATEUR_BY_ID["scpi"].compute({ montant: 100_000, taux_distribution: 4.5, tmi: 30, mode: "comptant" });
    // brut 4 500 × (1 − 47,2 %) = 2 376
    expect(r.kpis[0].value).toBe(eur(2_376));
  });
  it("à crédit : ajoute l'effort d'épargne mensuel", () => {
    const r = SIMULATEUR_BY_ID["scpi"].compute({ montant: 100_000, taux_distribution: 4.5, tmi: 30, mode: "credit", taux_credit: 3.5, duree_credit: 15 });
    expect(r.kpis.some((k) => k.label.includes("Effort"))).toBe(true);
  });
  // Régression : `duree_credit` n'avait pas de `default` (à la
  // différence de `taux_credit`, qui en a un) — laissé vide en mode crédit,
  // `num()` renvoyait 0, la mensualité tombait à 0, et le résultat affichait
  // simultanément « Revenus couvrant la mensualité : 0 % » (warn) ET
  // « L'opération s'autofinance. » (ok) — deux affirmations contraires sur le
  // même écran.
  it("duree_credit a un défaut : passer en mode crédit ne produit plus de mensualité à 0 (via withDefaults, comme le formulaire réel)", () => {
    const def = SIMULATEUR_BY_ID["scpi"];
    const values = withDefaults(def, { montant: 100_000, taux_distribution: 4.5, tmi: 30, mode: "credit" });
    expect(values.duree_credit).toBeGreaterThan(0);
    const r = def.compute(values);
    const couverture = r.kpis.find((k) => k.label === "Revenus couvrant la mensualité")!;
    const effort = r.diagnostics!.find((d) => d.label.includes("autofinance") || d.label.includes("par mois"))!;
    // Les deux affirmations ne doivent plus se contredire : soit la
    // couverture est de 100 % ET l'opération s'autofinance, soit elle est
    // inférieure à 100 % ET un effort mensuel est demandé — jamais les deux
    // à la fois côté "autofinance" avec une couverture nulle.
    if (couverture.value === "0 %") {
      expect(effort.label).not.toContain("autofinance");
    }
  });
});

describe("défiscalisation FCPI / FIP", () => {
  it("taux par défaut : 18 % droit commun, 30 % Corse/Outre-mer", () => {
    expect(tauxParDispositif("fcpi")).toBe(0.18);
    expect(tauxParDispositif("fip_corse_om")).toBe(0.3);
  });
  it("réduction = versement retenu × taux, plafonné", () => {
    const r = SIMULATEUR_BY_ID["defisc-fcpi-fip"].compute({ montant: 10_000, dispositif: "fcpi", couple: false, taux: 0 });
    expect(r.kpis[0].value).toBe(eur(1_800)); // 10 000 × 18 %
  });
  it("au-delà du plafond, pas de réduction sur l'excédent", () => {
    const r = SIMULATEUR_BY_ID["defisc-fcpi-fip"].compute({ montant: 20_000, dispositif: "fcpi", couple: false, taux: 0 });
    expect(r.kpis[0].value).toBe(eur(2_160)); // 12 000 × 18 %
  });
  // Régression : le champ `taux` n'avait pas de `max` — un taux
  // saisi à 200 % (repro QA) produisait une « réduction » supérieure au
  // versement, ticket net négatif. 30 % est le taux légal le plus élevé
  // connu (FIP Corse/Outre-mer) : coerceValues() rejette désormais toute
  // valeur au-delà, et le champ le documente.
  it("le champ taux est borné à 30 % (le taux légal le plus élevé connu)", () => {
    const field = SIMULATEUR_BY_ID["defisc-fcpi-fip"].fields.find((f) => f.key === "taux")!;
    expect(field.max).toBe(30);
    const coerced = coerceValues(SIMULATEUR_BY_ID["defisc-fcpi-fip"], { montant: 10_000, taux: 200 });
    expect(coerced.taux).toBeUndefined(); // valeur hors bornes rejetée, pas atteinte
  });
});

describe("bilan patrimonial 360°", () => {
  // Les chiffres se cherchent par LIBELLÉ, pas par position : indexer `kpis[3]`
  // faisait échouer ces tests au premier chiffre ajouté au bandeau, alors que
  // le calcul, lui, n'avait pas bougé d'un euro.
  const kpi = (r: { kpis: { label: string; value: string }[] }, label: string) =>
    r.kpis.find((k) => k.label === label)?.value;

  it("patrimoine net = actif brut − passif", () => {
    const r = SIMULATEUR_BY_ID["bilan-patrimonial"].compute({ residence_principale: 500_000, immobilier_locatif: 200_000, liquidites: 50_000, assurance_vie: 100_000, valeurs_mobilieres: 50_000, epargne_retraite: 20_000, passifs: 150_000 });
    expect(kpi(r, "Patrimoine net")).toBe(eur(770_000)); // 920 000 − 150 000
  });
  // IFI : hors périmètre, ne pas implémenter.
  it("🛑 aucune trace de l'IFI, même sur un gros patrimoine immobilier", () => {
    const r = SIMULATEUR_BY_ID["bilan-patrimonial"].compute({ residence_principale: 1_000_000, immobilier_locatif: 1_000_000 });
    expect(kpi(r, "IFI")).toBeUndefined();
    expect(JSON.stringify(r)).not.toMatch(/\bIFI\b|964|973|assiette|assujetti/i);
  });

  it("restitue chaque poste saisi, jamais seulement les grandes masses", () => {
    const r = SIMULATEUR_BY_ID["bilan-patrimonial"].compute({ residence_principale: 300_000, scpi: 50_000, liquidites: 30_000, assurance_vie: 100_000, epargne_retraite: 20_000 });
    const ventilation = r.charts?.find((c) => c.type === "progress" && c.max == null);
    expect(ventilation?.items?.map((i) => i.label)).toEqual([
      "Résidence principale", "SCPI / pierre papier", "Liquidités", "Assurance-vie", "Épargne retraite (PER)",
    ]);
  });

  it("porte une lecture du résultat, pas seulement des chiffres", () => {
    const r = SIMULATEUR_BY_ID["bilan-patrimonial"].compute({ residence_principale: 900_000, liquidites: 1_000 });
    // Épargne de précaution mince : le constat doit sortir, et être signalé.
    const precaution = r.diagnostics?.find((d) => d.label.includes("précaution"));
    expect(precaution?.tone).toBe("bad");
  });

  // Régression : avec des dettes mais aucun actif renseigné,
  // `endettement` retombait à 0 (division protégée par un actif brut nul), ce
  // qui déclenchait à tort le diagnostic « Capacité d'endettement disponible.
  // […] L'effet de levier reste mobilisable pour un projet locatif. » alors
  // que le patrimoine net est négatif.
  it("dettes sans aucun actif renseigné : pas de fausse « capacité disponible »", () => {
    const r = SIMULATEUR_BY_ID["bilan-patrimonial"].compute({
      residence_principale: 0, immobilier_locatif: 0, scpi: 0, liquidites: 0,
      assurance_vie: 0, valeurs_mobilieres: 0, epargne_retraite: 0, autres_actifs: 0,
      passifs: 50_000,
    });
    expect(kpi(r, "Patrimoine net")).toBe(eur(-50_000));
    expect(kpi(r, "Taux d'endettement")).not.toBe(pct(0));
    const dette = r.diagnostics?.find((d) => d.label.toLowerCase().includes("passif") || d.label.toLowerCase().includes("endettement"));
    expect(dette?.tone).toBe("bad");
    expect(dette?.detail).not.toContain("mobilisable");
  });

  // Régression : un actif non nul mais très inférieur au passif
  // affichait un taux d'endettement à six chiffres (ex. « 500 000 % »),
  // techniquement correct mais illisible et alarmant sous cette forme.
  it("actif très inférieur au passif : pas de pourcentage aberrant, patrimoine net négatif mis en avant", () => {
    const r = SIMULATEUR_BY_ID["bilan-patrimonial"].compute({
      residence_principale: 0, immobilier_locatif: 0, scpi: 0, liquidites: 100,
      assurance_vie: 0, valeurs_mobilieres: 0, epargne_retraite: 0, autres_actifs: 0,
      passifs: 500_000,
    });
    expect(kpi(r, "Taux d'endettement")).not.toMatch(/\d{3,}\s*%/); // pas de pourcentage à 3+ chiffres
    expect(kpi(r, "Patrimoine net")).toBe(eur(-499_900));
  });

  it("endettement élevé mais actif positif : le diagnostic habituel reste inchangé", () => {
    const r = SIMULATEUR_BY_ID["bilan-patrimonial"].compute({
      residence_principale: 1_500_000, immobilier_locatif: 0, scpi: 0, liquidites: 5_000,
      assurance_vie: 0, valeurs_mobilieres: 0, epargne_retraite: 0, autres_actifs: 0,
      passifs: 1_400_000,
    });
    expect(kpi(r, "Taux d'endettement")).toBe(pct(93.02));
    expect(r.diagnostics?.find((d) => d.label === "Endettement élevé.")).toBeDefined();
  });
});

describe("registre vague 3", () => {
  it("les 5 simulateurs sont enregistrés avec leur catégorie", () => {
    for (const id of ["lmnp", "deficit-foncier", "scpi", "defisc-fcpi-fip", "bilan-patrimonial"]) {
      expect(SIMULATEUR_BY_ID[id]).toBeDefined();
    }
    expect(SIMULATEUR_BY_ID["bilan-patrimonial"].category).toBe("patrimoine");
  });
});
