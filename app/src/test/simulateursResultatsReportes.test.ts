import { describe, it, expect } from "vitest";
import { SIMULATEURS, SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";
import { carryValues } from "@/lib/simulateurs/handoff";
import { defaultValues, withDefaults } from "@/lib/simulateurs/types";
import type { FieldSemantic } from "@/lib/simulateurs/types";

// Le report ne transportait que les champs SAISIS. « Impôt sur le revenu →
// Plus-values mobilières » ne reprenait donc rien, alors que le premier venait de
// calculer la TMI dont le second a besoin : le CGP la relisait à l'écran pour la
// retaper d'un onglet à l'autre.
//
// Un résultat peut maintenant déclarer les grandeurs qu'il PRODUIT
// (`CalcResult.produced`), en valeur brute. Ce contrat n'a de valeur que s'il
// reste honnête : une grandeur déclarée doit garder exactement le même sens
// ailleurs, et ne jamais recouvrir ce que le CGP a tapé lui-même.

describe("report des grandeurs calculées", () => {
  it("l'impôt sur le revenu apporte la TMI du foyer", () => {
    const ir = SIMULATEUR_BY_ID["impot-revenu"];
    const pv = SIMULATEUR_BY_ID["pv-mobiliere"];

    // 95 000 € pour une part : le barème place le foyer dans la tranche à 41 %.
    const saisie = { ...defaultValues(ir), revenu_net_imposable: 95_000, situation: "seul", enfants: 0 };
    const r = ir.compute(withDefaults(ir, saisie));
    expect(r.produced?.tmi_pct).toBe(41);

    // Sans le résultat, rien ne se reporte : les deux simulateurs ne partagent
    // aucun champ saisi. C'est exactement l'état d'avant.
    expect(carryValues(ir, pv, saisie).tmi).toBeUndefined();

    // Avec le résultat, la TMI arrive dans le champ qui la réclame.
    expect(carryValues(ir, pv, saisie, r.produced).tmi).toBe(41);
  });

  it("une TMI produite hors bornes n'atteint pas le formulaire", () => {
    // `coerceValues` reste le point de passage unique : un résultat aberrant
    // (bug de calcul, def mal écrite) ne doit pas plus passer qu'un lien trafiqué.
    const ir = SIMULATEUR_BY_ID["impot-revenu"];
    const pv = SIMULATEUR_BY_ID["pv-mobiliere"];
    const champ = pv.fields.find((f) => f.key === "tmi");
    expect(champ?.max).toBeDefined();
    const horsBornes = (champ!.max as number) + 10;
    expect(carryValues(ir, pv, defaultValues(ir), { tmi_pct: horsBornes }).tmi).toBeUndefined();
  });

  it("ce que le CGP a saisi l'emporte sur ce que le calcul a dérivé", () => {
    // Un champ saisi porte l'intention du CGP ; une grandeur dérivée n'est
    // qu'une commodité. Elle complète, elle ne recouvre pas.
    const scpi = SIMULATEUR_BY_ID["scpi"];
    const lmnp = SIMULATEUR_BY_ID["lmnp"];
    const saisie = { ...defaultValues(scpi), tmi: 11 };
    const repris = carryValues(scpi, lmnp, saisie, { tmi_pct: 45 });
    expect(repris.tmi).toBe(11);
  });

  it("une grandeur produite que la cible n'expose pas est simplement ignorée", () => {
    const ir = SIMULATEUR_BY_ID["impot-revenu"];
    const credit = SIMULATEUR_BY_ID["credit-immobilier"];
    const repris = carryValues(ir, credit, defaultValues(ir), { tmi_pct: 41 });
    expect(Object.values(repris).includes(41)).toBe(false);
  });
});

describe("le contrat des grandeurs produites reste honnête", () => {
  it("chaque grandeur déclarée est une sémantique connue et une valeur brute", () => {
    const connues = new Set<string>();
    for (const def of SIMULATEURS) {
      for (const f of def.fields) if (f.semantic) connues.add(f.semantic);
    }
    for (const def of SIMULATEURS) {
      const r = def.compute(withDefaults(def, defaultValues(def)));
      for (const [sem, v] of Object.entries(r.produced ?? {})) {
        expect(connues.has(sem), `${def.id} produit « ${sem} », que personne ne consomme`).toBe(true);
        // Brute, jamais formatée : « 41 » et non « 41 % ».
        expect(typeof v, `${def.id}.produced.${sem} doit être une valeur brute`).not.toBe("undefined");
        if (typeof v === "string") {
          expect(/[%€\s]/.test(v), `${def.id}.produced.${sem} = « ${v} » est formaté`).toBe(false);
        }
        if (typeof v === "number") {
          expect(Number.isFinite(v), `${def.id}.produced.${sem} = ${v} n'est pas fini`).toBe(true);
        }
      }
    }
  });

  it("une grandeur produite atteint au moins un simulateur voisin", () => {
    // Déclarer une sortie que personne d'atteignable ne consomme, c'est du
    // contrat mort : soit on câble la passerelle, soit on ne déclare pas.
    for (const def of SIMULATEURS) {
      const r = def.compute(withDefaults(def, defaultValues(def)));
      const produites = Object.keys(r.produced ?? {}) as FieldSemantic[];
      if (produites.length === 0) continue;
      const voisins = (def.related ?? []).map((id) => SIMULATEUR_BY_ID[id]).filter(Boolean);
      for (const sem of produites) {
        const consommee = voisins.some((v) => v.fields.some((f) => f.semantic === sem));
        expect(consommee, `${def.id} produit « ${sem} », qu'aucune de ses suites ne réclame`).toBe(true);
      }
    }
  });
});
