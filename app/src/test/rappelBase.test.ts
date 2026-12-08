import { describe, it, expect } from "vitest";
import { ageDonneesJours, rappelBase } from "@/lib/rappelBase";

const JOUR = 86_400_000;
const maintenant = Date.parse("2026-12-08T12:00:00Z");
const ilYa = (j: number) => new Date(maintenant - j * JOUR).toISOString();

describe("rappelBase", () => {
  const base = { nbFonds: 700, nbDemo: 0, derniereSauvegarde: ilYa(2) };
  it("données de plus de 45 jours : leur âge", () => {
    expect(rappelBase({ ...base, dernierDepot: { le: ilYa(10), dateDonnees: ilYa(52) } }, maintenant)).toBe(
      "Données de fonds de 52 jours",
    );
  });
  it("données fraîches, sauvegarde ancienne : rappel de sauvegarde", () => {
    expect(
      rappelBase({ ...base, derniereSauvegarde: ilYa(40), dernierDepot: { le: ilYa(3), dateDonnees: null } }, maintenant),
    ).toBe("Sauvegarde à faire");
  });
  it("les deux en retard : l'âge des données d'abord", () => {
    expect(rappelBase({ ...base, derniereSauvegarde: null, dernierDepot: { le: ilYa(60), dateDonnees: null } }, maintenant)).toBe(
      "Données de fonds de 60 jours",
    );
  });
  it("tout va bien : rien", () => {
    expect(rappelBase({ ...base, dernierDepot: { le: ilYa(3), dateDonnees: ilYa(5) } }, maintenant)).toBeNull();
  });
  it("base vide ou seulement la démonstration : rien", () => {
    expect(rappelBase({ nbFonds: 0, dernierDepot: null, derniereSauvegarde: null }, maintenant)).toBeNull();
    expect(rappelBase({ nbFonds: 48, nbDemo: 48, dernierDepot: { le: ilYa(90), dateDonnees: null }, derniereSauvegarde: null }, maintenant)).toBeNull();
  });
  it("âge : null sans dépôt ou date illisible", () => {
    expect(ageDonneesJours(null, maintenant)).toBeNull();
    expect(ageDonneesJours({ le: "pas une date", dateDonnees: null }, maintenant)).toBeNull();
  });
});
