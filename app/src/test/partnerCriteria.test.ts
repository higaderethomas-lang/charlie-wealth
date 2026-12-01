import { describe, it, expect } from "vitest";
import {
  readPartnerQuestion, readEntite, readUnivers, libelleQuestion,
  CRITERES, critereParCle, universParCle, lireNombre,
} from "@/lib/partnerCriteria";

describe("readEntite", () => {
  it("retient la première entité nommée : c'est elle qui gouverne", () => {
    expect(readEntite("quel assureur a le plus de contrats")?.entite).toBe("assureur");
    expect(readEntite("les contrats les moins chers")?.entite).toBe("contrat");
    expect(readEntite("les frais les plus bas")).toBeNull();
  });

  it("distingue le singulier du pluriel", () => {
    expect(readEntite("le contrat le moins cher")?.pluriel).toBe(false);
    expect(readEntite("les contrats les moins chers")?.pluriel).toBe(true);
  });
});

describe("readUnivers", () => {
  it("reconnaît les familles de supports, motif le plus long d'abord", () => {
    expect(readUnivers("un contrat avec beaucoup d'ETF")?.cle).toBe("etf");
    expect(readUnivers("des trackers")?.cle).toBe("etf");
    expect(readUnivers("de la pierre papier")?.cle).toBe("scpi");
    expect(readUnivers("des produits structurés")?.cle).toBe("structure");
    expect(readUnivers("du private equity")?.cle).toBe("private_equity");
    expect(readUnivers("un bon contrat")).toBeNull();
  });
});

describe("readPartnerQuestion", () => {
  it("répond à la question qui a ouvert le chantier", () => {
    const q = readPartnerQuestion("le meilleur contrat pour avoir des ETF");
    expect(q).not.toBeNull();
    expect(q!.critere.cle).toBe("supports");
    expect(q!.univers?.cle).toBe("etf");
    expect(q!.sens).toBe("max");
    expect(q!.plusieurs).toBe(false);
  });

  it("classe les contrats par coût quand la phrase parle de frais sans en nommer un", () => {
    const q = readPartnerQuestion("quel est le contrat avec les frais les plus bas");
    expect(q!.critere.cle).toBe("cout_total");
    expect(q!.sens).toBe("min");
  });

  it("préfère le frais nommé au coût total : le motif le plus long gagne", () => {
    expect(readPartnerQuestion("le contrat avec les frais de gestion les plus bas")!.critere.cle)
      .toBe("frais_gestion");
    expect(readPartnerQuestion("le contrat avec les frais d'entrée les plus élevés")!.critere.cle)
      .toBe("frais_entree");
  });

  it("classe les assureurs quand c'est l'assureur qui est nommé", () => {
    const contrats = readPartnerQuestion("quel est l'assureur avec le plus de contrats");
    expect(contrats!.critere.cle).toBe("nb_contrats");
    expect(contrats!.sens).toBe("max");

    const supports = readPartnerQuestion("quel assureur propose le plus de supports référencés");
    expect(supports!.critere.cle).toBe("supports_assureur");

    const solva = readPartnerQuestion("l'assureur le plus solide");
    expect(solva!.critere.cle).toBe("solvabilite");
    expect(solva!.sens).toBe("max");
  });

  it("🛑 le mot qui a nommé l'entité ne sert pas aussi de critère", () => {
    // Sans la consommation du mot d'entité, « contrats » classait par NOMBRE DE
    // CONTRATS une demande qui parle du prix des contrats.
    const q = readPartnerQuestion("les contrats les moins chers");
    expect(q!.critere.cle).toBe("cout_total");
    expect(q!.sens).toBe("min");
    expect(q!.plusieurs).toBe(true);
  });

  it("prend le sens naturel du critère quand la phrase dit seulement « le meilleur »", () => {
    expect(readPartnerQuestion("le contrat avec le meilleur taux de fonds euros")!.sens).toBe("max");
    expect(readPartnerQuestion("le contrat avec les meilleurs frais")!.sens).toBe("min");
  });

  it("inverse le sens naturel quand on demande le pire", () => {
    expect(readPartnerQuestion("le pire contrat en frais")!.sens).toBe("max");
    expect(readPartnerQuestion("le contrat au pire taux de fonds euros")!.sens).toBe("min");
  });

  it("n'invente pas de question là où il n'y en a pas", () => {
    expect(readPartnerQuestion("les contrats de Spirica")).toBeNull();
    expect(readPartnerQuestion("Sérénipierre")).toBeNull();
    expect(readPartnerQuestion("un contrat avec plus de 500 fonds")).toBeNull();
  });

  it("n'applique la famille de supports qu'aux comptages", () => {
    // On ne sait pas isoler le coût des seuls ETF : on classe sur le contrat
    // entier plutôt que d'annoncer un chiffre qu'on ne calcule pas.
    const q = readPartnerQuestion("le contrat le moins cher pour des ETF");
    expect(q!.critere.cle).toBe("cout_total");
    expect(q!.univers).toBeNull();
  });
});

describe("registre", () => {
  it("expose des clés uniques et retrouvables", () => {
    const cles = CRITERES.map((c) => c.cle);
    expect(new Set(cles).size).toBe(cles.length);
    expect(critereParCle("cout_total")?.entite).toBe("contrat");
    expect(critereParCle("inconnu")).toBeNull();
    expect(universParCle("etf")?.libelle).toBe("ETF");
    expect(universParCle("inconnu")).toBeNull();
  });

  it("écrit le classement en français, dans les deux sens", () => {
    expect(libelleQuestion({ critere: critereParCle("cout_total")!, sens: "min" }))
      .toBe("le coût total le plus bas");
    expect(libelleQuestion({ critere: critereParCle("supports")!, sens: "max", univers: universParCle("etf") }))
      .toBe("le plus de supports ETF");
  });
});

describe("lireNombre", () => {
  it("🛑 lit le nombre par la grammaire, pas par le modèle", () => {
    // Le modèle rendait `plusieurs: true` sur cette phrase au singulier, et la
    // demande ouvrait le comparateur au lieu de la fiche du gagnant.
    expect(lireNombre("quel contrat coûtera le moins à mon client")).toBe(false);
    expect(lireNombre("les contrats les moins chers")).toBe(true);
    expect(lireNombre("quels sont les assureurs les plus solides")).toBe(true);
    expect(lireNombre("l'assureur le plus solide")).toBe(false);
  });
});
