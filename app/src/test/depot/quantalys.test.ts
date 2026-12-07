import { describe, expect, it } from "vitest";
import { lireFichier } from "@/lib/depot/lecture";
import { convertir } from "@/lib/depot/conversion";
import { validerCorrespondance } from "@/lib/depot/correspondance";
import { correspondanceQuantalys, estQuantalys } from "@/lib/depot/quantalys";
import { ENTETES_QUANTALYS, exportQuantalysFictif } from "../fixtures/exportQuantalys";

describe("format Quantalys intégré", () => {
  const t = lireFichier(exportQuantalysFictif(5), "Export_Complet.csv");

  it("l'export fictif a les 171 en-têtes du dictionnaire", () => {
    expect(ENTETES_QUANTALYS).toHaveLength(171);
    expect(t.entetes).toEqual([...ENTETES_QUANTALYS]);
    expect(t.lignes).toHaveLength(5);
  });

  it("est reconnu, et la correspondance passe la validation", () => {
    expect(estQuantalys(t.entetes)).toBe(true);
    const c = correspondanceQuantalys(t.entetes);
    expect(c.origine).toBe("quantalys");
    expect(() => validerCorrespondance(c, t.entetes)).not.toThrow();
  });

  it("convertit les fractions en % et garde les frais en fraction", () => {
    const r = convertir(t, correspondanceQuantalys(t.entetes));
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
    expect(estQuantalys(["ISIN", "Nom"])).toBe(false);
  });

  it("omet les colonnes absentes", () => {
    const entetes = ["Code ISIN", "Nom du fonds", "Catégorie Quantalys"];
    const c = correspondanceQuantalys(entetes);
    expect(c.lignes.map((l) => l.champ)).toEqual(["isin", "name", "category"]);
    expect(c.dateDonnees).toBeUndefined();
    expect(() => validerCorrespondance(c, entetes)).not.toThrow();
  });
});
