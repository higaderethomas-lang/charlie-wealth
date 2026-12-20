import { describe, it, expect, vi } from "vitest";
import { detecterColonneIsin, extraireIsins, isinDeCellule } from "@/lib/gamme/listeIsin";
import { designerColonneIsin, type ClientMessages } from "@/lib/depot/ia";
import { fakeIsin } from "@/test/fixtures/fakeFunds";
import type { Tableau } from "@/lib/depot/lecture";

const A = fakeIsin("FR", 930001);
const B = fakeIsin("LU", 930002);
const C = fakeIsin("IE", 930003);
// Clé de contrôle volontairement fausse.
const FAUX = A.slice(0, 11) + String((Number(A[11]) + 1) % 10);

describe("isinDeCellule", () => {
  it("normalise la casse et les espaces", () => {
    expect(isinDeCellule(`  ${A.toLowerCase()} `)).toBe(A);
  });
  it("trouve l'ISIN dans une cellule qui porte autre chose", () => {
    expect(isinDeCellule(`${A} EUR`)).toBe(A);
  });
  it("refuse une clé de contrôle fausse", () => {
    expect(isinDeCellule(FAUX)).toBeNull();
  });
});

describe("detecterColonneIsin", () => {
  it("reconnaît la colonne quel que soit son en-tête", () => {
    const t: Tableau = { entetes: ["Nom", "Code"], lignes: [["Fonds A", A], ["Fonds B", B], ["Fonds C", C]] };
    expect(detecterColonneIsin(t)).toBe(1);
  });
  it("ne retient pas une colonne à moitié faite d'ISIN", () => {
    const t: Tableau = { entetes: ["Code"], lignes: [[A], ["x"], [B], ["y"]] };
    expect(detecterColonneIsin(t)).toBeNull();
  });
});

describe("extraireIsins", () => {
  it("dédoublonne, saute les vides et compte les cellules ignorées", () => {
    const t: Tableau = { entetes: ["Code"], lignes: [[A], [""], [A.toLowerCase()], [B], ["Total"], [FAUX]] };
    expect(extraireIsins(t, 0)).toEqual({ isins: [A, B], ignorees: 2 });
  });
});

describe("designerColonneIsin", () => {
  function client(input: unknown) {
    const create = vi.fn(async (_p: unknown, _o?: { signal?: AbortSignal }) => ({ content: [{ type: "tool_use", input }] }));
    return { c: { messages: { create } } as ClientMessages, create };
  }
  const t: Tableau = {
    entetes: ["Libellé", "Référence"],
    lignes: Array.from({ length: 8 }, (_, i) => [`Ligne ${i}`, `R${i}`]),
  };
  it("rend l'index désigné et n'envoie que 5 lignes", async () => {
    const { c, create } = client({ colonne: 1 });
    expect(await designerColonneIsin(t, c)).toBe(1);
    const texte = JSON.stringify((create.mock.calls[0][0] as { messages: unknown }).messages);
    expect(texte).toContain("Ligne 4");
    expect(texte).not.toContain("Ligne 5");
  });
  it("rend null quand l'IA ne trouve pas de colonne", async () => {
    expect(await designerColonneIsin(t, client({ colonne: null }).c)).toBeNull();
  });
  it("refuse un index hors du tableau", async () => {
    await expect(designerColonneIsin(t, client({ colonne: 7 }).c)).rejects.toMatchObject({ code: "reponse_invalide" });
  });
});
