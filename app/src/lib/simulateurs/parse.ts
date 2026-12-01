// Couche IA des simulateurs : routing (quelle demande → quel simulateur) et
// pré-remplissage des champs depuis la phrase du CGP. L'IA ne CALCULE jamais —
// elle mappe du texte vers le registre ; tout ce qu'elle renvoie est re-validé
// ici en dur (même philosophie que sanitizeParsedFilters dans lib/claude.ts :
// une clé hallucinée ou une valeur hors enum n'atteint jamais le formulaire).

import { SIMULATEURS, SIMULATEUR_BY_ID } from "./registry";
import type { CalcValues, SimulateurDef } from "./types";
import { coerceValues } from "./types";

// ─── Prompt de routing (construit depuis le registre — jamais à la main) ─────

function fieldLine(f: (typeof SIMULATEURS)[number]["fields"][number]): string {
  const type =
    f.type === "enum"
      ? `enum(${(f.options ?? []).map((o) => o.value).join("|")})`
      : f.type;
  return `    - ${f.key} (${type}) : ${f.label}`;
}

/** Catalogue des simulateurs pour le prompt système (id, description, champs). */
function buildCatalog(): string {
  return SIMULATEURS.map((c) => {
    const aliases = c.aliases?.length ? ` [alias : ${c.aliases.join(", ")}]` : "";
    return `- id "${c.id}" — ${c.title} : ${c.description}${aliases}\n  Champs :\n${c.fields.map(fieldLine).join("\n")}`;
  }).join("\n");
}

export function buildSystemPrompt(): string {
  return `Tu es l'assistant d'un conseiller en gestion de patrimoine. On te donne une demande en français ; tu dois identifier LE simulateur adapté parmi le catalogue et extraire les valeurs déjà présentes dans la phrase.

Catalogue :
${buildCatalog()}

Réponds UNIQUEMENT avec un objet JSON :
{
  "simulateur_id": "<id>" | null,
  "candidates": ["<id>", ...],
  "values": { "<champ>": <valeur>, ... }
}

Règles :
- "simulateur_id" : l'id le plus adapté si tu es confiant. En cas d'hésitation réelle entre 2-3 simulateurs, mets null et propose-les dans "candidates" (ids du catalogue uniquement).
- "values" : UNIQUEMENT des champs du simulateur choisi, UNIQUEMENT s'ils sont présents dans la demande. Ne devine pas, n'invente pas de valeur par défaut.
- Montants en euros → nombre ("300 k€" → 300000, "1,2 M€" → 1200000, "un million" → 1000000).
- Pourcentages → nombre (« 30 % » → 30).
- enum → exactement une des valeurs listées. bool → true/false.
- Hors catalogue (aucun simulateur ne traite la demande) : "simulateur_id" null, "candidates" vide. Ne rabats jamais une demande sur un simulateur voisin.
- Pas d'explication, pas de texte hors JSON.`;
}

/**
 * Prompt d'extraction CIBLÉ sur un simulateur déjà ouvert : pas de routing,
 * un seul catalogue de champs. Indispensable au mode local (petit modèle via
 * Ollama) : sur tout le catalogue il se perd, sur un seul il extrait juste.
 */
export function buildSystemPromptFor(def: SimulateurDef): string {
  return `Tu es l'assistant d'un conseiller en gestion de patrimoine. On te donne une description en français ; tu dois extraire les valeurs des champs du simulateur « ${def.title} » présentes dans le texte.

Champs :
${def.fields.map(fieldLine).join("\n")}

Réponds UNIQUEMENT avec un objet JSON :
{ "values": { "<champ>": <valeur>, ... } }

Règles :
- UNIQUEMENT des champs listés, UNIQUEMENT s'ils sont présents dans la description. Ne devine pas, n'invente pas de valeur par défaut.
- Montants en euros → nombre ("300 k€" → 300000, "1,2 M€" → 1200000).
- Pourcentages → nombre (« 30 % » → 30). enum → une des valeurs listées. bool → true/false.
- Pas d'explication, pas de texte hors JSON.`;
}

// ─── Validation dure de la sortie LLM ────────────────────────────────────────

export interface ParsedCalcQuery {
  simulateurId: string | null;
  candidates: string[];
  values: CalcValues;
}

/**
 * Ne garde que : un id existant, des candidats existants (3 max), et des
 * valeurs conformes aux FieldDef du simulateur retenu (type, enum, bornes,
 * champs conditionnels), via la coercition partagée `coerceValues`.
 */
export function sanitizeParsedCalc(raw: unknown): ParsedCalcQuery {
  const out: ParsedCalcQuery = { simulateurId: null, candidates: [], values: {} };
  if (typeof raw !== "object" || raw === null) return out;
  const r = raw as Record<string, unknown>;

  const id = typeof r.simulateur_id === "string" ? r.simulateur_id : null;
  if (id && SIMULATEUR_BY_ID[id]) out.simulateurId = id;

  if (Array.isArray(r.candidates)) {
    out.candidates = r.candidates
      .filter((c): c is string => typeof c === "string" && !!SIMULATEUR_BY_ID[c] && c !== out.simulateurId)
      .slice(0, 3);
  }

  const def = out.simulateurId ? SIMULATEUR_BY_ID[out.simulateurId] : null;
  if (def && typeof r.values === "object" && r.values !== null) {
    out.values = coerceValues(def, r.values as Record<string, unknown>);
  }
  return out;
}
