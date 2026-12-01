import { db } from "@/lib/db";

/**
 * La base ne contient encore aucun fonds (premier lancement, avant tout import).
 * Une erreur de lecture ne compte pas comme une base vide : elle suit son propre chemin.
 */
export async function baseSansFonds(): Promise<boolean> {
  const { data, error } = await db.from("investissement_funds").select("isin").limit(1);
  return !error && (data ?? []).length === 0;
}
