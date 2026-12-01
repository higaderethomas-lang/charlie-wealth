import { describe, it, expect } from "vitest";
import { couverteSelonLeNom, couvertureDeChange } from "@/lib/couvertureChange";

// La colonne `hedged` n'est pas fiable : elle peut porter true sans aucune source
// (la grande majorité de ses `true` n'ont aucun marqueur de couverture dans leur
// nom). Carmignac Patrimoine A EUR Acc (FR0010135103), par exemple, n'est pas
// couverte. Seul le nom de la part fait foi.

describe("Couverture de change : le nom de la part fait foi", () => {
  it("Carmignac Patrimoine A EUR Acc n'est pas affichée « Couvert »", () => {
    expect(couvertureDeChange("Carmignac Patrimoine A EUR Acc")).toBeNull();
    expect(couvertureDeChange("HSBC FRENCH GOVERNMENT BONDS")).toBeNull();
  });

  it("une part qui se déclare couverte l'est", () => {
    for (const nom of [
      "Carmignac Patrimoine E USD Acc Hdg",
      "iShares Core S&P 500 UCITS ETF EUR Hedged (Acc)",
      "Amundi MSCI World UCITS ETF - EUR (H)",
      "Comgest Growth Japan EUR H Acc",
      "DNCA Invest Alpha Bonds H EUR",
    ]) {
      expect(couverteSelonLeNom(nom), nom).toBe(true);
      expect(couvertureDeChange(nom), nom).toBe(true);
    }
  });

  it("« Hedge Fund » ou une couverture de TAUX ne sont pas une couverture de change", () => {
    expect(couverteSelonLeNom("BlackRock Strategic Equity Hedge Fund Limited")).toBe(false);
    expect(couverteSelonLeNom("iShares Euro Government Bond Interest Rate Hedged UCITS ETF")).toBe(false);
    expect(couverteSelonLeNom("")).toBe(false);
    expect(couverteSelonLeNom(null)).toBe(false);
  });
});
