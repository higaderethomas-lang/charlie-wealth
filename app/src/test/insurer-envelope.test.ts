import { describe, it, expect } from "vitest";
import {
  typesOf, inEnvelope, realContracts, visibleContracts,
  isInsurerVisible, parseContractKey, type ContractLike,
  retraiteSchemeLabel, sortieModeLabel, deblocageCaseLabel,
} from "@/lib/insurer-envelope";

const c = (over: Partial<ContractLike>): ContractLike => ({
  company: "Suravenir", contract: "Linxea Spirit 2", ...over,
});

describe("typesOf", () => {
  it("retourne les types explicites", () => {
    expect(typesOf(c({ types: ["per", "av"] }))).toEqual(["per", "av"]);
  });
  it("défaut « av » si types absent", () => {
    expect(typesOf(c({ types: undefined }))).toEqual(["av"]);
  });
  it("défaut « av » si types vide", () => {
    expect(typesOf(c({ types: [] }))).toEqual(["av"]);
  });
});

describe("inEnvelope", () => {
  it("vrai quand le type est présent", () => {
    expect(inEnvelope(c({ types: ["av", "per"] }), "per")).toBe(true);
  });
  it("faux quand le type est absent", () => {
    expect(inEnvelope(c({ types: ["capi"] }), "av")).toBe(false);
  });
  it("un contrat sans type compte comme AV", () => {
    expect(inEnvelope(c({ types: undefined }), "av")).toBe(true);
    expect(inEnvelope(c({ types: undefined }), "per")).toBe(false);
  });
});

describe("realContracts", () => {
  it("retire le contrat redondant unique (= nom assureur)", () => {
    const all = [c({ contract: "Suravenir" })];
    expect(realContracts(all, "Suravenir")).toEqual([]);
  });
  it("garde le contrat homonyme s'il n'est pas seul", () => {
    const all = [c({ contract: "Suravenir" }), c({ contract: "Linxea Spirit 2" })];
    expect(realContracts(all, "Suravenir")).toHaveLength(2);
  });
  it("retire les contrats au libellé vide", () => {
    const all = [c({ contract: "" }), c({ contract: "Linxea Avenir 2" })];
    expect(realContracts(all, "Suravenir")).toHaveLength(1);
  });
});

describe("visibleContracts", () => {
  const all = [
    c({ contract: "Linxea Spirit 2", types: ["av", "per"] }),
    c({ contract: "Suravenir Capi", types: ["capi"] }),
    c({ contract: "Suravenir Évolution", types: ["av"], closed: true }),
  ];
  it("filtre sur l'enveloppe active", () => {
    expect(visibleContracts(all, "Suravenir", "av", false).map((x) => x.contract))
      .toEqual(["Linxea Spirit 2", "Suravenir Évolution"]);
    expect(visibleContracts(all, "Suravenir", "capi", false).map((x) => x.contract))
      .toEqual(["Suravenir Capi"]);
  });
  it("masque les contrats fermés quand demandé", () => {
    expect(visibleContracts(all, "Suravenir", "av", true).map((x) => x.contract))
      .toEqual(["Linxea Spirit 2"]);
  });
});

describe("isInsurerVisible", () => {
  it("visible si ≥1 contrat de l'enveloppe", () => {
    const all = [c({ contract: "Suravenir Capi", types: ["capi"] })];
    expect(isInsurerVisible(all, "Suravenir", "capi", false)).toBe(true);
    expect(isInsurerVisible(all, "Suravenir", "av", false)).toBe(false);
  });
  it("AV : visible même sans détail de contrat (cas AV Lux redondant)", () => {
    const all = [c({ contract: "Suravenir" })]; // redondant → 0 contrat réel
    expect(isInsurerVisible(all, "Suravenir", "av", false)).toBe(true);
    expect(isInsurerVisible(all, "Suravenir", "per", false)).toBe(false);
  });
  it("non-AV : pas de repli en-tête seule", () => {
    const all: ContractLike[] = [];
    expect(isInsurerVisible(all, "Spirica", "per", false)).toBe(false);
  });
  it("invisible en AV si l'unique contrat AV est fermé et qu'on masque les fermés", () => {
    const all = [c({ contract: "Vie Plus", types: ["av"], closed: true })];
    expect(isInsurerVisible(all, "Generali", "av", true)).toBe(false);
    expect(isInsurerVisible(all, "Generali", "av", false)).toBe(true);
  });
});

describe("parseContractKey", () => {
  it("décompose « Assureur::Contrat »", () => {
    expect(parseContractKey("Suravenir::Linxea Spirit 2"))
      .toEqual({ company: "Suravenir", contract: "Linxea Spirit 2" });
  });
  it("split sur le PREMIER « :: » (le nom de contrat peut en contenir)", () => {
    expect(parseContractKey("Generali::Contrat :: Edition 2"))
      .toEqual({ company: "Generali", contract: "Contrat :: Edition 2" });
  });
  it("fallback sans « :: » : assureur null, clé = nom de contrat", () => {
    expect(parseContractKey("Linxea Spirit 2"))
      .toEqual({ company: null, contract: "Linxea Spirit 2" });
  });
});

describe("retraiteSchemeLabel", () => {
  it("mappe les schémas connus", () => {
    expect(retraiteSchemeLabel("perin")).toBe("PER individuel");
    expect(retraiteSchemeLabel("pereco")).toBe("PER collectif (PERECO)");
    expect(retraiteSchemeLabel("madelin")).toBe("Contrat Madelin");
    expect(retraiteSchemeLabel("ancien")).toBe("Contrat retraite");
  });
  it("null si schéma absent ou inconnu (pas d'invention)", () => {
    expect(retraiteSchemeLabel(null)).toBeNull();
    expect(retraiteSchemeLabel(undefined)).toBeNull();
    expect(retraiteSchemeLabel("zzz")).toBeNull();
  });
});

describe("sortieModeLabel", () => {
  it("mappe les modes connus", () => {
    expect(sortieModeLabel("capital")).toBe("Capital");
    expect(sortieModeLabel("rente_viagere")).toBe("Rente viagère");
    expect(sortieModeLabel("capital_fractionne")).toBe("Sortie fractionnée");
  });
  it("repli = code brut si inconnu (jamais masqué)", () => {
    expect(sortieModeLabel("autre")).toBe("autre");
  });
});

describe("deblocageCaseLabel", () => {
  it("mappe les cas connus", () => {
    expect(deblocageCaseLabel("acquisition_residence_principale"))
      .toBe("Acquisition de la résidence principale");
    expect(deblocageCaseLabel("invalidite")).toBe("Invalidité (2ᵉ ou 3ᵉ catégorie)");
  });
  it("repli = code brut si inconnu", () => {
    expect(deblocageCaseLabel("xyz")).toBe("xyz");
  });
});

// Le compteur « N contrats » de l'en-tête de la
// fiche compagnie doit refléter le même périmètre que le comparateur (contrats
// réels, filtrés par l'enveloppe active), et non le total brut de la RPC
// get_insurer_comparison. Cas réel AG2R : 244 contrats bruts, 3 en « av ».
describe("compteur contrats en-tête compagnie (périmètre = comparateur)", () => {
  // Reproduit le calcul de la page compagnie : realContracts puis filtre enveloppe.
  const headerCount = (all: ContractLike[], company: string, env: "av" | "capi" | "per" | "pea" | "all") => {
    const real = realContracts(all, company);
    return env === "all" ? real.length : real.filter((x) => inEnvelope(x, env)).length;
  };
  const many: ContractLike[] = [
    c({ company: "AG2R La Mondiale", contract: "LMEP Europartner Luxembourg", types: ["av"] }),
    c({ company: "AG2R La Mondiale", contract: "Life Mobility Evolution (MTP)", types: ["av"] }),
    c({ company: "AG2R La Mondiale", contract: "Life Mobility Evolution", types: ["av"] }),
    c({ company: "AG2R La Mondiale", contract: "Capi Pro 1", types: ["capi"] }),
    c({ company: "AG2R La Mondiale", contract: "PER Entreprise 1", types: ["per"] }),
    c({ company: "AG2R La Mondiale", contract: "PEA Maison", types: ["pea"] }),
  ];
  it("compte les contrats de l'enveloppe active, pas le total brut", () => {
    expect(headerCount(many, "AG2R La Mondiale", "av")).toBe(3);
    expect(headerCount(many, "AG2R La Mondiale", "capi")).toBe(1);
    expect(headerCount(many, "AG2R La Mondiale", "per")).toBe(1);
  });
  it("compte tous les contrats réels quand aucune enveloppe n'est fixée", () => {
    expect(headerCount(many, "AG2R La Mondiale", "all")).toBe(6);
  });
});
