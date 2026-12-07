// Accesseur unique de la clé IA : la base (réglage du CGP) d'abord, puis l'environnement.
import Anthropic from "@anthropic-ai/sdk";
import type { Db } from "@/lib/db";
import { lireParametre } from "@/lib/parametres";

export const CLE_IA = "cle_ia";

function nette(v: unknown): string | null {
  return typeof v === "string" && v.trim().length > 0 ? v.trim() : null;
}

export async function cleIa(db?: Db): Promise<string | null> {
  return nette(await lireParametre<string>(CLE_IA, db)) ?? nette(process.env.ANTHROPIC_API_KEY);
}

let memo: { cle: string; client: Anthropic } | null = null;

/** Client Anthropic pour la clé courante ; recréé quand la clé change. */
export async function clientIa(db?: Db): Promise<Anthropic | null> {
  const cle = await cleIa(db);
  if (!cle) return null;
  if (!memo || memo.cle !== cle) memo = { cle, client: new Anthropic({ apiKey: cle }) };
  return memo.client;
}

/** À appeler après chaque écriture ou suppression de la clé. */
export function invaliderClientIa(): void {
  memo = null;
}

export function masquerCle(cle: string): string {
  return "••••" + cle.slice(-4);
}
