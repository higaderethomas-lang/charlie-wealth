// Paramètres locaux (table `parametres`) : une valeur JSON par clé.
import { db as dbParDefaut, type Db } from "@/lib/db";

export async function lireParametre<T>(cle: string, db: Db = dbParDefaut): Promise<T | null> {
  const { data, error } = await db.from("parametres").select("valeur").eq("cle", cle).maybeSingle();
  if (error) throw new Error(`Lecture du paramètre ${cle} impossible`);
  return data ? ((data as { valeur: T }).valeur ?? null) : null;
}

export async function ecrireParametre(cle: string, valeur: unknown, db: Db = dbParDefaut): Promise<void> {
  const { error } = await db
    .from("parametres")
    .upsert({ cle, valeur: JSON.stringify(valeur), modifie_le: new Date().toISOString() }, { onConflict: "cle" });
  if (error) throw new Error(`Écriture du paramètre ${cle} impossible`);
}

export async function supprimerParametre(cle: string, db: Db = dbParDefaut): Promise<void> {
  const { error } = await db.from("parametres").delete().eq("cle", cle);
  if (error) throw new Error(`Suppression du paramètre ${cle} impossible`);
}
