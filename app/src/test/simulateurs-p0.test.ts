import { describe, it, expect } from "vitest";
import {
  computeIR,
  nombreParts,
  plafondPerSalarie,
  PFU_TOTAL,
  PFU_IR,
  PS_TAUX_MOBILIER,
  PS_TAUX_MAINTENU,
  CSG_DEDUCTIBLE,
} from "../lib/simulateurs/fiscal";
import { projeter } from "../lib/simulateurs/defs/epargne-capitalisation";
import { calculPer } from "../lib/simulateurs/defs/per-economie-impot";
import {
  capitalNecessaire,
  effortMensuelRequis,
  renteMensuelle,
} from "../lib/simulateurs/defs/retraite-deficit";
import { SIMULATEUR_BY_ID } from "../lib/simulateurs/registry";
import { eur, defaultValues } from "../lib/simulateurs/types";

describe("fiscal — quotient familial", () => {
  it("couple + 2 enfants = 3 parts (base 2)", () => {
    expect(nombreParts("couple", 2)).toEqual({ parts: 3, partsBase: 2 });
  });
  it("3e enfant vaut une part entière", () => {
    expect(nombreParts("seul", 3).parts).toBe(3); // 0,5 + 0,5 + 1
  });
  it("parent isolé avec enfant : demi-part supplémentaire", () => {
    expect(nombreParts("seul", 1, true)).toEqual({ parts: 2, partsBase: 1 });
  });
});

describe("fiscal — computeIR (barème 2025, revenus 2024)", () => {
  it("célibataire 30 000 € → ~2 165 €, TMI 30 %", () => {
    const r = computeIR(30_000, 1, 1, 2025);
    expect(Math.round(r.impot)).toBe(2_165);
    expect(r.tmi).toBe(0.3);
    expect(r.decote).toBe(0);
  });
  it("décote sur foyer faiblement imposé (célibataire 16 000 €) → impôt nul", () => {
    const r = computeIR(16_000, 1, 1, 2025);
    expect(r.decote).toBeGreaterThan(0);
    expect(r.impot).toBe(0);
  });
  it("plafonnement du quotient familial (couple + 2 enfants, 120 000 €)", () => {
    const r = computeIR(120_000, 3, 2, 2025);
    expect(r.plafonnementQf).toBeGreaterThan(0);
    expect(Math.round(r.impot)).toBe(18_749);
  });
  it("revenu nul → aucun impôt", () => {
    expect(computeIR(0, 1, 1, 2025).impot).toBe(0);
  });
});

describe("fiscal — PER & taux stables", () => {
  it("plafond PER salarié 2025 plafonné à 8 PASS (hauts revenus)", () => {
    expect(Math.round(plafondPerSalarie(2025, 400_000))).toBe(37_094);
  });
  it("plancher PER quand revenus faibles (10 % du PASS N-1)", () => {
    expect(Math.round(plafondPerSalarie(2025, 20_000))).toBe(4_637);
  });
  // Depuis la LFSS 2026, il n'y a plus UN taux de prélèvements sociaux : la CSG
  // du capital passe de 9,2 % à 10,6 %, portant le total à 18,6 %, mais une
  // liste limitative de revenus reste à 17,2 %. Ce test verrouille les DEUX.
  it("prélèvements sociaux : 18,6 % sur le mobilier, 17,2 % maintenus ailleurs", () => {
    expect(PS_TAUX_MOBILIER).toBe(0.186);
    expect(PS_TAUX_MAINTENU).toBe(0.172);
    // PFU porté à 31,4 % : c'est le taux mobilier qui le compose.
    expect(PFU_TOTAL).toBeCloseTo(0.314, 9);
    expect(PFU_IR).toBe(0.128);
    // La CSG déductible n'a PAS suivi la hausse : elle reste à 6,8 points.
    expect(CSG_DEDUCTIBLE).toBe(0.068);
  });
});

describe("épargne-capitalisation — projeter", () => {
  it("rendement nul : capital final = total versé, intérêts nuls", () => {
    const p = projeter(10_000, 200, 10, 0, 0, 0);
    expect(p.totalVerse).toBe(10_000 + 200 * 12 * 10);
    expect(p.capitalFinal).toBeCloseTo(p.totalVerse, 6);
    expect(p.interets).toBeCloseTo(0, 6);
  });
  it("avec rendement : le capital dépasse les versements", () => {
    const p = projeter(10_000, 200, 20, 0.04, 0, 0);
    expect(p.totalVerse).toBe(58_000);
    expect(p.capitalFinal).toBeGreaterThan(p.totalVerse);
    expect(p.capitalFinal).toBeGreaterThan(90_000); // ~94,7 k€
    expect(p.capitalFinal).toBeLessThan(100_000);
    expect(p.capitalParAn).toHaveLength(21); // année 0 → 20
  });
  it("les frais réduisent le capital, l'inflation réduit la valeur réelle", () => {
    const sansFrais = projeter(0, 100, 15, 0.05, 0, 0);
    const avecFrais = projeter(0, 100, 15, 0.05, 0.01, 0);
    expect(avecFrais.capitalFinal).toBeLessThan(sansFrais.capitalFinal);
    const p = projeter(0, 100, 15, 0.05, 0, 0.02);
    expect(p.capitalReel).toBeLessThan(p.capitalFinal);
  });
});

describe("PER — calculPer (économie par différence d'IR)", () => {
  it("versement sous le plafond, sans changement de tranche : économie = versement × TMI", () => {
    const r = calculPer(60_000, 1, 1, 5_000, 6_000, 2026);
    expect(r.versementDeductible).toBe(5_000);
    expect(r.partNonDeductible).toBe(0);
    expect(Math.round(r.economieImpot)).toBe(1_500); // 5 000 × 30 %
    expect(Math.round(r.effortNet)).toBe(3_500);
  });
  it("dépassement du plafond : part non déductible isolée", () => {
    const r = calculPer(32_000, 1, 1, 5_000, 4_710, 2026);
    expect(r.versementDeductible).toBe(4_710);
    expect(r.partNonDeductible).toBe(290);
    // Franchissement de tranche : économie entre 11 % et 30 % du déductible.
    expect(r.economieImpot).toBeGreaterThan(4_710 * 0.11);
    expect(r.economieImpot).toBeLessThan(4_710 * 0.3);
  });
});

describe("retraite — helpers de capital & rente", () => {
  it("capital nécessaire sans rendement = déficit annuel × durée", () => {
    expect(capitalNecessaire(12_000, 25, 0)).toBe(300_000);
  });
  it("capital nécessaire avec décumul 2 % sur 25 ans", () => {
    expect(capitalNecessaire(12_000, 25, 0.02)).toBeCloseTo(234_281, -1);
  });
  it("rente mensuelle est l'inverse du capital nécessaire", () => {
    const capital = capitalNecessaire(12_000, 25, 0.02);
    expect(renteMensuelle(capital, 25, 0.02)).toBeCloseTo(1_000, 3);
  });
  it("effort requis nul si le capital existant suffit déjà", () => {
    expect(effortMensuelRequis(100_000, 200_000, 10, 0.04)).toBe(0);
  });
  it("effort requis sans rendement = reste / nombre de mois", () => {
    expect(effortMensuelRequis(120_000, 0, 10, 0)).toBeCloseTo(1_000, 6);
  });
  it("effort requis avec rendement 4 % sur 20 ans (~550 €/mois)", () => {
    expect(effortMensuelRequis(200_000, 0, 20, 0.04)).toBeGreaterThan(545);
    expect(effortMensuelRequis(200_000, 0, 20, 0.04)).toBeLessThan(555);
  });
});

describe("defs — restitution CalcResult", () => {
  it("épargne-capitalisation produit KPI + aire empilée versements / intérêts", () => {
    const def = SIMULATEUR_BY_ID["epargne-capitalisation"];
    const r = def.compute({ capital_initial: 10_000, versement_mensuel: 200, duree: 20, rendement: 4, frais: 0, inflation: 2 });
    expect(r.kpis.length).toBeGreaterThanOrEqual(3);
    // Aire EMPILÉE : deux courbes obligeraient à mesurer à
    // l'œil l'écart qui fait tout le sujet du simulateur.
    expect(r.charts?.[0].type).toBe("area");
    expect(r.charts?.[0].xLabels).toHaveLength(21);
    const series = r.charts?.[0].series ?? [];
    // Deux bandes empilées, plus le repère en euros constants (inflation > 0).
    expect(series.filter((s) => !s.reference)).toHaveLength(2);
    expect(series.filter((s) => s.reference)).toHaveLength(1);
    // Les bandes portent leur CONTRIBUTION, pas un cumul : leur somme au dernier
    // point doit redonner le capital projeté, jamais le double.
    const dernier = (n: string) => series.find((s) => s.name === n)!.points.at(-1)!;
    expect(dernier("Versements cumulés") + dernier("Intérêts produits")).toBeCloseTo(
      Number(r.kpis[0].value.replace(/[^\d]/g, "")),
      -1,
    );
  });
  it("impot-revenu restitue impôt, TMI et taux moyen", () => {
    const def = SIMULATEUR_BY_ID["impot-revenu"];
    const r = def.compute({ revenu_net_imposable: 30_000, situation: "seul", enfants: 0, millesime: "2025" });
    expect(r.kpis[0].value).toBe(eur(2_165));
    expect(r.kpis[1].value).toBe("30\u202f%");   // fine insécable, cf. `pct`
  });
  it("per-economie-impot restitue l'économie d'impôt", () => {
    const def = SIMULATEUR_BY_ID["per-economie-impot"];
    const r = def.compute({ revenu_net_imposable: 60_000, versement: 5_000, situation: "seul", enfants: 0, revenus_pro: 60_000, plafond_reporte: 0, millesime: "2026" });
    expect(r.kpis[0].value).toBe(eur(1_500));
  });
  it("retraite-deficit chiffre le déficit mensuel et trace deux séries", () => {
    const def = SIMULATEUR_BY_ID["retraite-deficit"];
    const r = def.compute({ age_actuel: 45, age_depart: 64, revenu_actuel: 3_500, pension_estimee: 1_800, objectif_revenu: 0, epargne_actuelle: 0, effort_epargne: 200, rendement: 4, duree_retraite: 25, taux_decumul: 2 });
    expect(r.kpis[0].value).toBe(`${eur(1_700)}/mois`);
    expect(r.charts?.[0].series).toHaveLength(2);
    expect(r.charts?.[0].xLabels).toHaveLength(20); // âges 45 → 64
  });

  // Régression : `duree_retraite` n'avait pas de `default` (à la
  // différence de `taux_decumul`, juste après, qui en a un) — sur un écran
  // vierge (`defaultValues()`, cf. aucuneReponseParDefaut.test.ts), `num()`
  // renvoyait 0, et `capitalNecessaire` retombait à 0 € MALGRÉ un vrai
  // déficit mensuel positif (les défauts de age/revenu/pension le créent déjà).
  // Le CGP voyait « déficit grave » et « objectif déjà atteint » affichés
  // côte à côte pour le même dossier vierge.
  it("duree_retraite a un défaut : un écran vierge ne retombe jamais sur un capital nécessaire à 0 € malgré un déficit réel", () => {
    const def = SIMULATEUR_BY_ID["retraite-deficit"];
    const r = def.compute(defaultValues(def));
    const deficitMensuel = r.kpis.find((k) => k.label === "Déficit de revenus")!;
    const capitalNecessaire = r.kpis.find((k) => k.label === "Capital nécessaire")!;
    expect(deficitMensuel.value).not.toBe("0 €/mois");
    expect(capitalNecessaire.value).not.toBe(eur(0));
  });
});
