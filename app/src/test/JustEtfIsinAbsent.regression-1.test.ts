import { describe, it, expect } from "vitest";

// Un ISIN inconnu de justETF ne doit pas faire entrer un libellé de page dans le
// relevé du client, présenté comme le nom de son fonds.
//
// justETF ne rend pas une page d'erreur pour un ISIN qu'il ne connaît pas : il
// redirige vers son moteur de recherche, qui répond 200 avec le titre
// « Sélecteur d'ETF et comparaisons d'ETF | justETF ». Un garde qui listerait les
// titres à refuser (« not found », « error », commençant par « justETF ») le
// laisserait passer (cas de l'ISIN XS9999999998).
//
// Le garde ne liste donc pas des titres à refuser : il exige l'ISIN demandé dans le
// titre. Une vraie page profil le porte toujours (« <Nom> | <ticker> | <ISIN> »),
// aucune page de repli ne le porte — la famille entière est fermée, pas ce cas.

import { parseJustEtfName } from "@/lib/externalFund";

const titre = (t: string) => `<html><head><title>${t}</title></head><body></body></html>`;

describe("nom d'ETF lu chez justETF", () => {
  it("lit le nom d'une vraie page profil", () => {
    const html = titre("iShares Core MSCI World UCITS ETF USD (Acc) | EUNL | IE00B4L5Y983");
    expect(parseJustEtfName(html, "IE00B4L5Y983")).toBe(
      "iShares Core MSCI World UCITS ETF USD (Acc)",
    );
  });

  it("refuse le titre du moteur de recherche servi pour un ISIN inconnu", () => {
    const html = titre("Sélecteur d’ETF et comparaisons d’ETF | justETF");
    expect(parseJustEtfName(html, "XS9999999998")).toBeNull();
  });

  it("refuse une page profil qui porte un AUTRE ISIN", () => {
    // Redirection vers un fonds voisin : le nom serait juste, mais pas pour cet
    // ISIN-là. Un mauvais fonds dans un relevé est pire qu'un fonds sans nom.
    const html = titre("Amundi MSCI World UCITS ETF | CW8 | FR0010315770");
    expect(parseJustEtfName(html, "IE00B4L5Y983")).toBeNull();
  });

  it("compare l'ISIN sans tenir compte de la casse", () => {
    const html = titre("iShares Core MSCI World UCITS ETF USD (Acc) | EUNL | IE00B4L5Y983");
    expect(parseJustEtfName(html, "ie00b4l5y983")).toBe(
      "iShares Core MSCI World UCITS ETF USD (Acc)",
    );
  });

  it("garde son comportement d'avant quand aucun ISIN n'est fourni", () => {
    const html = titre("iShares Core MSCI World UCITS ETF USD (Acc) | EUNL | IE00B4L5Y983");
    expect(parseJustEtfName(html)).toBe("iShares Core MSCI World UCITS ETF USD (Acc)");
  });

  it("rend null sans titre du tout", () => {
    expect(parseJustEtfName("<html><body>rien</body></html>", "IE00B4L5Y983")).toBeNull();
  });
});
