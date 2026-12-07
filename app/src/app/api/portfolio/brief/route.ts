import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { EXTRACTION_MODEL, getClient, hasAnthropicKey } from "@/lib/claude";
import { buildBriefSystemPrompt, sanitizePortfolioBrief } from "@/lib/portfolioBrief";

// Demande en langage naturel de l'atelier Portefeuille : une phrase du CGP →
// { profile, portfolio } validés en dur. Le moteur d'allocation reste
// déterministe (lib/optimizer) — cette route ne renvoie jamais un portefeuille,
// seulement de quoi remplir les deux blocs de réglages.
//
// Modèle : Claude Haiku (EXTRACTION_MODEL), comme les autres extractions de
// l'app. On lit une phrase et on la range dans des champs typés : le petit
// modèle suffit.

export const runtime = "nodejs";


// Le prompt ne dépend que des vocabulaires (statiques au build) : construit une fois.
const SYSTEM = buildBriefSystemPrompt();

/** Une demande d'atelier tient en quelques phrases ; au-delà c'est un document,
 *  qui a son propre parcours (dépôt dans le profil client). */
const MAX_INPUT = 4000;

export async function POST(req: NextRequest): Promise<NextResponse> {
  // Anti-bot + anti-burst en amont du quota IA (même défense que parse-profile).

  let body: { text?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Corps de requête invalide" }, { status: 400 });
  }
  const text = body.text?.trim();
  if (!text) {
    return NextResponse.json({ error: "Aucune demande à analyser" }, { status: 400 });
  }

  // Clé absente = service réellement indisponible. Tranché AVANT le quota : un
  // appel qui ne peut pas aboutir n'a pas à consommer le budget IA du jour.
  if (!(await hasAnthropicKey())) {
    return NextResponse.json(
      { error: "Service d'analyse indisponible", code: "ai_unavailable" },
      { status: 503 },
    );
  }


  try {
    const response = await (await getClient()).messages.create({
      model: EXTRACTION_MODEL,
      // Deux objets à produire (profil + portefeuille), dont des projets chiffrés.
      max_tokens: 1600,
      system: SYSTEM,
      messages: [{ role: "user", content: text.slice(0, MAX_INPUT) }],
    });
    const raw = response.content[0].type === "text" ? response.content[0].text : "{}";
    const json = raw.match(/\{[\s\S]*\}/)?.[0] ?? "{}";
    return NextResponse.json(sanitizePortfolioBrief(JSON.parse(json)));
  } catch (e) {
    console.error("portfolio/brief error:", e);
    if (e instanceof Anthropic.APIError) {
      return NextResponse.json(
        { error: "Service d'analyse indisponible", code: "ai_unavailable" },
        { status: 503 },
      );
    }
    return NextResponse.json({ error: "Analyse impossible" }, { status: 500 });
  }
}
