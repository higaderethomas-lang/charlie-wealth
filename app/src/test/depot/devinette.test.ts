import { describe, it, expect } from "vitest";
import { champsManquants, devinerCorrespondance, normaliser, periode, uniteDevinee } from "@/lib/depot/devinette";
import { validerCorrespondance } from "@/lib/depot/correspondance";
import { convertir } from "@/lib/depot/conversion";
import { isinDemo } from "@/lib/demo/fondsDemo";

const champ = (c: ReturnType<typeof devinerCorrespondance>, ch: string) => c.lignes.find((l) => l.champ === ch);

describe("lecture d'un format inconnu sans IA", () => {
  it("normaliser et périodes", () => {
    expect(normaliser("Société de gestion (SdG)")).toBe("societe de gestion sdg");
    expect(periode("perf 1 an")).toBe(1);
    expect(periode("return 3y annualized")).toBe(3);
    expect(periode("performance 5 ans")).toBe(5);
    expect(periode("perf ytd")).toBeNull();
  });

  it("export français type plateforme d'assureur", () => {
    const t = {
      entetes: ["Libellé", "Code ISIN", "Société de gestion", "Devise", "Catégorie", "SRRI", "SRI", "Frais courants",
        "Frais d'entrée", "Perf. 1 an", "Perf. 3 ans annualisée", "Volatilité 3 ans", "Perte max 3 ans", "Sharpe 3 ans",
        "Encours", "Éligible PEA", "PEA-PME", "Article SFDR", "Date de création", "Date de valorisation"],
      lignes: [[`Fonds A`, isinDemo(1), "Gestion A", "EUR", "Actions Europe", "5", "4", "1,50", "2", "12,3", "6,1", "15,2", "-20", "0,8",
        "120 000 000", "Oui", "Non", "8", "01/02/2010", "30/09/2026"]],
    };
    const c = devinerCorrespondance(t);
    expect(c.origine).toBe("manuelle");
    expect(champ(c, "name")?.colonne).toBe("Libellé");
    expect(champ(c, "isin")?.colonne).toBe("Code ISIN");
    expect(champ(c, "srri")?.colonne).toBe("SRRI");
    expect(champ(c, "sri")?.colonne).toBe("SRI");
    expect(champ(c, "ongoing_charges")).toMatchObject({ colonne: "Frais courants", source: "pourcent" });
    expect(champ(c, "performance_3y")).toMatchObject({ forme: "annualisee", source: "pourcent" });
    expect(champ(c, "volatility_3y")?.colonne).toBe("Volatilité 3 ans");
    expect(champ(c, "max_drawdown_3y")?.colonne).toBe("Perte max 3 ans");
    expect(champ(c, "pea_pme_eligible")?.colonne).toBe("PEA-PME");
    expect(champ(c, "pea_eligible")?.colonne).toBe("Éligible PEA");
    expect(champ(c, "inception_date")?.colonne).toBe("Date de création");
    expect(c.dateDonnees?.colonne).toBe("Date de valorisation");
    // La proposition passe la validation et se convertit dans les unités de la base.
    validerCorrespondance(c, t.entetes);
    const f = convertir(t, c).fonds[0]!;
    expect(f).toMatchObject({ ongoing_charges: 0.015, performance_1y: 12.3, sri: 4, srri: 5, pea_eligible: true });
  });

  it("export anglais en fractions", () => {
    const t = {
      entetes: ["Fund Name", "ISIN", "TER", "1Y Return", "3Y Volatility", "Morningstar Rating"],
      lignes: [["Fund B", isinDemo(2), "0.0035", "0.071", "0.12", "4"], ["Fund C", isinDemo(3), "0.009", "-0.02", "0.08", "3"]],
    };
    const c = devinerCorrespondance(t);
    expect(champ(c, "ter")?.source).toBe("fraction");
    expect(champ(c, "performance_1y")?.source).toBe("fraction");
    expect(convertir(t, c).fonds[0]).toMatchObject({ ter: 0.0035, performance_1y: 7.1, volatility_3y: 12, morningstar_rating: 4 });
  });

  it("en-têtes muets : ISIN et nom trouvés à leur contenu", () => {
    const t = {
      entetes: ["Col1", "Col2", "Col3"],
      lignes: [[isinDemo(4), "Fonds Patrimoine", "1,2"], [isinDemo(5), "Fonds Rendement", "0,8"]],
    };
    const c = devinerCorrespondance(t);
    expect(champ(c, "isin")?.colonne).toBe("Col1");
    expect(champ(c, "name")?.colonne).toBe("Col2");
    expect(champsManquants(c)).toEqual([]);
  });

  it("rien de reconnaissable : ISIN et nom manquants", () => {
    const c = devinerCorrespondance({ entetes: ["a", "b"], lignes: [["1", "2"]] });
    expect(champsManquants(c)).toEqual(["isin", "name"]);
  });

  it("unité : « % » ou valeurs grandes : pourcentage ; petites : fraction", () => {
    expect(uniteDevinee(["0,5%"], true)).toBe("pourcent");
    expect(uniteDevinee(["1,2", "0,9"], true)).toBe("pourcent");
    expect(uniteDevinee(["0.012", "0.009"], true)).toBe("fraction");
    expect(uniteDevinee(["12", "-3"], false)).toBe("pourcent");
    expect(uniteDevinee(["0.12", "-0.03"], false)).toBe("fraction");
    expect(uniteDevinee([], false)).toBe("pourcent");
  });
});
