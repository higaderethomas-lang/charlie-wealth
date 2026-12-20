import { describe, it, expect } from "vitest";
import { guideForPath } from "@/lib/pageGuide";

describe("guideForPath", () => {
  it("associe chaque route principale à son guide", () => {
    expect(guideForPath("/recherche").title).toBe("Recherche");
    expect(guideForPath("/partenaires").title).toBe("Partenaires");
    expect(guideForPath("/portefeuille").title).toBe("Portefeuille");
    expect(guideForPath("/cabinet").title).toBe("Mon cabinet");
    expect(guideForPath("/simulateurs/analyse-portefeuille").title).toBe("Analyser un portefeuille existant");
    expect(guideForPath("/simulateurs").title).toBe("Simulateurs");
    // L'onglet Recherche a deux écrans, et deux guides : les réglages et le
    // tableau ne se lisent pas de la même façon. Le plus spécifique gagne.
    expect(guideForPath("/recherche/resultat").title).toBe("Résultats");
  });

  // Régression : la page Simulateurs affichait le guide de repli faute d'entrée
  // dédiée, y compris en arrivant par un lien profond (?sim=…).
  it("sert le guide Simulateurs, deep-link compris", () => {
    expect(guideForPath("/simulateurs").title).not.toBe("Charlie");
    expect(guideForPath("/simulateurs?sim=per-economie-impot").title).toBe("Simulateurs");
  });

  // Régression : le portefeuille (fusion de l'ancienne allocation) et le cabinet
  // ont un guide dédié et ne retombent pas sur le guide de repli.
  it("ne retombe PAS sur le repli sur les pages portefeuille et cabinet", () => {
    expect(guideForPath("/portefeuille").title).not.toBe("Charlie");
    expect(guideForPath("/cabinet").title).not.toBe("Charlie");
  });

  it("onglet Gamme produit : liste, fiche et comparaison ont chacun leur guide", () => {
    expect(guideForPath("/contrats").title).toBe("Gamme produit");
    expect(guideForPath("/contrats?tri=sharpe").title).toBe("Gamme produit");
    expect(guideForPath("/contrats/Spirica%3A%3AVie").title).toBe("Fiche contrat");
    expect(guideForPath("/contrats/comparer?c=a").title).toBe("Comparer des contrats");
  });

  // Régression : le guide général présentait Simulateurs, Frais, Partenaires et
  // Mon cabinet, absents du rail de cette version.
  it("le guide général ne cite que les onglets du rail", () => {
    const g = guideForPath("/");
    const texte = [g.intro, ...g.sections.flatMap((s) => s.items)].join(" ");
    for (const absent of ["Simulateurs", "Frais :", "Partenaires", "Mon cabinet"]) {
      expect(texte).not.toContain(absent);
    }
    expect(texte).toContain("Gamme produit");
  });

  it("matche les sous-chemins par préfixe (fiche fonds)", () => {
    expect(guideForPath("/fonds/FR0000974005").title).toBe("Fiche fonds");
    expect(guideForPath("/recherche?q=etf").title).toBe("Recherche");
  });

  it("retombe sur le guide général pour une route inconnue ou la racine", () => {
    expect(guideForPath("/").title).toBe("Charlie");
    expect(guideForPath("/matching").title).toBe("Charlie");
    expect(guideForPath("/route-inexistante").title).toBe("Charlie");
  });

  it("chaque guide a un intro et des sections non vides avec des puces", () => {
    const paths = ["/recherche", "/recherche/resultat", "/partenaires", "/portefeuille", "/simulateurs/analyse-portefeuille", "/simulateurs", "/cabinet", "/fonds/X", "/"];
    for (const p of paths) {
      const g = guideForPath(p);
      expect(g.intro.trim().length).toBeGreaterThan(0);
      expect(g.sections.length).toBeGreaterThan(0);
      for (const s of g.sections) {
        expect(s.heading.trim().length).toBeGreaterThan(0);
        expect(s.items.length).toBeGreaterThan(0);
        expect(s.items.every((it) => it.trim().length > 0)).toBe(true);
      }
    }
  });
});
