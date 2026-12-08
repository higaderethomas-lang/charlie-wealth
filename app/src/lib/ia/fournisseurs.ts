// Les trois fournisseurs d'IA acceptés, reconnus à la forme de la clé.
// Anthropic : « sk-ant-… ». OpenAI : « sk-… » (dont « sk-proj-… »).
// Mistral : une chaîne sans préfixe.

export type Fournisseur = "anthropic" | "openai" | "mistral";

export const NOMS_FOURNISSEURS: Record<Fournisseur, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  mistral: "Mistral",
};

export function fournisseurDeCle(cle: string): Fournisseur {
  const c = cle.trim();
  if (c.startsWith("sk-ant-")) return "anthropic";
  if (c.startsWith("sk-")) return "openai";
  return "mistral";
}

/**
 * Modèle utilisé chez OpenAI et Mistral, à la place de Claude Haiku. Même gamme :
 * rapide et peu cher, lit les PDF et sait remplir un schéma imposé. Modifiable par
 * OPENAI_MODEL et MISTRAL_MODEL dans le fichier .env.
 */
export function modeleCompatible(f: Exclude<Fournisseur, "anthropic">): string {
  if (f === "openai") return process.env.OPENAI_MODEL?.trim() || "gpt-4.1-mini";
  return process.env.MISTRAL_MODEL?.trim() || "mistral-medium-latest";
}

export const URL_API: Record<Exclude<Fournisseur, "anthropic">, string> = {
  openai: "https://api.openai.com/v1",
  mistral: "https://api.mistral.ai/v1",
};
