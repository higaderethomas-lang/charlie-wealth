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

type Stocke<T> = T & { cree: number };

/**
 * Un stockage de sessions en mémoire, nommé : chaque écran (dépôt de fonds, listes de
 * la gamme) a le sien, un jeton de l'un ne vaut rien pour l'autre. Sur globalThis : le
 * rechargement à chaud de Next en dev ne doit pas vider les dépôts en cours.
 */
export function creerStockage<T extends object>(nom: string) {
  const g = globalThis as unknown as Record<string, Map<string, Stocke<T>> | undefined>;
  const sessions = (g[nom] ??= new Map<string, Stocke<T>>());
  return {
    creer(s: T, maintenant = Date.now()): string {
      for (const [j, v] of sessions) if (maintenant - v.cree > DUREE_SESSION_MS) sessions.delete(j);
      while (sessions.size >= SESSIONS_MAX) {
        const plusAncien = sessions.keys().next().value as string;
        sessions.delete(plusAncien);
      }
      const jeton = crypto.randomUUID();
      sessions.set(jeton, { ...s, cree: maintenant });
      return jeton;
    },
    lire(jeton: string, maintenant = Date.now()): Stocke<T> | null {
      const s = sessions.get(jeton);
      if (!s) return null;
      if (maintenant - s.cree > DUREE_SESSION_MS) {
        sessions.delete(jeton);
        return null;
      }
      return s;
    },
    consommer(jeton: string): void {
      sessions.delete(jeton);
    },
    vider(): void {
      sessions.clear();
    },
  };
}

const depots = creerStockage<Omit<SessionDepot, "cree">>("__sessionsDepot");

export function creerSession(s: Omit<SessionDepot, "cree">, maintenant = Date.now()): string {
  return depots.creer(s, maintenant);
}

export function lireSession(jeton: string, maintenant = Date.now()): SessionDepot | null {
  return depots.lire(jeton, maintenant);
}

export function consommerSession(jeton: string): void {
  depots.consommer(jeton);
}

/** Pour les tests. */
export function viderSessions(): void {
  depots.vider();
}
