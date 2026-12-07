import { describe, it, expect, vi, afterEach } from "vitest";
import { proposerCorrespondance, classerCategories, ErreurIa, type ClientMessages } from "@/lib/depot/ia";
import { fakeIsin } from "../fixtures/fakeFunds";

const entetes = ["Code", "Libellé", "Perf 1Y %", "Frais"];
const tableau = {
  entetes,
  lignes: Array.from({ length: 50 }, (_, i) => [fakeIsin("FR", i + 1), `Fonds ${i}`, "12,5", "0,0150"]),
};

const bonne = {
  origine: "quantalys",
  lignes: [
    { champ: "isin", colonne: "Code", source: "texte" },
    { champ: "name", colonne: "Libellé", source: "texte" },
    { champ: "performance_1y", colonne: "Perf 1Y %", source: "pourcent" },
    { champ: "ongoing_charges", colonne: "Frais", source: "fraction" },
  ],
};

function client(input: unknown, type = "tool_use") {
  const create = vi.fn(async (_p: unknown, _o?: { signal?: AbortSignal }) => ({ content: [{ type, input }] }));
  return { c: { messages: { create } } as ClientMessages, create };
}

afterEach(() => vi.useRealTimers());

describe("proposerCorrespondance", () => {
  it("renvoie la correspondance, origine forcée à ia, et n'envoie que 10 lignes", async () => {
    const { c, create } = client(bonne);
    const r = await proposerCorrespondance(tableau, c);
    expect(r.origine).toBe("ia");
    expect(r.lignes).toHaveLength(4);
    const p = create.mock.calls[0][0] as { max_tokens: number; tool_choice: { type: string }; messages: Array<{ content: string }> };
    expect(p.max_tokens).toBe(4000);
    expect(p.tool_choice.type).toBe("tool");
    const texte = JSON.stringify(p.messages);
    expect(texte).toContain(fakeIsin("FR", 10));
    expect(texte).not.toContain(fakeIsin("FR", 11));
    expect(create.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("colonne inexistante : reponse_invalide", async () => {
    const mauvaise = { ...bonne, lignes: [...bonne.lignes, { champ: "ter", colonne: "Fantome", source: "fraction" }] };
    await expect(proposerCorrespondance(tableau, client(mauvaise).c)).rejects.toMatchObject({ code: "reponse_invalide" });
  });

  it("pas de bloc tool_use : reponse_invalide", async () => {
    await expect(proposerCorrespondance(tableau, client(bonne, "text").c)).rejects.toMatchObject({ code: "reponse_invalide" });
  });

  it("erreur d'API : refus_api avec cause", async () => {
    const c = { messages: { create: async () => { throw new Error("401"); } } } as ClientMessages;
    const e = await proposerCorrespondance(tableau, c).catch((x) => x);
    expect(e).toBeInstanceOf(ErreurIa);
    expect(e.code).toBe("refus_api");
    expect((e.cause as Error).message).toBe("401");
  });

  it("client muet : delai à 60 s", async () => {
    vi.useFakeTimers();
    const c = { messages: { create: () => new Promise(() => {}) } } as ClientMessages;
    const p = proposerCorrespondance(tableau, c).catch((x) => x);
    await vi.advanceTimersByTimeAsync(60_000);
    const e = await p;
    expect(e).toBeInstanceOf(ErreurIa);
    expect(e.code).toBe("delai");
  });
});

describe("classerCategories", () => {
  it("garde les valeurs de l'enum et écarte les autres", async () => {
    const { c, create } = client({
      classements: [
        { categorie: "Act. USA", asset_class_broad: "action", region_normalized: "usa", category_normalized: "Actions USA" },
        { categorie: "Truc", asset_class_broad: "licorne", region_normalized: "mars", category_normalized: "Obligations" },
      ],
    });
    const r = await classerCategories(["Act. USA", "Truc", "Truc", "", "  "], c);
    expect(r["Act. USA"]).toEqual({ asset_class_broad: "action", region_normalized: "usa", category_normalized: "Actions USA" });
    expect(r["Truc"]).toEqual({ category_normalized: "Obligations" });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("entrée vide : aucun appel", async () => {
    const { c, create } = client({});
    expect(await classerCategories(["", " "], c)).toEqual({});
    expect(create).not.toHaveBeenCalled();
  });

  it("plus de 500 catégories : plusieurs appels", async () => {
    const { c, create } = client({ classements: [] });
    await classerCategories(Array.from({ length: 1001 }, (_, i) => `Cat ${i}`), c);
    expect(create).toHaveBeenCalledTimes(3);
  });
});
