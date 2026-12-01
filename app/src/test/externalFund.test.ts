import { describe, it, expect } from "vitest";
import { parseGecoShareId, parseGecoCompartment, parseJustEtfName } from "@/lib/externalFund";

// Parseurs PURS de la récupération d'identité externe (0 token) : on teste le
// décodage des payloads réels (GECO part→compartiment, <title> justETF) sans
// toucher au réseau. Le chemin GECO EXACT est shareByCmpCodeParPrincp → cmpId →
// compartment/{cmpId} (globalFilter renverrait un mauvais fonds).

describe("parseGecoShareId (part → cmpId)", () => {
  it("extrait le cmpId de la réponse de la part", () => {
    expect(parseGecoShareId({ cmpId: "c30697", cmpNom: null })).toBe("c30697");
  });
  it("null quand cmpId absent / réponse vide", () => {
    expect(parseGecoShareId({})).toBeNull();
    expect(parseGecoShareId(null)).toBeNull();
  });
});

describe("parseGecoCompartment (compartiment → identité)", () => {
  it("lit le nom (cmpNom) et la société de gestion (gestionnaire)", () => {
    const out = parseGecoCompartment(
      { cmpNom: "Amundi MSCI World Swap II UCITS ETF", gestionnaire: "AMUNDI ASSET MANAGEMENT", cmpClssFndAmfLib: "Actions internationales" },
      "FR0010315770",
    );
    expect(out?.name).toBe("Amundi MSCI World Swap II UCITS ETF");
    expect(out?.source).toBe("amf-geco");
    expect(out?.productType).toBe("opcvm");
    expect(out?.managementCompany).toBe("AMUNDI ASSET MANAGEMENT");
    expect(out?.isin).toBe("FR0010315770");
  });
  it("rabat sur societeGestion et null si nom absent", () => {
    expect(parseGecoCompartment({ cmpNom: "Fonds X", societeGestion: "AXA IM" }, "FR0000295230")?.managementCompany).toBe("AXA IM");
    expect(parseGecoCompartment({ gestionnaire: "X" }, "FR0000295230")).toBeNull();
    expect(parseGecoCompartment(null, "FR0000295230")).toBeNull();
  });
});

describe("parseJustEtfName (ETF, <title> profil)", () => {
  it("extrait le nom avant le premier séparateur du titre", () => {
    const html = "<html><head><title>iShares Core MSCI World UCITS ETF USD (Acc) | EUNL | IE00B4L5Y983</title></head></html>";
    expect(parseJustEtfName(html)).toBe("iShares Core MSCI World UCITS ETF USD (Acc)");
  });
  it("décode les entités et purge la mention justETF", () => {
    expect(parseJustEtfName("<title>Amundi S&amp;P 500 UCITS ETF - justETF</title>"))
      .toBe("Amundi S&P 500 UCITS ETF");
  });
  it("null sur un titre générique / page d'erreur / sans title", () => {
    expect(parseJustEtfName("<title>justETF – Le guide des ETF</title>")).toBeNull();
    expect(parseJustEtfName("<title>Page introuvable</title>")).toBeNull();
    expect(parseJustEtfName("<html><body>no title</body></html>")).toBeNull();
  });
});
