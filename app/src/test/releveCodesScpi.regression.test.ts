import { describe, it, expect } from "vitest";
import {
  extractPositions, extractUnverifiedCodes, isValidIsin, sanitizeAiNamed,
  sanitizeAiPositions, unrecognizedCodedLines,
} from "@/lib/releve";

// Une majorité des SCPI du catalogue sont enregistrées sous un code au format ISIN
// dont la clé de contrôle est fausse (`SCPI00003809`, et `FR0013251598` pour Corum
// Origin). La ligne de relevé qui le porte ne doit pas être écartée par le parseur
// sans rien dire : ni position, ni rattachement par le nom (la passe par nom saute
// toute ligne à code), ni signalement.

const RELEVE = [
  "Support                         Code            Valorisation",
  "Corum Origin                    FR0013251598    12 345,67",
  "SCPI Inconnue Rendement         SCPI99999999    4 000,00",
  "Comgest Monde                   FR0000284689    8 000,00",
].join("\n");

const CONNUS = new Set(["FR0013251598"]);
const accept = (c: string) => isValidIsin(c) || CONNUS.has(c);

describe("Relevé : codes SCPI à clé ISIN invalide", () => {
  it("les deux codes SCPI ont bien une clé fausse (prémisse du test)", () => {
    expect(isValidIsin("FR0013251598")).toBe(false);
    expect(isValidIsin("SCPI99999999")).toBe(false);
    expect(isValidIsin("FR0000284689")).toBe(true);
  });

  it("avant : la ligne Corum Origin était perdue", () => {
    const isins = extractPositions(RELEVE).map((p) => p.isin);
    expect(isins).toEqual(["FR0000284689"]);
  });

  it("repère les lignes à code de clé fausse, avec libellé et montant", () => {
    const c = extractUnverifiedCodes(RELEVE);
    expect(c.map((p) => p.isin).sort()).toEqual(["FR0013251598", "SCPI99999999"]);
    const corum = c.find((p) => p.isin === "FR0013251598");
    expect(corum?.label).toBe("Corum Origin");
    expect(corum?.amount).toBe(12345.67);
  });

  it("reconnaît un code connu en base malgré sa clé fausse", () => {
    const pos = extractPositions(RELEVE, accept);
    expect(pos.map((p) => p.isin).sort()).toEqual(["FR0000284689", "FR0013251598"]);
    expect(pos.find((p) => p.isin === "FR0013251598")?.amount).toBe(12345.67);
  });

  it("signale la ligne à code inconnu au lieu de la perdre", () => {
    const signalees = unrecognizedCodedLines(extractUnverifiedCodes(RELEVE), CONNUS);
    expect(signalees).toEqual([{ isin: "SCPI99999999", label: "SCPI Inconnue Rendement", amount: 4000 }]);
  });

  it("ne signale pas un code sans montant (n° de contrat, d'adhérent)", () => {
    const c = extractUnverifiedCodes("Contrat n° AB1234567890");
    expect(unrecognizedCodedLines(c, new Set())).toEqual([]);
  });

  it("une ligne qui porte déjà un vrai ISIN n'engendre pas de seconde position", () => {
    const c = extractUnverifiedCodes("Comgest Monde  FR0000284689  AB1234567890  8 000,00");
    expect(c).toEqual([]);
  });

  it("la lecture IA reconnaît aussi un code connu à clé fausse", () => {
    const raw = [{ isin: "FR0013251598", label: "Corum Origin", amount: 12345.67 }];
    expect(sanitizeAiPositions(raw).length).toBe(0);
    expect(sanitizeAiPositions(raw, accept).map((p) => p.isin)).toEqual(["FR0013251598"]);
    // …et ne la recompte pas en ligne « par nom ».
    expect(sanitizeAiNamed(raw, accept)).toEqual([]);
  });
});
