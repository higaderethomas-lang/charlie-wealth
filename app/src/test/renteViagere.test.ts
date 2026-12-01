// Rente viagère — le régime des rentes à titre onéreux est plein de pièges que
// les simulateurs de place ratent : fraction imposable FIGÉE à l'entrée en
// service, prélèvements sociaux assis sur cette seule fraction, point mort qui
// ne se lit qu'en NET. Chaque règle est vérifiée contre le texte, pas contre la
// sortie du code.

import { describe, it, expect } from "vitest";
import {
  fractionImposableRente,
  prochainPalierRente,
  esperanceVie,
  tauxConversionTheorique,
  calculerRente,
} from "@/lib/simulateurs/defs/rente-viagere";
import { SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";
import { withDefaults } from "@/lib/simulateurs/types";

const def = SIMULATEUR_BY_ID["rente-viagere"];

describe("fraction imposable (art. 158-6 CGI, BOI-RSA-PENS-30-20)", () => {
  it("suit les quatre paliers d'âge du texte", () => {
    expect(fractionImposableRente(49)).toBe(0.7);
    expect(fractionImposableRente(50)).toBe(0.5);
    expect(fractionImposableRente(59)).toBe(0.5);
    expect(fractionImposableRente(60)).toBe(0.4);
    expect(fractionImposableRente(69)).toBe(0.4);
    expect(fractionImposableRente(70)).toBe(0.3);
    expect(fractionImposableRente(95)).toBe(0.3);
  });

  it("🛑 la fraction DÉCROÎT avec l'âge : plus on liquide tard, moins on est taxé", () => {
    // Le sens du barème est contre-intuitif et souvent inversé par erreur.
    const paliers = [45, 55, 65, 75].map(fractionImposableRente);
    for (let i = 1; i < paliers.length; i++) {
      expect(paliers[i]).toBeLessThan(paliers[i - 1]);
    }
  });

  it("annonce le prochain palier, et rien au-delà du dernier", () => {
    expect(prochainPalierRente(48)).toBe(50);
    expect(prochainPalierRente(58)).toBe(60);
    expect(prochainPalierRente(68)).toBe(70);
    expect(prochainPalierRente(71)).toBeNull();
  });
});

describe("espérance de vie", () => {
  it("décroît avec l'âge et reste positive aux âges extrêmes", () => {
    expect(esperanceVie(60, "h")).toBeGreaterThan(esperanceVie(70, "h"));
    expect(esperanceVie(100, "h")).toBeGreaterThan(0);
    expect(esperanceVie(30, "f")).toBeGreaterThan(esperanceVie(60, "f"));
  });
  it("interpole entre deux bornes de la table", () => {
    const a = esperanceVie(62, "h");
    expect(a).toBeLessThan(esperanceVie(60, "h"));
    expect(a).toBeGreaterThan(esperanceVie(65, "h"));
  });
});

describe("taux de conversion théorique", () => {
  it("croît avec l'âge : moins d'années à servir, plus de rente", () => {
    const a65 = tauxConversionTheorique({ age: 65, sexe: "h", tauxTechnique: 0.01, reversion: 0 });
    const a75 = tauxConversionTheorique({ age: 75, sexe: "h", tauxTechnique: 0.01, reversion: 0 });
    expect(a75).toBeGreaterThan(a65);
  });

  it("une réversion abaisse le taux quand le conjoint est plus jeune", () => {
    const sans = tauxConversionTheorique({ age: 70, sexe: "h", tauxTechnique: 0.01, reversion: 0 });
    const avec = tauxConversionTheorique({
      age: 70, sexe: "h", tauxTechnique: 0.01, reversion: 0.6,
      ageConjoint: 62, sexeConjoint: "f",
    });
    expect(avec).toBeLessThan(sans);
  });

  it("à taux technique nul, le taux vaut l'inverse de l'espérance de vie", () => {
    const esp = esperanceVie(65, "h");
    expect(tauxConversionTheorique({ age: 65, sexe: "h", tauxTechnique: 0, reversion: 0 }))
      .toBeCloseTo(1 / esp, 9);
  });
});

describe("calculerRente — assiettes", () => {
  it("🛑 les prélèvements sociaux portent sur la FRACTION imposable, pas sur l'arrérage", () => {
    // 300 000 € à 5 % = 15 000 € de rente. À 65 ans, 40 % imposables = 6 000 €.
    // PS = 6 000 × 18,6 % = 1 116 €, et surtout PAS 15 000 × 18,6 % = 2 790 €.
    const r = calculerRente({ capital: 300_000, tauxConversion: 0.05, ageEntree: 65, tmi: 0.3 });
    expect(r.renteBrute).toBeCloseTo(15_000, 6);
    expect(r.baseImposable).toBeCloseTo(6_000, 6);
    expect(r.ps).toBeCloseTo(1_116, 6);
    expect(r.ir).toBeCloseTo(1_800, 6); // 6 000 × 30 %
    expect(r.renteNette).toBeCloseTo(15_000 - 1_800 - 1_116, 6);
  });

  it("le point mort net est plus long que le point mort brut", () => {
    const r = calculerRente({ capital: 300_000, tauxConversion: 0.05, ageEntree: 65, tmi: 0.3 });
    expect(r.pointMortNet).toBeGreaterThan(r.pointMortBrut);
    expect(r.pointMortBrut).toBeCloseTo(20, 6); // 1 / 5 %
  });

  it("un capital nul ne casse rien et ne produit pas de point mort", () => {
    const r = calculerRente({ capital: 0, tauxConversion: 0.05, ageEntree: 65, tmi: 0.3 });
    expect(r.renteBrute).toBe(0);
    expect(Number.isFinite(r.pointMortNet)).toBe(false);
  });

  it("liquider à 70 ans plutôt qu'à 69 fait gagner un palier entier, à vie", () => {
    const a69 = calculerRente({ capital: 300_000, tauxConversion: 0.05, ageEntree: 69, tmi: 0.3 });
    const a70 = calculerRente({ capital: 300_000, tauxConversion: 0.05, ageEntree: 70, tmi: 0.3 });
    expect(a70.renteNette).toBeGreaterThan(a69.renteNette);
    // 10 points de fraction en moins × (30 % + 18,6 %) × 15 000 €.
    expect(a70.renteNette - a69.renteNette).toBeCloseTo(15_000 * 0.1 * (0.3 + 0.186), 6);
  });
});

describe("rente-viagere — restitution", () => {
  const valeurs = withDefaults(def, {
    capital: 300_000, age: 65, sexe: "h", taux_conversion: 5,
    tmi: 30, taux_technique: 1, reversion: false,
  });

  it("annonce la rente nette mensuelle en premier", () => {
    const r = def.compute(valeurs);
    expect(r.kpis[0].label).toContain("nette mensuelle");
  });

  it("dit quand le taux est ESTIMÉ faute de proposition de l'assureur", () => {
    const estime = def.compute(withDefaults(def, { ...valeurs, taux_conversion: 0 }));
    expect(estime.diagnostics!.some((d) => d.label.includes("estimé"))).toBe(true);
    expect(estime.kpis.find((k) => k.label === "Taux de conversion")!.tone).toBe("warn");
    // Avec un taux proposé, il compare plutôt qu'il n'estime.
    const propose = def.compute(valeurs);
    expect(propose.diagnostics!.some((d) => d.label.includes("estimé"))).toBe(false);
  });

  it("propose d'attendre le palier suivant quand il est proche", () => {
    const r = def.compute(withDefaults(def, { ...valeurs, age: 68 }));
    const diag = r.diagnostics!.find((d) => d.label.includes("Attendre 70 ans"));
    expect(diag).toBeDefined();
    expect(diag!.detail).toContain("verrouille à vie");
  });

  it("ne propose aucun palier au-delà de 70 ans", () => {
    const r = def.compute(withDefaults(def, { ...valeurs, age: 72 }));
    expect(r.diagnostics!.some((d) => d.label.includes("Attendre"))).toBe(false);
  });

  it("rappelle toujours que le capital est aliéné", () => {
    const r = def.compute(valeurs);
    const diag = r.diagnostics!.find((d) => d.label.includes("aliéné"))!;
    expect(diag.tone).toBe("bad");
  });

  it("compare la rente à un retrait programmé, sans trancher", () => {
    const r = def.compute(valeurs);
    const table = r.tables!.find((t) => t.title?.includes("retrait programmé"))!;
    expect(table.rows).toHaveLength(2);
    // La colonne « au décès » est ce qui distingue vraiment les deux solutions.
    expect(table.columns).toContain("Au décès");
    expect(table.rows[0][3]).toBe("Rien");
    expect(table.rows[1][3]).toBe("Solde transmis");
  });

  it("la cascade descend de la rente brute à la rente nette", () => {
    const r = def.compute(valeurs);
    const cascade = r.charts!.find((c) => c.type === "waterfall")!;
    const solde = cascade.start!.value + cascade.items!.reduce((s, i) => s + i.value, 0);
    expect(solde).toBeCloseTo(15_000 - 1_800 - 1_116, 6);
  });

  it("un capital nul n'affiche jamais « Infinity » sur le document", () => {
    const r = def.compute(withDefaults(def, { ...valeurs, capital: 0 }));
    for (const k of r.kpis) expect(k.value).not.toMatch(/Infinity|NaN/);
    expect(r.kpis.find((k) => k.label === "Capital récupéré à")!.value).toBe("n.c.");
  });
});
