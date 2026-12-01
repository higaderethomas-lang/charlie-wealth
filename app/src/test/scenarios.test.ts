// Scénarios de marché déterministes.
//
// On teste les PROPRIÉTÉS de la méthode (encadrement, resserrement avec le
// temps, drain de volatilité, reproductibilité) plutôt que des valeurs
// recopiées de la sortie : c'est ce qui prouve que la fourchette veut dire
// quelque chose, pas seulement qu'elle ne bouge plus.

import { describe, it, expect } from "vitest";
import { scenarios } from "@/lib/simulateurs/scenarios";
import { SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";
import { withDefaults } from "@/lib/simulateurs/types";

const def = SIMULATEUR_BY_ID["epargne-capitalisation"];

describe("scenarios — propriétés", () => {
  it("rend toujours trois scénarios, dans l'ordre croissant", () => {
    const s = scenarios(0.05, 0.12, 10);
    expect(s.map((x) => x.nom)).toEqual(["Défavorable", "Central", "Favorable"]);
    expect(s[0].rendement).toBeLessThan(s[1].rendement);
    expect(s[1].rendement).toBeLessThan(s[2].rendement);
  });

  it("le scénario central est EXACTEMENT le rendement saisi", () => {
    // Le conseiller doit retrouver son hypothèse, non retouchée.
    expect(scenarios(0.05, 0.12, 10)[1].rendement).toBe(0.05);
    expect(scenarios(0.031, 0.2, 3)[1].rendement).toBe(0.031);
  });

  it("sans volatilité, les trois scénarios se confondent", () => {
    // Pas d'hypothèse de risque, pas de fourchette inventée.
    const s = scenarios(0.04, 0, 10);
    expect(s.map((x) => x.rendement)).toEqual([0.04, 0.04, 0.04]);
  });

  it("🛑 la fourchette se RESSERRE quand l'horizon s'allonge", () => {
    // C'est l'argument central du conseil en horizon long : il doit se voir
    // dans les chiffres, sans quoi le simulateur ne le prouve pas.
    const largeur = (n: number) => {
      const s = scenarios(0.05, 0.15, n);
      return s[2].rendement - s[0].rendement;
    };
    expect(largeur(20)).toBeLessThan(largeur(5));
    expect(largeur(5)).toBeLessThan(largeur(1));
  });

  it("la fourchette s'élargit avec la volatilité", () => {
    const largeur = (vol: number) => {
      const s = scenarios(0.05, vol, 10);
      return s[2].rendement - s[0].rendement;
    };
    expect(largeur(0.2)).toBeGreaterThan(largeur(0.08));
  });

  it("un scénario défavorable PEUT être négatif, et doit pouvoir l'être", () => {
    // Une projection actions à horizon court dont le bas resterait positif ne
    // dirait rien du risque réellement pris.
    expect(scenarios(0.06, 0.2, 3)[0].rendement).toBeLessThan(0);
  });

  it("le drain de volatilité tire la médiane sous le rendement espéré", () => {
    // ln(1+mu) − sigma²/2 : à volatilité élevée, la trajectoire médiane est
    // inférieure à la moyenne arithmétique. C'est une propriété de la
    // composition, pas un choix de prudence.
    const s = scenarios(0.08, 0.3, 1);
    const median = Math.exp(Math.log(1.08) - 0.045) - 1;
    expect(s[0].rendement).toBeLessThan(median);
    expect(s[2].rendement).toBeGreaterThan(median);
  });

  it("horizon nul ou négatif : aucune fourchette, aucune exception", () => {
    expect(scenarios(0.05, 0.12, 0).map((x) => x.rendement)).toEqual([0.05, 0.05, 0.05]);
  });

  it("🛑 strictement déterministe : deux appels identiques rendent le même résultat", () => {
    // Aucun tirage aléatoire, donc deux exports du même dossier se ressemblent.
    for (let i = 0; i < 5; i++) {
      expect(scenarios(0.05, 0.12, 10)).toEqual(scenarios(0.05, 0.12, 10));
    }
  });
});

describe("épargne-capitalisation — restitution des scénarios", () => {
  const base = {
    capital_initial: 100_000, versement_mensuel: 500, duree: 20,
    rendement: 5, frais: 0.8, inflation: 2,
  };

  it("sans volatilité, rien n'apparaît : ni courbe, ni tableau, ni KPI", () => {
    const r = def.compute(withDefaults(def, { ...base, volatilite: 0 }));
    expect(r.charts!.some((c) => c.title?.includes("Fourchette"))).toBe(false);
    expect(r.tables!.some((t) => t.title?.includes("scénarios"))).toBe(false);
    expect(r.kpis.some((k) => k.label.includes("Scénario"))).toBe(false);
  });

  it("avec volatilité, la courbe porte le central en trait plein et les bornes en repère", () => {
    const r = def.compute(withDefaults(def, { ...base, volatilite: 12 }));
    const courbe = r.charts!.find((c) => c.title?.includes("Fourchette"))!;
    const series = courbe.series!;
    expect(series.filter((s) => !s.reference)).toHaveLength(1);
    expect(series.filter((s) => s.reference)).toHaveLength(2);
    expect(series.find((s) => !s.reference)!.name).toBe("Scénario central");
  });

  it("les KPI encadrent le capital projeté", () => {
    const r = def.compute(withDefaults(def, { ...base, volatilite: 12 }));
    const lire = (label: string) =>
      Number(r.kpis.find((k) => k.label === label)!.value.replace(/[^\d]/g, ""));
    const central = Number(r.kpis[0].value.replace(/[^\d]/g, ""));
    expect(lire("Scénario défavorable")).toBeLessThan(central);
    expect(lire("Scénario favorable")).toBeGreaterThan(central);
  });

  it("alerte quand le scénario défavorable ne rend pas les versements", () => {
    // Horizon court et forte volatilité : la perte en capital est possible.
    const r = def.compute(withDefaults(def, {
      ...base, duree: 3, rendement: 5, volatilite: 25,
    }));
    const diag = r.diagnostics!.find((d) => d.label.includes("ne rend pas les versements"));
    expect(diag).toBeDefined();
    expect(diag!.tone).toBe("bad");
  });

  it("🛑 dit que ce ne sont PAS des quantiles de la valeur finale", () => {
    // L'honnêteté de méthode se lit dans le document, pas seulement dans le code.
    const r = def.compute(withDefaults(def, { ...base, volatilite: 12 }));
    const note = r.notes!.find((n) => n.includes("Scénarios de marché"))!;
    expect(note).toContain("pas les quantiles exacts");
    expect(r.notes!.some((n) => n.includes("Aucun tirage aléatoire"))).toBe(true);
  });

  it("le tableau chiffre l'amplitude de la fourchette", () => {
    const r = def.compute(withDefaults(def, { ...base, volatilite: 12 }));
    const table = r.tables!.find((t) => t.title?.includes("scénarios"))!;
    expect(table.rows).toHaveLength(3);
    expect(table.rows[1][3]).toBe("Référence"); // le central ne s'écarte de rien
    expect(table.total![0]).toContain("Amplitude");
  });

  it("aucun KPI illisible, sur toute la plage de volatilité", () => {
    for (const volatilite of [0, 1, 30, 60]) {
      const r = def.compute(withDefaults(def, { ...base, volatilite }));
      for (const k of r.kpis) expect(k.value).not.toMatch(/NaN|Infinity|undefined/);
    }
  });
});

describe("retraite — la fourchette teste la SOLIDITÉ du plan", () => {
  const retraite = SIMULATEUR_BY_ID["retraite-deficit"];
  const base = {
    age_actuel: 45, age_depart: 65, revenu_actuel: 5_000, pension_estimee: 2_000,
    objectif_revenu: 4_000, epargne_actuelle: 100_000, effort_epargne: 500,
    rendement: 5, duree_retraite: 25, taux_decumul: 2, inflation: 2,
  };

  it("sans volatilité, rien n'apparaît", () => {
    const r = retraite.compute(withDefaults(retraite, { ...base, volatilite: 0 }));
    const courbe = r.charts!.find((c) => c.type === "line")!;
    // Seulement la trajectoire et l'objectif.
    expect(courbe.series).toHaveLength(2);
    expect(r.diagnostics!.some((d) => d.label.includes("Selon les marchés"))).toBe(false);
  });

  it("avec volatilité, les deux bornes s'ajoutent en repère", () => {
    const r = retraite.compute(withDefaults(retraite, { ...base, volatilite: 12 }));
    const courbe = r.charts!.find((c) => c.type === "line")!;
    expect(courbe.series).toHaveLength(4);
    // Une seule trajectoire pleine : le capital projeté. Tout le reste situe.
    expect(courbe.series!.filter((s) => !s.reference)).toHaveLength(1);
  });

  it("🛑 dit si le plan tient DANS LE MAUVAIS CAS, seul test qui compte", () => {
    const r = retraite.compute(withDefaults(retraite, {
      ...base, effort_epargne: 200, volatilite: 15,
    }));
    const diag = r.diagnostics!.find((d) => d.label.includes("Selon les marchés"))!;
    expect(diag.tone).toBe("bad");
    expect(diag.detail).toContain("n'est pas un plan");
  });

  it("un plan solide est reconnu comme tel", () => {
    const r = retraite.compute(withDefaults(retraite, {
      ...base, effort_epargne: 4_000, epargne_actuelle: 800_000, volatilite: 8,
    }));
    const diag = r.diagnostics!.find((d) => d.label.includes("Selon les marchés"))!;
    expect(diag.tone).toBe("ok");
    expect(diag.detail).toContain("résiste");
  });

  it("aucun KPI illisible, sur toute la plage de volatilité", () => {
    for (const volatilite of [0, 5, 60]) {
      const r = retraite.compute(withDefaults(retraite, { ...base, volatilite }));
      for (const k of r.kpis) expect(k.value).not.toMatch(/NaN|Infinity|undefined/);
    }
  });
});
