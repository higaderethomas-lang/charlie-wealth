import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { EXTRACTION_MODEL, getClient, hasAnthropicKey } from "@/lib/claude";
import {
  PROFILE_JSON_SCHEMA,
  PROFILE_MAPPING_RULES,
  sanitizeClientProfile,
} from "@/lib/profileParse";

export const runtime = "nodejs";


// ── Plafonds d'ingestion ──────────────────────────────────────────────────────
// L'entrée peut être un LONG transcript de rendez-vous ou plusieurs documents
// agrégés : on ne tronque plus brutalement à 8000 caractères (on perdait la moitié
// d'un compte rendu). On plafonne chaque texte et le total à des tailles qui
// couvrent un compte rendu complet tout en bornant le coût du modèle.
const MAX_DOCS = Number(process.env.PROFILE_MAX_DOCS ?? 5);
const MAX_TEXT_PER_DOC = 40_000; // ~ un long compte rendu de rendez-vous
const MAX_TEXT_TOTAL = 120_000; // budget total (somme des textes concaténés)
// Seuil de payload « lourd » : au-delà, l'extraction agrège plusieurs sources et
// a besoin de plus de sortie ; elle coûte aussi plus cher en entrée. Un PDF
// compte comme lourd (pages facturées, contenu dense) — cf. isHeavyPayload.
const LARGE_TEXT_THRESHOLD = 6000;

// Garde-fou COÛT par PDF (aligné sur /api/dici/parse) : facturé au prorata des
// pages → on plafonne la taille de CHAQUE PDF (taille brute ≈ longueur base64 ×
// 3/4) et on exige la signature %PDF (sinon un blob arbitraire serait facturé).
const MAX_PDF_BYTES = Number(process.env.PROFILE_MAX_BYTES ?? 4_000_000); // ~4 Mo

type Doc = { text?: string; file_base64?: string; file_type?: string };

const SYSTEM = `Tu es un expert en conseil en gestion de patrimoine (CGP).
On te fournit un ou PLUSIEURS documents relatifs à un même client (relevé de patrimoine, questionnaire de risque, DIC, un LONG transcript de rendez-vous, ou une note manuscrite numérisée). AGRÈGE l'information de TOUS les documents en un seul profil client et retourne un objet JSON avec les champs suivants (tous optionnels : n'inclure QUE ceux réellement détectés, ne rien inventer, inférer prudemment) :

${PROFILE_JSON_SCHEMA}

Règles de mapping :
${PROFILE_MAPPING_RULES}

L'entrée peut être un LONG transcript de rendez-vous ou une note manuscrite : lis tout, croise les documents, mais n'inclus QUE les champs réellement détectés, ne devine pas une valeur absente.

Retourne UNIQUEMENT l'objet JSON valide. Pas d'explication.`;

// Réponse d'erreur PDF factorisée (mêmes codes/statuts que la version mono-doc).
function pdfError(kind: "too_large" | "not_pdf"): NextResponse {
  if (kind === "too_large") {
    return NextResponse.json(
      { error: "Fichier trop volumineux", code: "too_large", max_mb: Math.round(MAX_PDF_BYTES / 1_000_000) },
      { status: 413 },
    );
  }
  return NextResponse.json(
    { error: "Le fichier n'est pas un PDF valide", code: "not_pdf" },
    { status: 422 },
  );
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  // Anti-bot + anti-burst en amont du quota IA journalier (défense en profondeur).

  let body: { documents?: Doc[]; text?: string; file_base64?: string; file_type?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Corps de requête invalide" }, { status: 400 });
  }

  // Rétro-compat : si `documents` est absent, on reconstruit un tableau à 1 élément
  // depuis l'ancien corps mono-doc { text?, file_base64?, file_type? }.
  const docs: Doc[] = Array.isArray(body.documents)
    ? body.documents.slice(0, MAX_DOCS)
    : [{ text: body.text, file_base64: body.file_base64, file_type: body.file_type }];

  // Construit + VALIDE le contenu avant de consommer le quota IA (sinon une requête
  // vide ou un PDF hors gabarit gaspillerait une unité de quota). On assemble UN
  // SEUL message multi-blocs : chaque PDF = un bloc `document`, chaque texte = un
  // bloc `text` séparé par « --- Document N --- » pour que le modèle AGRÈGE.
  const content: Anthropic.ContentBlockParam[] = [];
  let hasPdf = false;
  let totalTextLen = 0;
  let n = 0;

  for (const doc of docs) {
    n += 1;
    if (doc.file_base64 && doc.file_type === "application/pdf") {
      if (Math.floor((doc.file_base64.length * 3) / 4) > MAX_PDF_BYTES) return pdfError("too_large");
      const head = Buffer.from(doc.file_base64.slice(0, 16), "base64").toString("latin1");
      if (!head.startsWith("%PDF")) return pdfError("not_pdf");
      hasPdf = true;
      content.push({ type: "text", text: `--- Document ${n} (PDF) ---` });
      content.push({
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data: doc.file_base64 },
      } as Anthropic.DocumentBlockParam);
    } else if (doc.text?.trim()) {
      // Plafond par document + budget total (on s'arrête net une fois le budget
      // atteint plutôt que de tronquer au milieu d'un document suivant).
      const remaining = MAX_TEXT_TOTAL - totalTextLen;
      if (remaining <= 0) break;
      const text = doc.text.slice(0, Math.min(MAX_TEXT_PER_DOC, remaining));
      totalTextLen += text.length;
      content.push({ type: "text", text: `--- Document ${n} ---\n${text}` });
    }
  }

  if (content.length === 0) {
    return NextResponse.json({ error: "Aucun contenu à analyser" }, { status: 400 });
  }

  // Consigne finale unique portant sur l'ensemble des documents.
  content.push({
    type: "text",
    text: "Extrais et AGRÈGE le profil client à partir de l'ensemble des documents ci-dessus.",
  });

  // Clé absente = service réellement indisponible. Tranché AVANT le quota : un
  // appel qui ne peut pas aboutir n'a pas à consommer le budget IA du jour.
  if (!(await hasAnthropicKey())) {
    return NextResponse.json(
      { error: "Service d'analyse indisponible", code: "ai_unavailable" },
      { status: 503 },
    );
  }

  // Plusieurs documents, un PDF, ou un texte volumineux : même modèle, mais plus
  // de tokens d'entrée et une sortie plus riche à produire.
  const isHeavyPayload = docs.length > 1 || hasPdf || totalTextLen > LARGE_TEXT_THRESHOLD;
  // Ce chemin consomme davantage : on facture 2 unités de quota (au lieu d'1)
  // pour refléter la dépense sans casser le budget.

  try {
    const response = await (await getClient()).messages.create({
      model: EXTRACTION_MODEL,
      max_tokens: isHeavyPayload ? 2000 : 1200,
      system: SYSTEM,
      messages: [{ role: "user", content }],
    });

    const text = response.content[0].type === "text" ? response.content[0].text : "{}";
    const json = text.match(/\{[\s\S]*\}/)?.[0] ?? "{}";
    // Validation : on n'expose que des champs/valeurs connus (cf. sanitizeClientProfile).
    return NextResponse.json(sanitizeClientProfile(JSON.parse(json)));
  } catch (e) {
    console.error("parse-profile error:", e);
    // Dépôt trop volumineux pour la fenêtre du modèle : le dire, plutôt que de
    // laisser un « service indisponible » qui invite à réessayer à l'identique.
    // Le CGP peut agir (déposer moins de documents ou un extrait), l'API non.
    // 400 (fenêtre de contexte dépassée) et 413 (corps trop gros) ; le SDK n'a
    // pas de classe dédiée au 413, d'où le test sur le statut.
    if (
      e instanceof Anthropic.BadRequestError ||
      (e instanceof Anthropic.APIError && e.status === 413)
    ) {
      return NextResponse.json(
        {
          error:
            "Dépôt trop volumineux à analyser d'un bloc. Déposez moins de documents à la fois, ou seulement les pages utiles.",
          code: "payload_too_large",
        },
        { status: 413 },
      );
    }
    // Panne Claude (indispo, quota SDK) → 503 pour que l'UI propose un retry ;
    // le reste (JSON illisible) → 500 générique, sans exposer la cause.
    if (e instanceof Anthropic.APIError) {
      return NextResponse.json(
        { error: "Service d'analyse indisponible", code: "ai_unavailable" },
        { status: 503 },
      );
    }
    return NextResponse.json({ error: "Analyse impossible" }, { status: 500 });
  }
}
