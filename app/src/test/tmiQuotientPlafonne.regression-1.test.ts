import { describe, it, expect } from "vitest";
import { computeIR } from "@/lib/simulateurs/fiscal";
import { SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";
import { defaultValues } from "@/lib/simulateurs/types";

// Regression: QA Charlie Wealth du 24/11/2026.
//
// Couple avec deux enfants, 85 000 € de revenu net imposable, barème 2026 : le quotient
// familial est plafonné. L'impôt vaut alors celui des deux parts de base moins un
// avantage FIXE, donc chaque euro de plus est taxé à 30 %. Le simulateur affichait la
// tranche du quotient complet (11 %), annonçait « 1 000 € versés sur un PER
// économiseraient 110 € » et une marge de 3 737 € avant une tranche qui ne s'appliquait
// pas. La TMI part aussi vers les autres simulateurs (`tmi_pct`) : l'erreur se propageait.

describe("TMI sous quotient familial plafonné", () => {
  it("se lit sur les parts de base, et mesure vraiment l'effet d'un euro de plus", () => {
    const r = computeIR(85_000, 3, 2, 2026);
    expect(r.plafonnementQf).toBeGreaterThan(0);
    expect(r.partsMarginales).toBe(2);
    expect(r.tmi).toBe(0.3);
    // 1 000 € de revenu en moins font bien 300 € d'impôt en moins.
    const moins = computeIR(84_000, 3, 2, 2026);
    expect(Math.round(r.impot - moins.impot)).toBe(300);
  });

  it("reste la tranche du quotient complet quand rien n'est plafonné", () => {
    const r = computeIR(40_000, 3, 2, 2026);
    expect(r.plafonnementQf).toBe(0);
    expect(r.partsMarginales).toBe(3);
    expect(r.tmi).toBe(0.11);
  });

  it("le simulateur annonce 30 % et l'économie PER qui va avec", () => {
    const def = SIMULATEUR_BY_ID["impot-revenu"];
    const r = def.compute({
      ...defaultValues(def),
      revenu_net_imposable: 85_000,
      situation: "couple",
      enfants: 2,
      millesime: 2026,
    });
    const tmi = r.kpis.find((k) => k.label === "Tranche marginale (TMI)")!;
    expect(tmi.value).toMatch(/^30/);
    const texte = JSON.stringify(r.diagnostics);
    expect(texte).toContain("taxé à 30");
    expect(texte).toMatch(/économiseraient 300/);
  });
});
