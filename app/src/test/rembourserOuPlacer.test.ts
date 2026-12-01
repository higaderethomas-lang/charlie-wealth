// Rembourser ou placer — l'arbitrage doit être HONNÊTE : les deux branches se
// comparent à flux de trésorerie identiques, sans quoi l'une gagne par
// construction. Ces tests vérifient d'abord cette symétrie, puis les montants.

import { describe, it, expect } from "vitest";
import {
  arbitrer,
  indemniteRemboursement,
  tauxSortie,
} from "@/lib/simulateurs/defs/rembourser-ou-placer";
import { SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";
import { withDefaults } from "@/lib/simulateurs/types";

const def = SIMULATEUR_BY_ID["rembourser-ou-placer"];

const BASE = {
  capitalRestant: 180_000,
  tauxCredit: 0.035,
  moisRestants: 180,
  somme: 50_000,
  rendementBrut: 0.05,
  enveloppe: "net" as const,
  indemniteDue: false,
};

describe("indemnité de remboursement anticipé", () => {
  it("plafonnée au plus PETIT de six mois d'intérêts et de 3 % du capital", () => {
    // À 3,5 %, six mois d'intérêts valent 1,75 % : c'est ce plafond qui mord.
    expect(indemniteRemboursement(50_000, 0.035)).toBeCloseTo(875, 6);
    // À 8 %, six mois valent 4 % : le plafond de 3 % reprend la main.
    expect(indemniteRemboursement(50_000, 0.08)).toBeCloseTo(1_500, 6);
  });
  it("ne retient jamais 3 % en forfait", () => {
    expect(indemniteRemboursement(100_000, 0.02)).toBeLessThan(100_000 * 0.03);
  });
});

describe("taux de sortie par enveloppe — le régime dual de 2026", () => {
  it("l'assurance-vie reste à 17,2 % de PS, le PEA passe à 18,6 %", () => {
    expect(tauxSortie("av")).toBeCloseTo(0.075 + 0.172, 9);
    expect(tauxSortie("pea")).toBeCloseTo(0.186, 9);
    expect(tauxSortie("cto")).toBeCloseTo(0.314, 9);
    expect(tauxSortie("net")).toBe(0);
  });
});

describe("arbitrer — symétrie des deux branches", () => {
  it("🛑 rendement ÉGAL au taux du crédit : les deux branches se valent", () => {
    // C'est le test qui prouve que la comparaison est honnête. Si l'une des
    // deux gagnait à rendement égal, c'est que les flux ne seraient pas
    // symétriques et que tout le simulateur mentirait.
    const r = arbitrer({ ...BASE, rendementBrut: 0.035, enveloppe: "net", indemniteDue: false });
    const ecartRelatif = r.ecart / Math.max(r.patrimoinePlacer, r.patrimoineRembourser);
    expect(ecartRelatif).toBeLessThan(0.01);
  });

  it("rendement net SUPÉRIEUR au crédit : placer l'emporte", () => {
    const r = arbitrer({ ...BASE, rendementBrut: 0.07 });
    expect(r.meilleur).toBe("placer");
  });

  it("rendement net INFÉRIEUR au crédit : rembourser l'emporte", () => {
    const r = arbitrer({ ...BASE, rendementBrut: 0.015 });
    expect(r.meilleur).toBe("rembourser");
  });

  it("la fiscalité de sortie rapproche les branches sans les renverser à 5 %", () => {
    // 🛑 L'impôt de sortie ne frappe qu'UNE FOIS, au terme : il ne se traduit
    // pas par `brut × (1 − impôt)` chaque année. À 5 % brut sur quinze ans, le
    // PFU laisse encore 3,76 % annualisés, au-dessus d'un crédit à 3,5 % :
    // placer reste gagnant, mais l'écart fond.
    const netDejaNet = arbitrer({ ...BASE, rendementBrut: 0.05, enveloppe: "net" });
    const auPfu = arbitrer({ ...BASE, rendementBrut: 0.05, enveloppe: "cto" });
    expect(netDejaNet.meilleur).toBe("placer");
    expect(auPfu.meilleur).toBe("placer");
    expect(auPfu.ecart).toBeLessThan(netDejaNet.ecart);
  });

  it("la fiscalité renverse bien l'arbitrage quand le rendement est plus serré", () => {
    // À 4,2 % brut, le PFU ramène l'équivalent annualisé sous le taux du crédit.
    const netDejaNet = arbitrer({ ...BASE, rendementBrut: 0.042, enveloppe: "net" });
    const auPfu = arbitrer({ ...BASE, rendementBrut: 0.042, enveloppe: "cto" });
    expect(netDejaNet.meilleur).toBe("placer");
    expect(auPfu.meilleur).toBe("rembourser");
  });
});

describe("arbitrer — mécanique du prêt", () => {
  it("le remboursement raccourcit le prêt sans toucher à la mensualité", () => {
    const r = arbitrer(BASE);
    expect(r.moisApres).toBeGreaterThan(0);
    expect(r.moisApres).toBeLessThan(BASE.moisRestants);
  });

  it("rembourser la totalité éteint le prêt", () => {
    const r = arbitrer({ ...BASE, somme: 500_000 });
    expect(r.rembourse).toBe(180_000); // plafonné au capital dû
    expect(r.moisApres).toBe(0);
  });

  it("les intérêts évités sont positifs et amputés de l'indemnité", () => {
    const sans = arbitrer({ ...BASE, indemniteDue: false });
    const avec = arbitrer({ ...BASE, indemniteDue: true });
    expect(sans.economieInterets).toBeGreaterThan(0);
    expect(avec.economieInterets).toBeLessThan(sans.economieInterets);
    expect(sans.economieInterets - avec.economieInterets).toBeCloseTo(avec.indemnite, 6);
  });

  it("l'indemnité pèse sur la branche « rembourser », jamais sur l'autre", () => {
    const sans = arbitrer({ ...BASE, indemniteDue: false });
    const avec = arbitrer({ ...BASE, indemniteDue: true });
    expect(avec.patrimoinePlacer).toBeCloseTo(sans.patrimoinePlacer, 6);
    expect(avec.patrimoineRembourser).toBeLessThan(sans.patrimoineRembourser);
  });

  it("un taux de crédit nul : le prêt s'amortit en parts égales", () => {
    const r = arbitrer({ ...BASE, tauxCredit: 0, indemniteDue: false });
    expect(r.economieInterets).toBeCloseTo(0, 6);
    expect(r.meilleur).toBe("placer"); // tout rendement positif bat 0 %
  });

  it("somme nulle : rien ne bouge, aucune exception", () => {
    const r = arbitrer({ ...BASE, somme: 0 });
    expect(r.rembourse).toBe(0);
    expect(r.patrimoinePlacer).toBe(0);
    expect(r.moisApres).toBe(BASE.moisRestants);
  });
});

describe("rembourser-ou-placer — restitution", () => {
  it("annonce le seuil de bascule en rendement brut", () => {
    const r = def.compute(withDefaults(def, {
      capital_restant: 180_000, taux_credit: 3.5, annees_restantes: 15,
      somme: 50_000, rendement: 8, enveloppe: "cto", indemnite: "oui",
    }));
    expect(r.diagnostics!.some((d) => d.label.includes("risque"))).toBe(true);
    // Le seuil se calcule par dichotomie sur le rendement ÉQUIVALENT annualisé,
    // pas par la formule naïve `taux / (1 − impôt)` qui donnerait 5,10 %.
    const diag = r.diagnostics!.find((d) => d.detail.includes("bascule"))!;
    const seuil = parseFloat(diag.detail.match(/bascule[^0-9]*([\d,]+)/)![1].replace(",", "."));
    expect(seuil).toBeGreaterThan(3.5); // au-dessus du taux du crédit
    expect(seuil).toBeLessThan(5.1); // mais sous la formule naïve
  });

  it("le rendement net affiché est l'ÉQUIVALENT ANNUALISÉ, pas brut × (1 − impôt)", () => {
    const r = def.compute(withDefaults(def, {
      capital_restant: 180_000, taux_credit: 3.5, annees_restantes: 15,
      somme: 50_000, rendement: 5, enveloppe: "cto", indemnite: "oui",
    }));
    const kpi = r.kpis.find((k) => k.label === "Rendement net d'impôt")!;
    const valeur = parseFloat(kpi.value.replace(",", ".").replace(/[^\d.]/g, ""));
    // 50 000 → 103 946 brut, 87 007 net, soit 3,76 % annualisés.
    expect(valeur).toBeCloseTo(3.76, 1);
    // La formule naïve aurait donné 3,43 % et fait basculer l'arbitrage à tort.
    expect(valeur).toBeGreaterThan(3.5);
  });

  it("met en garde contre le vidage de l'épargne de précaution quand on rembourse", () => {
    const r = def.compute(withDefaults(def, {
      capital_restant: 180_000, taux_credit: 5, annees_restantes: 15,
      somme: 50_000, rendement: 2, enveloppe: "cto", indemnite: "oui",
    }));
    expect(r.kpis[0].value).toBe("Rembourser");
    expect(r.diagnostics!.some((d) => d.label.includes("précaution"))).toBe(true);
  });

  it("la jauge oppose les deux taux qui décident", () => {
    const r = def.compute(withDefaults(def, {
      capital_restant: 180_000, taux_credit: 3.5, annees_restantes: 15,
      somme: 50_000, rendement: 5, enveloppe: "av", indemnite: "oui",
    }));
    const jauge = r.charts!.find((c) => c.type === "progress")!;
    expect(jauge.items).toHaveLength(2);
    expect(jauge.maxLabel).toBe("Seuil de bascule");
  });
});
