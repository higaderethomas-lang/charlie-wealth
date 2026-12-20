import { describe, expect, it } from "vitest";
import { CATEGORIES, CLASSES_ACTIFS, REGIONS, classerParRegles, deriverChamps, normaliserTypeProduit } from "@/lib/depot/categories";
import { ENUMS } from "@/lib/screenerParams";
import { fakeIsin } from "../fixtures/fakeFunds";

describe("classerParRegles", () => {
  it("actions américaines", () => {
    expect(classerParRegles("Act. Etats-Unis Ptes/Moy Cap")).toEqual({
      asset_class_broad: "action",
      region_normalized: "usa",
      category_normalized: CATEGORIES.actionsUsa,
    });
  });
  it("actions Amérique latine : émergentes, pas USA", () => {
    expect(classerParRegles("Act. Amérique Latine")).toEqual({
      asset_class_broad: "action",
      region_normalized: "emerging",
      category_normalized: CATEGORIES.actionsEmergents,
    });
    expect(classerParRegles("Actions LatAm").region_normalized).toBe("emerging");
    expect(classerParRegles("Act. Amérique du Nord").region_normalized).toBe("usa");
  });
  it("monétaire, obligations, diversifié, immobilier", () => {
    expect(classerParRegles("Monétaire Euro").asset_class_broad).toBe("monetaire");
    expect(classerParRegles("Oblig. Euro Gouv.").asset_class_broad).toBe("obligation");
    expect(classerParRegles("Diversifié Prudent").asset_class_broad).toBe("diversifie");
    expect(classerParRegles("Immobilier Europe").asset_class_broad).toBe("immobilier");
  });
  it("actions zone euro, monde, émergents", () => {
    expect(classerParRegles("Act. Zone Euro Gdes Cap").region_normalized).toBe("eurozone");
    expect(classerParRegles("Act. International Gdes Cap").region_normalized).toBe("world");
    expect(classerParRegles("Act. Pays Emergents").region_normalized).toBe("emerging");
  });
  it("catégorie inconnue ou vide : {}", () => {
    expect(classerParRegles("Inconnu xyz")).toEqual({});
    expect(classerParRegles("")).toEqual({});
  });
  it("n'utilise que le vocabulaire des filtres de recherche", () => {
    expect(Object.values(CLASSES_ACTIFS).sort()).toEqual([...ENUMS.asset_class].sort());
    for (const r of Object.values(REGIONS)) expect(ENUMS.region as readonly string[]).toContain(r);
  });
});

describe("deriverChamps", () => {
  const base = { isin: fakeIsin("FR", 1), category: "Monétaire Euro", management_company: "Gestion Fictive SA" };
  it("remplit les champs dérivés", () => {
    const [f] = deriverChamps([base], classerParRegles);
    expect(f.asset_class_broad).toBe("monetaire");
    expect(f.management_company_normalized).toBe("Gestion Fictive SA");
  });
  it("n'écrase pas une valeur déjà fournie", () => {
    const [f] = deriverChamps([{ ...base, asset_class_broad: "diversifie" } as never], classerParRegles);
    expect(f.asset_class_broad).toBe("diversifie");
  });
  it("sans catégorie, ne dérive rien", () => {
    const [f] = deriverChamps([{ isin: fakeIsin("FR", 2) }], classerParRegles);
    expect(f).toEqual({ isin: fakeIsin("FR", 2) });
  });
  it("un support en euro est un fonds euros, classe d'actifs comprise", () => {
    expect(normaliserTypeProduit("Support en euro")).toBe("fonds_euros");
    expect(normaliserTypeProduit("Supports en euros")).toBe("fonds_euros");
    const [f] = deriverChamps([{ ...base, product_type: "Support en euro" }], classerParRegles);
    expect(f).toMatchObject({
      product_type: "fonds_euros",
      asset_class_broad: CLASSES_ACTIFS.fondsEuros,
      category_normalized: CATEGORIES.fondsEuros,
    });
  });
  it("normalise le type de produit CHARLIE en code de la base", () => {
    expect(normaliserTypeProduit("Fonds")).toBe("opcvm");
    expect(normaliserTypeProduit("ETF")).toBe("etf");
    expect(normaliserTypeProduit("SCPI")).toBe("scpi");
    expect(normaliserTypeProduit("Truc Rare")).toBe("truc rare");
    const [f] = deriverChamps([{ ...base, product_type: "Fonds" }], classerParRegles);
    expect(f.product_type).toBe("opcvm");
  });
});
