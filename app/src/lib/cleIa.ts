// Accesseur unique de la clé IA : la base (réglage du CGP) d'abord, puis l'environnement.
// Trois fournisseurs acceptés (Anthropic, OpenAI, Mistral), reconnus à la forme de la clé.
import Anthropic from "@anthropic-ai/sdk";
import type { Db } from "@/lib/db";
import { lireParametre } from "@/lib/parametres";
import { clientCompatible, type OptionsAppel } from "@/lib/ia/compatible";
import { fournisseurDeCle, type Fournisseur } from "@/lib/ia/fournisseurs";

export const CLE_IA = "cle_ia";

/** Variables d'environnement lues, dans l'ordre, quand aucune clé n'est en base. */
export const VARIABLES_CLE = ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "MISTRAL_API_KEY"] as const;

function nette(v: unknown): string | null {
  return typeof v === "string" && v.trim().length > 0 ? v.trim() : null;
}

export function cleEnvironnement(): string | null {
  for (const v of VARIABLES_CLE) {
    const c = nette(process.env[v]);
    if (c) return c;
  }
  return null;
}

export async function cleIa(db?: Db): Promise<string | null> {
  return nette(await lireParametre<string>(CLE_IA, db)) ?? cleEnvironnement();
}

/**
 * Ce que les écrans utilisent : `messages.create` au format Anthropic, quel que
 * soit le fournisseur. Pour OpenAI et Mistral, la traduction se fait dans
 * lib/ia/compatible.
 */
export type ClientIa = {
  fournisseur: Fournisseur;
  messages: {
    create(params: Anthropic.MessageCreateParamsNonStreaming, opts?: OptionsAppel): Promise<Anthropic.Message>;
  };
};

export function creerClientIa(cle: string): ClientIa {
  const fournisseur = fournisseurDeCle(cle);
  if (fournisseur === "anthropic") {
    const sdk = new Anthropic({ apiKey: cle });
    return { fournisseur, messages: { create: (p, o) => sdk.messages.create(p, o) } };
  }
  return { fournisseur, ...clientCompatible(fournisseur, cle) };
}

let memo: { cle: string; client: ClientIa } | null = null;

/** Client de la clé courante ; recréé quand la clé change. */
export async function clientIa(db?: Db): Promise<ClientIa | null> {
  const cle = await cleIa(db);
  if (!cle) return null;
  if (!memo || memo.cle !== cle) memo = { cle, client: creerClientIa(cle) };
  return memo.client;
}

/** À appeler après chaque écriture ou suppression de la clé. */
export function invaliderClientIa(): void {
  memo = null;
}

export function masquerCle(cle: string): string {
  return "••••" + cle.slice(-4);
}
