import { describe, it, expect } from "vitest";
import { readSuperlatif, demandeLePire } from "@/lib/askSuperlatif";

describe("readSuperlatif", () => {
  it("lit le sens comme le produit de la direction et de l'adjectif", () => {
    expect(readSuperlatif("les frais les plus bas")?.sens).toBe("min");
    expect(readSuperlatif("le contrat le moins cher")?.sens).toBe("min");
    expect(readSuperlatif("le taux le plus élevé")?.sens).toBe("max");
    expect(readSuperlatif("les frais les plus chers")?.sens).toBe("max");
    expect(readSuperlatif("le rendement le plus faible")?.sens).toBe("min");
  });

  it("se contente de la direction quand aucun adjectif ne l'oriente", () => {
    expect(readSuperlatif("l'assureur avec le plus de contrats")?.sens).toBe("max");
    expect(readSuperlatif("le contrat avec le moins de frais")?.sens).toBe("min");
    expect(readSuperlatif("le maximum de supports")?.sens).toBe("max");
  });

  it("laisse « meilleur » et « pire » au critère : seuls, ils ne disent aucun sens", () => {
    expect(readSuperlatif("le meilleur contrat pour avoir des ETF")?.sens).toBeNull();
    expect(readSuperlatif("le pire contrat du marché")?.sens).toBeNull();
    expect(demandeLePire("le pire contrat du marché")).toBe(true);
    expect(demandeLePire("le meilleur contrat")).toBe(false);
  });

  it("distingue le pluriel demandé du singulier", () => {
    expect(readSuperlatif("quels sont les contrats les moins chers")?.plusieurs).toBe(true);
    expect(readSuperlatif("le top 5 des contrats les moins chers")?.plusieurs).toBe(true);
    expect(readSuperlatif("les 3 premiers contrats les moins chers")?.plusieurs).toBe(true);
    // Un compte seul ne demande rien : sans superlatif, il n'y a pas de question
    // à calculer — c'est le domaine qui verra un éventuel filtre.
    expect(readSuperlatif("les 3 premiers par frais")).toBeNull();
    expect(readSuperlatif("le contrat le moins cher")?.plusieurs).toBe(false);
  });

  // 🛑 Régression : la borne ne se lit que devant une QUANTITÉ. « Au plus long
  // historique » et « au plus haut rendement » sont des superlatifs ordinaires,
  // que la garde des bornes décapitait — la phrase cessait alors de classer.
  it("« au plus » ne borne que devant un chiffre", () => {
    expect(readSuperlatif("les fonds au plus long historique")?.sens).toBe("max");
    expect(readSuperlatif("le contrat au plus haut rendement")?.sens).toBe("max");
    expect(readSuperlatif("au moins 100 000 € de versement")).toBeNull();
    expect(readSuperlatif("un contrat avec au plus 3 % de frais")).toBeNull();
  });

  it("ne classe pas ce qui compare : « plus de 500 fonds » est une borne", () => {
    expect(readSuperlatif("un contrat avec plus de 500 fonds")).toBeNull();
    expect(readSuperlatif("au moins 100 000 € de versement")).toBeNull();
    // La borne ne mange pas le superlatif qui l'accompagne.
    expect(readSuperlatif("le moins cher des contrats à plus de 500 fonds")?.sens).toBe("min");
  });

  it("ne tranche pas ce qu'une négation refuse de désigner", () => {
    expect(readSuperlatif("pas le plus cher")).toBeNull();
    expect(readSuperlatif("sans les plus chers")).toBeNull();
  });

  it("ne tranche pas quand deux directions opposées cohabitent", () => {
    expect(readSuperlatif("le contrat qui coûte le moins avec le plus de supports")).toBeNull();
  });

  it("rend null sur une phrase sans superlatif", () => {
    expect(readSuperlatif("les contrats de Spirica")).toBeNull();
    expect(readSuperlatif("")).toBeNull();
  });
});
