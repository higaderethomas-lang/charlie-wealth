import { describe, it, expect } from "vitest";
import { applyBareme, type Tranche } from "../lib/simulateurs/bareme";
import { missingFields, withDefaults, activeFields, defaultValues, type SimulateurDef } from "../lib/simulateurs/types";
import { SIMULATEURS, SIMULATEUR_BY_ID } from "../lib/simulateurs/registry";

// Barème d'essai : la mécanique se vérifie sur des tranches rondes, pas sur un
// barème légal qui change chaque année.
const ESSAI: Tranche[] = [
  { jusqua: 10_000, taux: 0 },
  { jusqua: 50_000, taux: 0.1 },
  { jusqua: Infinity, taux: 0.3 },
];

describe("applyBareme — barème progressif", () => {
  it("cumule les tranches entamées", () => {
    // 40 000 × 10 % + 50 000 × 30 %
    expect(applyBareme(ESSAI, 100_000).droits).toBeCloseTo(19_000, 6);
  });
  it("détaille les tranches et leur somme égale le total", () => {
    const { droits, detail } = applyBareme(ESSAI, 100_000);
    expect(detail.length).toBe(3);
    expect(detail.reduce((s, d) => s + d.droits, 0)).toBeCloseTo(droits, 6);
  });
  it("base nulle → rien à payer, aucun détail", () => {
    const r = applyBareme(ESSAI, 0);
    expect(r.droits).toBe(0);
    expect(r.detail).toHaveLength(0);
  });
});

describe("mécanique des champs (types.ts)", () => {
  const def = SIMULATEUR_BY_ID["pv-mobiliere"];
  it("missingFields n'exige que ce qui n'a ni valeur ni défaut", () => {
    // Toutes les defs portent un défaut sur chacun de leurs champs requis :
    // la mécanique se tient donc sur une def d'essai.
    const nu: SimulateurDef = {
      id: "essai", title: "Essai", description: "", category: "epargne",
      fields: [
        { key: "libre", label: "Sans défaut", type: "eur" },
        { key: "cadre", label: "Avec défaut", type: "pct", default: 4 },
        { key: "option", label: "Facultatif", type: "eur", required: false },
      ],
      compute: () => ({ kpis: [] }),
    };
    expect(missingFields(nu, {}).map((f) => f.key)).toEqual(["libre"]);
    expect(missingFields(nu, { libre: 1_000 })).toEqual([]);
    // Et la def métier, elle, ne réclame plus rien à l'ouverture.
    expect(missingFields(def, defaultValues(def))).toEqual([]);
  });
  it("les champs conditionnels n'apparaissent que si leur condition est vraie", () => {
    const sans = activeFields(def, { type: "dividende" }).map((f) => f.key);
    expect(sans).not.toContain("titres_pre_2018");
    const avec = activeFields(def, { type: "pv" }).map((f) => f.key);
    expect(avec).toContain("titres_pre_2018");
  });
  it("withDefaults comble les défauts sans écraser la saisie", () => {
    const v = withDefaults(def, { montant: 80_000 });
    expect(v.type).toBe("pv");
    expect(v.montant).toBe(80_000);
  });
});

describe("registre", () => {
  it("ids uniques et compute défini partout", () => {
    const ids = SIMULATEURS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of SIMULATEURS) {
      expect(typeof c.compute).toBe("function");
      expect(c.fields.length).toBeGreaterThan(0);
      expect(c.description.length).toBeGreaterThan(10);
    }
  });
});
