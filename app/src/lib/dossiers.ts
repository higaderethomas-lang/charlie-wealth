// Dossiers clients en base (table `dossiers`). Server-only.
// Un dossier garde le travail d'un client sous son nom : on le rouvre plus tard,
// sur ce poste, sans dépendre du stockage du navigateur.
import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";

export type ContenuDossier = { local: Record<string, string>; session: Record<string, string> };
export type ResumeDossier = { id: string; nom: string; creeLe: string; modifieLe: string };
export type Dossier = ResumeDossier & { contenu: ContenuDossier };

export const NOM_MAX = 120;

export class DossierInvalide extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DossierInvalide";
  }
}

export function nomValide(nom: unknown): string {
  const n = typeof nom === "string" ? nom.trim().replace(/\s+/g, " ") : "";
  if (!n) throw new DossierInvalide("Donnez un nom au dossier.");
  if (n.length > NOM_MAX) throw new DossierInvalide(`Le nom ne doit pas dépasser ${NOM_MAX} caractères.`);
  return n;
}

/** Ne garde que des paires texte → texte, dans les deux espaces. */
export function contenuValide(c: unknown): ContenuDossier {
  const out: ContenuDossier = { local: {}, session: {} };
  const brut = (c ?? {}) as Partial<Record<keyof ContenuDossier, unknown>>;
  for (const espace of ["local", "session"] as const) {
    const v = brut[espace];
    if (v && typeof v === "object") {
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        if (typeof val === "string") out[espace][k] = val;
      }
    }
  }
  return out;
}

type Ligne = { id: string; nom: string; cree_le: Date | string; modifie_le: Date | string; contenu?: ContenuDossier };
const iso = (d: Date | string) => (d instanceof Date ? d : new Date(d)).toISOString();
const resume = (r: Ligne): ResumeDossier => ({ id: r.id, nom: r.nom, creeLe: iso(r.cree_le), modifieLe: iso(r.modifie_le) });

export async function listerDossiers(pg: PGlite): Promise<ResumeDossier[]> {
  const { rows } = await pg.query<Ligne>("SELECT id, nom, cree_le, modifie_le FROM dossiers ORDER BY modifie_le DESC");
  return rows.map(resume);
}

export async function lireDossier(pg: PGlite, id: string): Promise<Dossier | null> {
  const { rows } = await pg.query<Ligne>("SELECT id, nom, cree_le, modifie_le, contenu FROM dossiers WHERE id = $1", [id]);
  const r = rows[0];
  return r ? { ...resume(r), contenu: contenuValide(r.contenu) } : null;
}

export async function creerDossier(pg: PGlite, nom: unknown, contenu: unknown): Promise<Dossier> {
  const n = nomValide(nom);
  const c = contenuValide(contenu);
  const id = randomUUID();
  await pg.query("INSERT INTO dossiers (id, nom, contenu) VALUES ($1, $2, $3::jsonb)", [id, n, JSON.stringify(c)]);
  return (await lireDossier(pg, id)) as Dossier;
}

/** Met à jour le nom et/ou le contenu. null si le dossier n'existe pas. */
export async function modifierDossier(
  pg: PGlite,
  id: string,
  champs: { nom?: unknown; contenu?: unknown },
): Promise<Dossier | null> {
  const sets: string[] = [];
  const p: unknown[] = [];
  if (champs.nom !== undefined) {
    p.push(nomValide(champs.nom));
    sets.push(`nom = $${p.length}`);
  }
  if (champs.contenu !== undefined) {
    p.push(JSON.stringify(contenuValide(champs.contenu)));
    sets.push(`contenu = $${p.length}::jsonb`);
  }
  if (sets.length === 0) return lireDossier(pg, id);
  p.push(id);
  const res = await pg.query(`UPDATE dossiers SET ${sets.join(", ")}, modifie_le = now() WHERE id = $${p.length}`, p);
  return (res.affectedRows ?? 0) > 0 ? lireDossier(pg, id) : null;
}

export async function supprimerDossier(pg: PGlite, id: string): Promise<boolean> {
  const res = await pg.query("DELETE FROM dossiers WHERE id = $1", [id]);
  return (res.affectedRows ?? 0) > 0;
}
