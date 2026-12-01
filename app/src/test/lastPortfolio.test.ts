import { describe, it, expect, beforeEach } from "vitest";
import { saveLastPortfolio, loadLastPortfolio } from "@/lib/lastPortfolio";

// Le portefeuille construit est mémorisé ici pour être réimporté dans l'onglet
// « Frais ». Ce qui traverse doit être EXACTEMENT ce que le portefeuille montre.

describe("lastPortfolio", () => {
  beforeEach(() => localStorage.clear());

  it("mémorise puis relit les lignes, le montant et le contrat", () => {
    saveLastPortfolio({
      lines: [
        { isin: "FR0000000001", name: "Fonds A", weight: 60 },
        { isin: "FR0000000002", name: "Fonds B", weight: 40 },
      ],
      montant: 100_000,
      contract: "Generali::Himalia",
    });
    const p = loadLastPortfolio();
    expect(p?.lines.map((l) => l.isin)).toEqual(["FR0000000001", "FR0000000002"]);
    expect(p?.montant).toBe(100_000);
    expect(p?.contract).toBe("Generali::Himalia");
  });

  // Régression : un candidat laissé à 0 % par l'optimiseur n'est pas détenu. Le
  // portefeuille l'exclut de toutes ses surfaces, mais il repassait par cet
  // enregistrement et réapparaissait à l'import côté Frais — une ligne « 0 € »
  // de plus que le compteur « N supports » du portefeuille d'origine.
  it("ne mémorise pas les supports laissés à 0 %", () => {
    saveLastPortfolio({
      lines: [
        { isin: "FR0000000001", name: "Fonds A", weight: 70 },
        { isin: "FR0000000002", name: "Candidat non retenu", weight: 0 },
        { isin: "FR0000000003", name: "Fonds C", weight: 30 },
      ],
      montant: 50_000,
      contract: null,
    });
    const p = loadLastPortfolio();
    expect(p?.lines.map((l) => l.isin)).toEqual(["FR0000000001", "FR0000000003"]);
    expect(p?.lines.every((l) => l.weight > 0)).toBe(true);
  });

  it("n'enregistre rien si toutes les lignes sont à 0 %", () => {
    saveLastPortfolio({
      lines: [{ isin: "FR0000000001", name: "Fonds A", weight: 0 }],
      montant: 10_000,
      contract: null,
    });
    expect(loadLastPortfolio()).toBeNull();
  });

  it("écarte un montant nul ou négatif et un contrat mal formé", () => {
    saveLastPortfolio({
      lines: [{ isin: "FR0000000001", name: "Fonds A", weight: 100 }],
      montant: 0,
      contract: "Generali",
    });
    const p = loadLastPortfolio();
    expect(p?.montant).toBeNull();
    expect(p?.contract).toBeNull();
  });
});
