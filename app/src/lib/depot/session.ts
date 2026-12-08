// Stockage temporaire, en mémoire, entre l'aperçu d'un dépôt et sa validation.
import type { Tableau } from "./lecture";
import type { OrigineCorrespondance } from "./correspondance";

export type SessionDepot = {
  tableau: Tableau;
  nomFichier: string;
  origine: OrigineCorrespondance;
  cree: number;
};

export const DUREE_SESSION_MS = 30 * 60 * 1000;
export const SESSIONS_MAX = 3;

// Sur globalThis : le rechargement à chaud de Next en dev ne doit pas vider les dépôts en cours.
const g = globalThis as unknown as { __sessionsDepot?: Map<string, SessionDepot> };
const sessions = (g.__sessionsDepot ??= new Map<string, SessionDepot>());

export function creerSession(s: Omit<SessionDepot, "cree">, maintenant = Date.now()): string {
  for (const [j, v] of sessions) if (maintenant - v.cree > DUREE_SESSION_MS) sessions.delete(j);
  while (sessions.size >= SESSIONS_MAX) {
    const plusAncien = sessions.keys().next().value as string;
    sessions.delete(plusAncien);
  }
  const jeton = crypto.randomUUID();
  sessions.set(jeton, { ...s, cree: maintenant });
  return jeton;
}

export function lireSession(jeton: string, maintenant = Date.now()): SessionDepot | null {
  const s = sessions.get(jeton);
  if (!s) return null;
  if (maintenant - s.cree > DUREE_SESSION_MS) {
    sessions.delete(jeton);
    return null;
  }
  return s;
}

export function consommerSession(jeton: string): void {
  sessions.delete(jeton);
}

/** Pour les tests. */
export function viderSessions(): void {
  sessions.clear();
}
