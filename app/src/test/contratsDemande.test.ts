import { describe, it, expect } from "vitest";
import {
  EXEMPLES_CONTRATS,
  demandeVide,
  filtrerContrats,
  lireDemandeContrat,
  pastillesDemande,
  trierContrats,
} from "@/lib/contrats/demande";
import type { ContratLigne } from "@/lib/contrats/donnees";

const ASSUREURS = ["Generali Vie", "Generali Luxembourg", "Generali Retraite", "AXA France", "Swiss Life Luxembourg", "Spirica"];

function ligne(p: Partial<ContratLigne>): ContratLigne {
  return {
    key: `${p.assureur ?? "X"}::${p.contrat ?? "C"}`,
    assureur: "Spirica",
    contrat: "C",
    enveloppes: ["av"],
    ferme: false,
    luxembourg: false,
    supports: 100,
    perf3: 3,
    vol3: 10,
    sharpe3: 0.3,
    fraisGestionUc: 0.8,
    fraisEntree: 0,
    fondsEurosTaux: 2.5,
    fondsEurosAnnee: 2025,
    solvabilite: 200,
    ...p,
  };
}

describe("lecture de la demande de contrat", () => {
  it("chaque exemple de la zone donne au moins un critère", () => {
    for (const e of EXEMPLES_CONTRATS) {
      expect(demandeVide(lireDemandeContrat(e, ASSUREURS)), e).toBe(false);
      expect(e.length).toBeLessThanOrEqual(95);
    }
  });

  it("enveloppe, Luxembourg, seuil de supports, tri par Sharpe", () => {
    const d = lireDemandeContrat(EXEMPLES_CONTRATS[0], ASSUREURS);
    expect(d).toMatchObject({ enveloppe: "av", luxembourg: true, supportsMin: 300, tri: "sharpe" });
  });

  it("PER et frais de gestion, seuil après le nombre", () => {
    expect(lireDemandeContrat("Un PER à moins de 0,6 % de frais de gestion.", ASSUREURS)).toMatchObject({
      enveloppe: "per",
      fraisGestionMax: 0.6,
    });
  });

  it("frais de gestion, seuil avant le nombre", () => {
    expect(lireDemandeContrat("frais de gestion sous 0,5 %", ASSUREURS).fraisGestionMax).toBe(0.5);
  });

  it("sans frais d'entrée et fonds euros minimum", () => {
    expect(lireDemandeContrat(EXEMPLES_CONTRATS[2], ASSUREURS)).toMatchObject({
      enveloppe: "av",
      fraisEntreeMax: 0,
      fondsEurosMin: 2.5,
    });
  });

  it("frais d'entrée chiffrés", () => {
    expect(lireDemandeContrat("frais d'entrée sous 1 %", ASSUREURS).fraisEntreeMax).toBe(1);
  });

  it("un nom de groupe couvre ses entités, le nom exact prime", () => {
    const groupe = lireDemandeContrat(EXEMPLES_CONTRATS[3], ASSUREURS);
    expect(groupe.enveloppe).toBe("capi");
    expect(groupe.tri).toBe("frais");
    expect(groupe.assureurs.sort()).toEqual(["Generali Luxembourg", "Generali Retraite", "Generali Vie"]);
    expect(lireDemandeContrat("Generali Vie", ASSUREURS).assureurs).toEqual(["Generali Vie"]);
  });

  it("un nom court ne se lit pas dans un autre mot", () => {
    expect(lireDemandeContrat("taxation des plus-values", ASSUREURS).assureurs).toEqual([]);
    expect(lireDemandeContrat("chez AXA", ASSUREURS).assureurs).toEqual(["AXA France"]);
  });

  it("Sharpe médian minimum", () => {
    expect(lireDemandeContrat(EXEMPLES_CONTRATS[4], ASSUREURS).sharpeMin).toBe(0.5);
  });

  it("phrase sans critère", () => {
    expect(demandeVide(lireDemandeContrat("bonjour", ASSUREURS))).toBe(true);
  });

  it("pastilles de ce que la phrase a retenu", () => {
    const d = lireDemandeContrat("PER Spirica sans frais d'entrée, frais de gestion sous 0,6 %, fonds euros au-dessus de 2 %, plus de 200 supports, Sharpe médian au-dessus de 0,4, par Sharpe", ASSUREURS);
    expect(pastillesDemande(d)).toEqual([
      "PER",
      "Spirica",
      "Frais de gestion ≤ 0,6 %",
      "Sans frais d'entrée",
      "Fonds euros ≥ 2 %",
      "Plus de 200 supports",
      "Sharpe médian ≥ 0,4",
      "Tri : Sharpe",
    ]);
    expect(pastillesDemande({ assureurs: [], luxembourg: true, fraisEntreeMax: 2 })).toEqual([
      "Luxembourg",
      "Frais d'entrée ≤ 2 %",
    ]);
  });

  it("les autres tris", () => {
    expect(lireDemandeContrat("les plus performants", []).tri).toBe("perf");
    expect(lireDemandeContrat("les moins volatils", []).tri).toBe("vol");
    expect(lireDemandeContrat("meilleur fonds euros", []).tri).toBe("fondsEuros");
    expect(lireDemandeContrat("univers le plus large", []).tri).toBe("supports");
    expect(lireDemandeContrat("un PEA", []).enveloppe).toBe("pea");
  });
});

describe("filtre et tri des contrats", () => {
  const a = ligne({ assureur: "Spirica", contrat: "A", sharpe3: 0.6, fraisGestionUc: 0.5, supports: 400 });
  const b = ligne({ assureur: "AXA France", contrat: "B", sharpe3: 0.2, fraisGestionUc: null, supports: 50, enveloppes: ["per"] });
  const c = ligne({ assureur: "Swiss Life Luxembourg", contrat: "C", luxembourg: true, sharpe3: null, supports: 800 });
  const f = ligne({ assureur: "Spirica", contrat: "Fermé", ferme: true });

  it("fermés écartés sauf demande", () => {
    expect(filtrerContrats([a, f], { assureurs: [] }).map((x) => x.contrat)).toEqual(["A"]);
    expect(filtrerContrats([a, f], { assureurs: [] }, { fermes: true })).toHaveLength(2);
  });

  it("un seuil écarte la donnée manquante", () => {
    expect(filtrerContrats([a, b], { assureurs: [], fraisGestionMax: 0.6 }).map((x) => x.contrat)).toEqual(["A"]);
    expect(filtrerContrats([a, c], { assureurs: [], sharpeMin: 0.1 }).map((x) => x.contrat)).toEqual(["A"]);
  });

  it("enveloppe, Luxembourg, assureur, supports, frais d'entrée, fonds euros", () => {
    expect(filtrerContrats([a, b, c], { assureurs: [], enveloppe: "per" })).toEqual([b]);
    expect(filtrerContrats([a, b, c], { assureurs: [], luxembourg: true })).toEqual([c]);
    expect(filtrerContrats([a, b, c], { assureurs: ["AXA France"] })).toEqual([b]);
    expect(filtrerContrats([a, b, c], { assureurs: [], supportsMin: 300 }).map((x) => x.contrat)).toEqual(["C", "A"]);
    const cher = ligne({ contrat: "D", fraisEntree: 3, fondsEurosTaux: null });
    expect(filtrerContrats([a, cher], { assureurs: [], fraisEntreeMax: 0 })).toEqual([a]);
    expect(filtrerContrats([a, cher], { assureurs: [], fondsEurosMin: 2 })).toEqual([a]);
  });

  it("tri par défaut sur le nombre de supports, valeur manquante en fin", () => {
    expect(filtrerContrats([a, b, c], { assureurs: [] }).map((x) => x.contrat)).toEqual(["C", "A", "B"]);
    expect(trierContrats([c, b, a], "sharpe").map((x) => x.contrat)).toEqual(["A", "B", "C"]);
    expect(trierContrats([b, a], "frais").map((x) => x.contrat)).toEqual(["A", "B"]);
    expect(trierContrats([a, ligne({ contrat: "V", vol3: 5 })], "vol").map((x) => x.contrat)).toEqual(["V", "A"]);
    expect(trierContrats([a, ligne({ contrat: "P", perf3: 9 })], "perf").map((x) => x.contrat)).toEqual(["P", "A"]);
    expect(trierContrats([a, ligne({ contrat: "E", fondsEurosTaux: 4 })], "fondsEuros").map((x) => x.contrat)).toEqual(["E", "A"]);
    const n1 = ligne({ assureur: "B", sharpe3: null });
    const n2 = ligne({ assureur: "A", sharpe3: null });
    expect(trierContrats([n1, n2], "sharpe").map((x) => x.assureur)).toEqual(["A", "B"]);
  });
});
