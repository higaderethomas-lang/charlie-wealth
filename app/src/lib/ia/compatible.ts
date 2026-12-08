// Client OpenAI ou Mistral qui parle comme le SDK Anthropic. Les écrans de l'outil
// appellent tous `messages.create` au format Anthropic et lisent une réponse au
// format Anthropic : on traduit à l'aller et au retour, sans toucher aux appelants.
//
// Ce qui est traduit (tout ce que le code utilise, rien de plus) : consigne
// système, texte, PDF en base64, images en base64, un outil imposé (réponse
// structurée), nombre de jetons, motif d'arrêt, erreurs HTTP.
//
// Les PDF : OpenAI les lit directement. Mistral ne les lit pas dans une
// conversation : on les passe d'abord par sa lecture de documents (OCR), puis on
// joint le texte obtenu.

import Anthropic from "@anthropic-ai/sdk";
import { modeleCompatible, URL_API, type Fournisseur } from "./fournisseurs";

type Compatible = Exclude<Fournisseur, "anthropic">;

type BlocEntree =
  | { type: "text"; text: string }
  | { type: "document"; source: { type: string; media_type?: string; data: string } }
  | { type: "image"; source: { type: string; media_type?: string; data: string } };

type ParamsAnthropic = {
  model?: string;
  max_tokens: number;
  system?: string | { type: "text"; text: string }[];
  messages: { role: "user" | "assistant"; content: string | BlocEntree[] }[];
  tools?: { name: string; description?: string; input_schema: unknown }[];
  tool_choice?: { type: string; name?: string };
};

type Partie =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } | string }
  | { type: "file"; file: { filename: string; file_data: string } };

type ReponseChat = {
  model?: string;
  choices?: {
    finish_reason?: string;
    message?: {
      content?: string | { type: string; text?: string }[] | null;
      refusal?: string | null;
      tool_calls?: { id?: string; function?: { name?: string; arguments?: string | object } }[];
    };
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

export type OptionsAppel = { signal?: AbortSignal };

async function appelHttp(
  f: Compatible,
  cle: string,
  chemin: string,
  corps: unknown,
  opts: OptionsAppel = {},
): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${URL_API[f]}${chemin}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cle}`, "Content-Type": "application/json" },
      body: JSON.stringify(corps),
      signal: opts.signal,
    });
  } catch (e) {
    if (opts.signal?.aborted) throw new Anthropic.APIUserAbortError();
    throw new Anthropic.APIConnectionError({ cause: e instanceof Error ? e : undefined });
  }
  const texte = await res.text();
  let json: unknown = undefined;
  try {
    json = texte ? JSON.parse(texte) : undefined;
  } catch {
    /* corps non JSON : gardé en texte dans le message d'erreur */
  }
  if (!res.ok) {
    const detail =
      (json as { error?: { message?: string }; message?: string } | undefined)?.error?.message ??
      (json as { message?: string } | undefined)?.message ??
      texte.slice(0, 300);
    // Même classe d'erreur que le SDK Anthropic : les routes qui testent
    // `instanceof Anthropic.APIError` (et son statut) se comportent pareil.
    throw Anthropic.APIError.generate(res.status, json as object | undefined, `${res.status} ${detail}`, res.headers);
  }
  return json;
}

/** Texte d'un PDF lu par la lecture de documents de Mistral (une page = un bloc markdown). */
async function lirePdfMistral(cle: string, base64: string, opts: OptionsAppel): Promise<string> {
  const r = (await appelHttp(
    "mistral",
    cle,
    "/ocr",
    {
      model: "mistral-ocr-latest",
      document: { type: "document_url", document_url: `data:application/pdf;base64,${base64}` },
    },
    opts,
  )) as { pages?: { markdown?: string }[] };
  return (r.pages ?? []).map((p) => p.markdown ?? "").join("\n\n");
}

async function traduireContenu(
  f: Compatible,
  cle: string,
  contenu: string | BlocEntree[],
  opts: OptionsAppel,
): Promise<string | Partie[]> {
  if (typeof contenu === "string") return contenu;
  const parties: Partie[] = [];
  let nPdf = 0;
  for (const b of contenu) {
    if (b.type === "text") {
      parties.push({ type: "text", text: b.text });
    } else if (b.type === "image") {
      const url = `data:${b.source.media_type ?? "image/png"};base64,${b.source.data}`;
      parties.push({ type: "image_url", image_url: f === "openai" ? { url } : url });
    } else if (b.type === "document") {
      if (b.source.type === "text") {
        parties.push({ type: "text", text: b.source.data });
      } else if (f === "openai") {
        nPdf += 1;
        parties.push({
          type: "file",
          file: { filename: `document-${nPdf}.pdf`, file_data: `data:application/pdf;base64,${b.source.data}` },
        });
      } else {
        const texte = await lirePdfMistral(cle, b.source.data, opts);
        parties.push({ type: "text", text: `Contenu du document PDF :\n${texte}` });
      }
    }
  }
  return parties;
}

function texteSysteme(s: ParamsAnthropic["system"]): string | null {
  if (!s) return null;
  if (typeof s === "string") return s;
  return s.map((b) => b.text).join("\n\n");
}

/** Corps de requête au format « chat completions », commun à OpenAI et Mistral. */
export async function construireRequete(
  f: Compatible,
  cle: string,
  p: ParamsAnthropic,
  opts: OptionsAppel = {},
): Promise<Record<string, unknown>> {
  const messages: { role: string; content: unknown }[] = [];
  const systeme = texteSysteme(p.system);
  if (systeme) messages.push({ role: "system", content: systeme });
  for (const m of p.messages) {
    messages.push({ role: m.role, content: await traduireContenu(f, cle, m.content, opts) });
  }
  const corps: Record<string, unknown> = { model: modeleCompatible(f), messages };
  corps[f === "openai" ? "max_completion_tokens" : "max_tokens"] = p.max_tokens;
  if (p.tools?.length) {
    corps.tools = p.tools.map((t) => ({
      type: "function",
      function: { name: t.name, description: t.description ?? "", parameters: t.input_schema },
    }));
    if (p.tool_choice?.type === "tool" && p.tool_choice.name) {
      // Mistral impose un outil par « any » ; avec un seul outil, c'est le même effet.
      corps.tool_choice =
        f === "mistral" && p.tools.length === 1
          ? "any"
          : { type: "function", function: { name: p.tool_choice.name } };
    } else if (p.tool_choice?.type === "any") {
      corps.tool_choice = f === "openai" ? "required" : "any";
    }
  }
  return corps;
}

const MOTIFS: Record<string, Anthropic.Message["stop_reason"]> = {
  stop: "end_turn",
  length: "max_tokens",
  model_length: "max_tokens",
  tool_calls: "tool_use",
  content_filter: "refusal",
};

/** Réponse « chat completions » remise au format d'un message Anthropic. */
export function traduireReponse(r: ReponseChat): Anthropic.Message {
  const choix = r.choices?.[0];
  const msg = choix?.message ?? {};
  const contenu: Record<string, unknown>[] = [];
  const texte =
    typeof msg.content === "string"
      ? msg.content
      : Array.isArray(msg.content)
        ? msg.content.map((c) => c.text ?? "").join("")
        : "";
  if (texte) contenu.push({ type: "text", text: texte, citations: null });
  for (const [i, t] of (msg.tool_calls ?? []).entries()) {
    const args = t.function?.arguments;
    let input: unknown = args;
    if (typeof args === "string") {
      try {
        input = JSON.parse(args);
      } catch {
        input = undefined;
      }
    }
    contenu.push({ type: "tool_use", id: t.id ?? `appel_${i}`, name: t.function?.name ?? "", input });
  }
  const motif = msg.refusal ? "refusal" : (MOTIFS[choix?.finish_reason ?? ""] ?? "end_turn");
  return {
    id: "",
    type: "message",
    role: "assistant",
    model: r.model ?? "",
    content: contenu,
    stop_reason: motif,
    stop_sequence: null,
    usage: {
      input_tokens: r.usage?.prompt_tokens ?? 0,
      output_tokens: r.usage?.completion_tokens ?? 0,
    },
  } as unknown as Anthropic.Message;
}

export function clientCompatible(f: Compatible, cle: string) {
  return {
    messages: {
      async create(params: unknown, opts: OptionsAppel = {}): Promise<Anthropic.Message> {
        const corps = await construireRequete(f, cle, params as ParamsAnthropic, opts);
        return traduireReponse((await appelHttp(f, cle, "/chat/completions", corps, opts)) as ReponseChat);
      },
    },
  };
}
