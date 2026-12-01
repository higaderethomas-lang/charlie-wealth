// Point d'entrée de la base locale : `import { db } from "@/lib/db"`.
// Server-only : n'importer que depuis du code serveur (routes, pages serveur).

import { getPg, refreshDerived as refreshDerivedOn } from "./engine";
import { createDb } from "./query";

export type { Db, DbError, DbResult } from "./query";

/** La base de l'application (créée au premier appel). */
export const db = createDb(getPg);

/** Recalcule les vues dérivées (assureurs, contrats) après une écriture en masse. */
export async function refreshDerived(): Promise<void> {
  await refreshDerivedOn(await getPg());
}
