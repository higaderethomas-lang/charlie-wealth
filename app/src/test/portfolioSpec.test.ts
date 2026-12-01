import { describe, it, expect } from "vitest";
import {
  EMPTY_SPEC,
  construireDansContratHref,
  contractShortLabel,
  contractsFromQuery,
  isSpecActive,
  resolveContractNames,
  resolveInsurerNames,
  sanitizePortfolioSpec,
} from "@/lib/portfolioSpec";

const INSURERS = [{ company: "Generali" }, { company: "Spirica" }, { company: "Cardif Lux Vie" }];
const CONTRACTS = [
  { key: "Generali::Himalia", company: "Generali", contract: "Himalia" },
  { key: "Spirica::Linxea Spirit 2", company: "Spirica", contract: "Linxea Spirit 2" },
  { key: "Cardif Lux Vie::Himalia Lux", company: "Cardif Lux Vie", contract: "Himalia Lux" },
];

describe("sanitizePortfolioSpec — validation dure de la sortie du modèle", () => {
  it("ne retient rien d'une entrée qui n'est pas un objet", () => {
    expect(sanitizePortfolioSpec(null)).toEqual({});
    expect(sanitizePortfolioSpec("portefeuille prudent")).toEqual({});
  });

  it("garde les champs connus et écarte les inconnus", () => {
    const out = sanitizePortfolioSpec({ maxAssets: 6, cheveux: "bruns" });
    expect(out).toEqual({ maxAssets: 6 });
  });

  it("écarte les nombres hors bornes plutôt que de les ramener dedans", () => {
    const out = sanitizePortfolioSpec({ minAssets: 0, maxAssets: 40, maxPerFund: 5, sriMax: 9 });
    expect(out.minAssets).toBeUndefined();
    expect(out.maxAssets).toBeUndefined();
    expect(out.maxPerFund).toBeUndefined();
    expect(out.sriMax).toBeUndefined();
  });

  it("redresse un intervalle de supports donné à l'envers", () => {
    const out = sanitizePortfolioSpec({ minAssets: 8, maxAssets: 5 });
    expect(out.minAssets).toBe(8);
    expect(out.maxAssets).toBe(8);
  });

  it("ne garde que des classes d'actifs connues dans la répartition", () => {
    const out = sanitizePortfolioSpec({
      classTargets: { actions: 60, obligations: 40, licornes: 10, monetaire: 0 },
    });
    expect(out.classTargets).toEqual({ actions: 60, obligations: 40 });
  });

  it("écarte une bande dont les bornes sont incohérentes", () => {
    const out = sanitizePortfolioSpec({
      classBands: { actions: { min: 70, max: 30 }, obligations: { min: 20 } },
    });
    expect(out.classBands).toEqual({ obligations: { min: 20 } });
  });

  it("ne garde que les zones, exclusions et styles du vocabulaire", () => {
    const out = sanitizePortfolioSpec({
      geoTargets: ["europe", "mars"],
      exclusions: ["fossiles", "licornes"],
      managementStyles: ["passif", "quantique"],
    });
    expect(out.geoTargets).toEqual(["europe"]);
    expect(out.exclusions).toEqual(["fossiles"]);
    expect(out.managementStyles).toEqual(["passif"]);
  });

  it("transporte les noms d'assureurs et de contrats tels que cités", () => {
    const out = sanitizePortfolioSpec({ insurers: ["Generali", "  "], contracts: ["Himalia"] });
    expect(out.insurers).toEqual(["Generali"]);
    expect(out.contracts).toEqual(["Himalia"]);
  });

  it("n'accepte les booléens et la méthode que sur des valeurs franches", () => {
    expect(sanitizePortfolioSpec({ preferHedged: "oui", method: "magique", retroTilt: 1 })).toEqual({});
    expect(sanitizePortfolioSpec({ preferHedged: true, method: "hrp", retroTilt: true })).toEqual({
      preferHedged: true,
      method: "hrp",
      retroTilt: true,
    });
  });
});

describe("isSpecActive", () => {
  it("est faux sur des réglages par défaut", () => {
    expect(isSpecActive(EMPTY_SPEC)).toBe(false);
  });
  it("est vrai dès qu'un réglage s'en écarte", () => {
    expect(isSpecActive({ ...EMPTY_SPEC, sriMax: 4 })).toBe(true);
    expect(isSpecActive({ ...EMPTY_SPEC, insurers: ["Generali"] })).toBe(true);
    expect(isSpecActive({ ...EMPTY_SPEC, maxPerFund: 20 })).toBe(true);
  });
});


describe("contractShortLabel", () => {
  it("garde le nom du contrat, sans son assureur", () => {
    expect(contractShortLabel("Generali::Himalia")).toBe("Himalia");
    expect(contractShortLabel("Himalia")).toBe("Himalia");
  });
});

describe("resolveInsurerNames — noms cités vers le référentiel", () => {
  it("rattache un nom exact et un nom approchant", () => {
    expect(resolveInsurerNames(["generali"], INSURERS)).toEqual(["Generali"]);
    expect(resolveInsurerNames(["Cardif"], INSURERS)).toEqual(["Cardif Lux Vie"]);
  });
  it("abandonne un assureur inconnu plutôt que d'en inventer un", () => {
    expect(resolveInsurerNames(["Assurances Dupont"], INSURERS)).toEqual([]);
  });
  it("ne renvoie jamais deux fois le même assureur", () => {
    expect(resolveInsurerNames(["Generali", "generali"], INSURERS)).toEqual(["Generali"]);
  });
});

describe("resolveContractNames — noms cités vers les clés", () => {
  it("rattache un contrat par son nom", () => {
    expect(resolveContractNames(["Himalia"], CONTRACTS, ["Generali"])).toEqual([
      "Generali::Himalia",
    ]);
  });
  it("reste dans le périmètre des assureurs retenus", () => {
    // « Himalia » existe chez deux assureurs : borné à Cardif, on prend le sien.
    expect(resolveContractNames(["Himalia"], CONTRACTS, ["Cardif Lux Vie"])).toEqual([
      "Cardif Lux Vie::Himalia Lux",
    ]);
  });
  it("abandonne un contrat inconnu", () => {
    expect(resolveContractNames(["Contrat Fantôme"], CONTRACTS)).toEqual([]);
  });
});

describe("lien fiche contrat → atelier", () => {
  it("l'adresse écrite par la fiche se relit à l'identique, accents et espaces compris", () => {
    const cle = "Société Générale Assurances::Ebène Capi";
    const href = construireDansContratHref(cle);
    expect(href.startsWith("/portefeuille?")).toBe(true);
    expect(contractsFromQuery(href.split("?")[1])).toEqual([cle]);
  });

  it("ignore ce qui n'est pas une clé Assureur::Contrat et dédoublonne", () => {
    expect(contractsFromQuery("?contracts=A::B;;Himalia;A::B;C::D")).toEqual(["A::B", "C::D"]);
    expect(contractsFromQuery("?q=bonjour")).toEqual([]);
  });
});
