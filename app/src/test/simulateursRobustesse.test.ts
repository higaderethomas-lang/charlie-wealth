import { describe, it, expect } from "vitest";
import { SIMULATEURS } from "@/lib/simulateurs/registry";
import { activeFields, defaultValues } from "@/lib/simulateurs/types";
import type { CalcResult, CalcValues, SimulateurDef, FieldDef } from "@/lib/simulateurs/types";

// Garde transversale sur TOUS les simulateurs du registre. Les tests existants vérifient des
// VALEURS attendues, calculées à la main, sur une poignée de simulateurs. Celui-ci
// vérifie qu'aucun ne RESTITUE de l'illisible : pas de « NaN € », pas de
// tuile vide, pas de courbe dont les séries ne tombent pas en face des abscisses.
//
// Il balaie trois jeux d'entrées par simulateur : les défauts de la def, chaque
// option d'énumération, et les bornes de chaque champ numérique. C'est là que
// vivent les divisions par zéro et les branches jamais empruntées.
//
// Piloter un navigateur sur des dizaines d'écrans est impraticable : une fonction
// de calcul pure se teste ici, pas au clic.

/**
 * Toute chaîne rendue à l'écran par un résultat.
 *
 * `vide` marque les emplacements où le blanc est légitime : une cellule de
 * tableau peut ne pas s'appliquer (la ligne « Total » n'a pas de base imposable
 * unique, et un tiret y serait faux autant qu'un « n.d. »). Une tuile, un
 * intitulé de colonne ou un titre, jamais.
 */
function visibleStrings(r: CalcResult): { where: string; text: string; vide?: "toléré" }[] {
  const out: { where: string; text: string; vide?: "toléré" }[] = [];
  r.kpis.forEach((k, i) => {
    out.push({ where: `kpis[${i}].label`, text: k.label });
    out.push({ where: `kpis[${i}].value`, text: k.value });
  });
  (r.tables ?? []).forEach((t, i) => {
    if (t.title) out.push({ where: `tables[${i}].title`, text: t.title });
    t.columns.forEach((c, j) => out.push({ where: `tables[${i}].columns[${j}]`, text: c }));
    t.rows.forEach((row, j) =>
      row.forEach((cell, k) =>
        out.push({ where: `tables[${i}].rows[${j}][${k}]`, text: cell, vide: "toléré" }),
      ),
    );
  });
  (r.charts ?? []).forEach((c, i) => {
    if (c.title) out.push({ where: `charts[${i}].title`, text: c.title });
    (c.items ?? []).forEach((it, j) => out.push({ where: `charts[${i}].items[${j}].label`, text: it.label }));
    (c.xLabels ?? []).forEach((x, j) => out.push({ where: `charts[${i}].xLabels[${j}]`, text: x }));
    (c.series ?? []).forEach((s, j) => out.push({ where: `charts[${i}].series[${j}].name`, text: s.name }));
  });
  (r.notes ?? []).forEach((n, i) => out.push({ where: `notes[${i}]`, text: n }));
  (r.refs ?? []).forEach((n, i) => out.push({ where: `refs[${i}]`, text: n }));
  return out;
}

/** Tous les nombres qu'un résultat porte, hors chaînes déjà formatées. */
function numbers(r: CalcResult): { where: string; n: number }[] {
  const out: { where: string; n: number }[] = [];
  (r.charts ?? []).forEach((c, i) => {
    (c.items ?? []).forEach((it, j) => out.push({ where: `charts[${i}].items[${j}].value`, n: it.value }));
    (c.series ?? []).forEach((s, j) =>
      s.points.forEach((p, k) => out.push({ where: `charts[${i}].series[${j}].points[${k}]`, n: p })),
    );
  });
  return out;
}

/** Un résultat lisible : au moins une tuile, aucune chaîne illisible, aucun nombre absurde. */
function expectLisible(def: SimulateurDef, values: CalcValues, cas: string) {
  let r: CalcResult;
  try {
    r = def.compute(values);
  } catch (e) {
    throw new Error(`${def.id} [${cas}] a levé une exception : ${(e as Error).message}`);
  }

  expect(r.kpis.length, `${def.id} [${cas}] ne rend aucune tuile`).toBeGreaterThan(0);

  for (const { where, text, vide } of visibleStrings(r)) {
    const ctx = `${def.id} [${cas}] ${where} = ${JSON.stringify(text)}`;
    expect(typeof text, ctx).toBe("string");
    if (vide !== "toléré") expect(text.trim(), `${ctx} : chaîne vide`).not.toBe("");
    // « NaN € », « Infinity », « undefined » : le CGP lit un résultat faux sans
    // qu'aucune erreur ne le signale. C'est le pire cas de cet onglet.
    expect(/NaN|Infinity|undefined|\[object/.test(text), `${ctx} : illisible`).toBe(false);
    // design.md §1, règle dure : pas de cadratin dans le texte visible.
    expect(text.includes("—"), `${ctx} : cadratin interdit dans l'UI`).toBe(false);
  }

  for (const { where, n } of numbers(r)) {
    expect(Number.isFinite(n), `${def.id} [${cas}] ${where} = ${n} n'est pas fini`).toBe(true);
  }

  // Une courbe dont les séries ne tombent pas en face des abscisses affiche des
  // points décalés dans le temps, sans rien signaler.
  for (const [i, c] of (r.charts ?? []).entries()) {
    if (c.type !== "line") continue;
    const x = c.xLabels ?? [];
    expect(x.length, `${def.id} [${cas}] charts[${i}] : courbe sans abscisses`).toBeGreaterThan(0);
    for (const [j, s] of (c.series ?? []).entries()) {
      expect(
        s.points.length,
        `${def.id} [${cas}] charts[${i}].series[${j}] « ${s.name} » : ${s.points.length} points pour ${x.length} abscisses`,
      ).toBe(x.length);
    }
  }

  // Un tableau dont une ligne n'a pas le compte de colonnes décale toute la suite.
  for (const [i, t] of (r.tables ?? []).entries()) {
    for (const [j, row] of t.rows.entries()) {
      expect(
        row.length,
        `${def.id} [${cas}] tables[${i}].rows[${j}] : ${row.length} cellules pour ${t.columns.length} colonnes`,
      ).toBe(t.columns.length);
    }
  }
}

/** Valeur de bord d'un champ numérique : sa borne, ou un repli raisonnable. */
function borne(f: FieldDef, side: "min" | "max"): number | undefined {
  if (side === "min") return f.min ?? 0;
  return f.max;
}

describe("tous les simulateurs restituent un résultat lisible", () => {
  // Plancher, pas égalité : le registre grossit à chaque famille complétée, et
  // un test qui fige le compte transforme tout ajout de simulateur en échec à
  // corriger plutôt qu'en couverture supplémentaire.
  it("le registre porte tous les simulateurs, sans doublon d'identifiant", () => {
    expect(SIMULATEURS.length).toBeGreaterThanOrEqual(26);
    expect(new Set(SIMULATEURS.map((s) => s.id)).size).toBe(SIMULATEURS.length);
  });

  for (const def of SIMULATEURS) {
    describe(def.id, () => {
      it("sur les défauts de la def", () => {
        expectLisible(def, defaultValues(def), "défauts");
      });

      it("sur chaque option d'énumération", () => {
        const base = defaultValues(def);
        const enums = def.fields.filter((f) => f.type === "enum" && f.options?.length);
        for (const f of enums) {
          for (const o of f.options ?? []) {
            expectLisible(def, { ...base, [f.key]: o.value }, `${f.key}=${o.value}`);
          }
        }
      });

      it("sur les booléens dans les deux sens", () => {
        const base = defaultValues(def);
        for (const f of def.fields.filter((f) => f.type === "bool")) {
          expectLisible(def, { ...base, [f.key]: true }, `${f.key}=true`);
          expectLisible(def, { ...base, [f.key]: false }, `${f.key}=false`);
        }
      });

      it("sur les bornes de chaque champ numérique", () => {
        const base = defaultValues(def);
        const nums = def.fields.filter((f) => f.type === "eur" || f.type === "pct" || f.type === "int");
        for (const f of nums) {
          for (const side of ["min", "max"] as const) {
            const v = borne(f, side);
            if (v === undefined) continue;
            const values = { ...base, [f.key]: v };
            // Un champ que la situation n'expose plus ne compte pas.
            if (!activeFields(def, values).some((a) => a.key === f.key)) continue;
            expectLisible(def, values, `${f.key}=${v} (${side})`);
          }
        }
      });
    });
  }
});
