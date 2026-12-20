import { describe, expect, it } from "vitest";
import { lireFichier } from "@/lib/depot/lecture";
import { convertir } from "@/lib/depot/conversion";
import { validerCorrespondance } from "@/lib/depot/correspondance";
import { correspondanceCharlie, estFormatCharlie } from "@/lib/depot/formatCharlie";
import { ENTETES_CHARLIE, exportCharlieFictif } from "../fixtures/exportCharlie";

describe("format CHARLIE intégré", () => {
  const t = lireFichier(exportCharlieFictif(5), "Export_Complet.csv");

  it("l'export fictif a les 171 en-têtes du dictionnaire", () => {
    expect(ENTETES_CHARLIE).toHaveLength(171);
    expect(t.entetes).toEqual([...ENTETES_CHARLIE]);
    expect(t.lignes).toHaveLength(5);
  });

  it("est reconnu, et la correspondance passe la validation", () => {
    expect(estFormatCharlie(t.entetes)).toBe(true);
    const c = correspondanceCharlie(t.entetes);
    expect(c.origine).toBe("charlie");
    expect(() => validerCorrespondance(c, t.entetes)).not.toThrow();
  });

  it("convertit les fractions en % et garde les frais en fraction", () => {
    const r = convertir(t, correspondanceCharlie(t.entetes));
    expect(r.fonds).toHaveLength(5);
    const f = r.fonds[0];
    expect(f.performance_1y).toBe(18.53);
    expect(f.ongoing_charges).toBe(0.0216);
    expect(f.ter).toBe(0.0216);
    expect(f.max_drawdown_3y).toBe(-22.49);
    expect(f.category).toBe("Act. Etats-Unis Ptes/Moy Cap");
    expect(r.dateDonnees).toBe("2026-10-30");
    expect(r.alertes).toEqual([]);
  });

  it("n'est pas reconnu sans les colonnes de signature", () => {
    expect(estFormatCharlie(["ISIN", "Nom"])).toBe(false);
  });

  it("omet les colonnes absentes", () => {
    const entetes = ["Code ISIN", "Nom du fonds", "Catégorie CHARLIE"];
    const c = correspondanceCharlie(entetes);
    expect(c.lignes.map((l) => l.champ)).toEqual(["isin", "name", "category"]);
    expect(c.dateDonnees).toBeUndefined();
    expect(() => validerCorrespondance(c, entetes)).not.toThrow();
  });

  it("reconnaît la colonne de catégorie par son motif, quel que soit le nom du fournisseur", () => {
    for (const cat of ["Catégorie CHARLIE", "Catégorie Fournisseur"]) {
      const entetes = ["Code ISIN", "Nom du fonds", "Catégorie AMF", cat];
      expect(estFormatCharlie(entetes)).toBe(true);
      const c = correspondanceCharlie(entetes);
      expect(c.lignes.find((l) => l.champ === "category")?.colonne).toBe(cat);
    }
  });

  it("ne prend pas la catégorie AMF pour la catégorie du fonds", () => {
    expect(estFormatCharlie(["Code ISIN", "Nom du fonds", "Catégorie AMF"])).toBe(false);
  });
});
