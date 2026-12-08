// @vitest-environment node
// Trois fournisseurs d'IA derrière la même interface. Aucun appel réseau : fetch est simulé.
import { describe, it, expect, vi, afterEach } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import { fournisseurDeCle, modeleCompatible } from "@/lib/ia/fournisseurs";
import { clientCompatible, construireRequete, traduireReponse } from "@/lib/ia/compatible";
import { creerClientIa } from "@/lib/cleIa";
import { verifierCle } from "@/lib/verifierCle";

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.OPENAI_MODEL;
  delete process.env.MISTRAL_MODEL;
});

const reponseJson = (corps: unknown, status = 200) =>
  new Response(JSON.stringify(corps), { status, headers: { "content-type": "application/json" } });

describe("fournisseurDeCle", () => {
  it("reconnaît les trois formes de clé", () => {
    expect(fournisseurDeCle("sk-ant-api03-abc")).toBe("anthropic");
    expect(fournisseurDeCle("sk-proj-abc")).toBe("openai");
    expect(fournisseurDeCle("sk-abc")).toBe("openai");
    expect(fournisseurDeCle("  AbCdEf0123456789AbCdEf0123456789 ")).toBe("mistral");
  });
  it("modèle par défaut, ou celui du .env", () => {
    expect(modeleCompatible("openai")).toBe("gpt-4.1-mini");
    expect(modeleCompatible("mistral")).toBe("mistral-medium-latest");
    process.env.MISTRAL_MODEL = "mistral-small-latest";
    expect(modeleCompatible("mistral")).toBe("mistral-small-latest");
  });
});

describe("creerClientIa", () => {
  it("le client porte le fournisseur de la clé", () => {
    expect(creerClientIa("sk-ant-x").fournisseur).toBe("anthropic");
    expect(creerClientIa("sk-x").fournisseur).toBe("openai");
    expect(creerClientIa("abc").fournisseur).toBe("mistral");
  });
});

describe("construireRequete", () => {
  const params = {
    model: "claude-haiku-4-5",
    max_tokens: 500,
    system: [{ type: "text" as const, text: "Consigne" }],
    messages: [
      {
        role: "user" as const,
        content: [
          { type: "document" as const, source: { type: "base64", media_type: "application/pdf", data: "JVBERg==" } },
          { type: "text" as const, text: "Extrais." },
        ],
      },
    ],
  };

  it("OpenAI : consigne système, PDF joint en fichier, plafond de jetons", async () => {
    const r = await construireRequete("openai", "sk-x", params);
    expect(r.model).toBe("gpt-4.1-mini");
    expect(r.max_completion_tokens).toBe(500);
    const messages = r.messages as { role: string; content: unknown }[];
    expect(messages[0]).toEqual({ role: "system", content: "Consigne" });
    expect(messages[1].content).toEqual([
      { type: "file", file: { filename: "document-1.pdf", file_data: "data:application/pdf;base64,JVBERg==" } },
      { type: "text", text: "Extrais." },
    ]);
  });

  it("Mistral : le PDF passe par la lecture de documents, son texte est joint", async () => {
    const fetchSimule = vi.fn().mockResolvedValue(reponseJson({ pages: [{ markdown: "Page 1" }, { markdown: "Page 2" }] }));
    vi.stubGlobal("fetch", fetchSimule);
    const r = await construireRequete("mistral", "cle", params);
    expect(fetchSimule.mock.calls[0][0]).toBe("https://api.mistral.ai/v1/ocr");
    expect(r.max_tokens).toBe(500);
    const messages = r.messages as { content: { type: string; text: string }[] }[];
    expect(messages[1].content[0].text).toContain("Page 1\n\nPage 2");
  });

  it("outil imposé : fonction imposée chez OpenAI, « any » chez Mistral", async () => {
    const avecOutil = {
      max_tokens: 100,
      messages: [{ role: "user" as const, content: "x" }],
      tools: [{ name: "classer", description: "d", input_schema: { type: "object" } }],
      tool_choice: { type: "tool", name: "classer" },
    };
    const o = await construireRequete("openai", "sk-x", avecOutil);
    expect(o.tools).toEqual([{ type: "function", function: { name: "classer", description: "d", parameters: { type: "object" } } }]);
    expect(o.tool_choice).toEqual({ type: "function", function: { name: "classer" } });
    const m = await construireRequete("mistral", "cle", avecOutil);
    expect(m.tool_choice).toBe("any");
  });

  it("sans consigne système ni outil : rien d'ajouté", async () => {
    const r = await construireRequete("openai", "sk-x", { max_tokens: 10, messages: [{ role: "user", content: "x" }] });
    expect(r.messages).toEqual([{ role: "user", content: "x" }]);
    expect(r.tools).toBeUndefined();
  });
});

describe("traduireReponse", () => {
  it("texte, jetons et motif d'arrêt au format Anthropic", () => {
    const m = traduireReponse({
      model: "gpt-4.1-mini",
      choices: [{ finish_reason: "length", message: { content: "{\"a\":1}" } }],
      usage: { prompt_tokens: 12, completion_tokens: 3 },
    });
    expect(m.content[0]).toMatchObject({ type: "text", text: "{\"a\":1}" });
    expect(m.stop_reason).toBe("max_tokens");
    expect(m.usage).toMatchObject({ input_tokens: 12, output_tokens: 3 });
  });

  it("appel d'outil : arguments relus en objet", () => {
    const m = traduireReponse({
      choices: [{ finish_reason: "tool_calls", message: { tool_calls: [{ id: "c1", function: { name: "classer", arguments: "{\"x\":2}" } }] } }],
    });
    expect(m.content).toEqual([{ type: "tool_use", id: "c1", name: "classer", input: { x: 2 } }]);
    expect(m.stop_reason).toBe("tool_use");
  });

  it("arguments illisibles : pas d'entrée, l'appelant le signale", () => {
    const m = traduireReponse({ choices: [{ message: { tool_calls: [{ function: { name: "c", arguments: "{oups" } }] } }] });
    expect((m.content[0] as { input?: unknown }).input).toBeUndefined();
  });

  it("refus du modèle : motif « refusal »", () => {
    expect(traduireReponse({ choices: [{ finish_reason: "stop", message: { content: null, refusal: "non" } }] }).stop_reason).toBe("refusal");
  });
});

describe("clientCompatible", () => {
  it("une erreur HTTP devient une Anthropic.APIError avec son statut", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reponseJson({ error: { message: "Invalid key" } }, 401)));
    const e = await clientCompatible("openai", "sk-x")
      .messages.create({ max_tokens: 1, messages: [{ role: "user", content: "x" }] })
      .catch((x: unknown) => x);
    expect(e).toBeInstanceOf(Anthropic.APIError);
    expect((e as { status?: number }).status).toBe(401);
  });

  it("réponse réussie : envoyée avec la clé, rendue au format Anthropic", async () => {
    const fetchSimule = vi.fn().mockResolvedValue(reponseJson({ choices: [{ finish_reason: "stop", message: { content: "ok" } }] }));
    vi.stubGlobal("fetch", fetchSimule);
    const m = await clientCompatible("mistral", "cle").messages.create({ max_tokens: 1, messages: [{ role: "user", content: "x" }] });
    expect(fetchSimule.mock.calls[0][0]).toBe("https://api.mistral.ai/v1/chat/completions");
    expect(fetchSimule.mock.calls[0][1].headers.Authorization).toBe("Bearer cle");
    expect(m.content[0]).toMatchObject({ type: "text", text: "ok" });
  });
});

describe("verifierCle", () => {
  it("OpenAI et Mistral : liste des modèles chez le bon fournisseur", async () => {
    const fetchSimule = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchSimule);
    expect(await verifierCle("sk-x")).toBe(true);
    expect(fetchSimule.mock.calls[0][0]).toBe("https://api.openai.com/v1/models");
    expect(await verifierCle("cle-mistral")).toBe(true);
    expect(fetchSimule.mock.calls[1][0]).toBe("https://api.mistral.ai/v1/models");
  });
  it("401 : refusée ; 500 : on ne conclut pas", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 401 })));
    expect(await verifierCle("sk-x")).toBe(false);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 500 })));
    await expect(verifierCle("cle")).rejects.toThrow();
  });
});
