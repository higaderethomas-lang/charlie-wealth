// Lecture de la liste d'UC remise par un assureur : trouver la colonne des ISIN et en
// tirer une liste propre. Les fichiers d'assureurs n'ont pas de format commun ; une
// colonne faite surtout d'ISIN valides se reconnaît sans IA.
import { isValidIsin } from "@/lib/releve";
import { ErreurDepot, type Tableau } from "@/lib/depot/lecture";

/** Part minimale de cellules non vides portant un ISIN valide pour retenir une colonne. */
const SEUIL_COLONNE = 0.6;

/** Premier ISIN valide de la cellule (casse et espaces ignorés), sinon null. */
export function isinDeCellule(v: string): string | null {
  const texte = String(v ?? "").toUpperCase();
  for (const m of texte.matchAll(/[A-Z]{2}[A-Z0-9]{9}\d/g)) if (isValidIsin(m[0])) return m[0];
  return null;
}

export function detecterColonneIsin(t: Tableau): number | null {
  let meilleure: { index: number; part: number } | null = null;
  for (let i = 0; i < t.entetes.length; i++) {
    let remplies = 0;
    let isins = 0;
    for (const l of t.lignes) {
      const v = String(l[i] ?? "").trim();
      if (!v) continue;
      remplies++;
      if (isinDeCellule(v)) isins++;
    }
    const part = remplies ? isins / remplies : 0;
    if (part >= SEUIL_COLONNE && (!meilleure || part > meilleure.part)) meilleure = { index: i, part };
  }
  return meilleure?.index ?? null;
}

/** ISIN uniques de la colonne, dans l'ordre du fichier ; `ignorees` : cellules non vides sans ISIN valide. */
export function extraireIsins(t: Tableau, colonne: number): { isins: string[]; ignorees: number } {
  const vus = new Set<string>();
  let ignorees = 0;
  for (const l of t.lignes) {
    const v = String(l[colonne] ?? "").trim();
    if (!v) continue;
    const isin = isinDeCellule(v);
    if (isin) vus.add(isin);
    else ignorees++;
  }
  return { isins: [...vus], ignorees };
}

/**
 * Tableau d'une liste d'assureur. Ces listes sont souvent sommaires : une seule colonne,
 * parfois sans ligne d'en-tête. Une première ligne qui porte déjà un ISIN est une donnée.
 */
export function tableauDeListe(lignes: string[][]): Tableau {
  const nonVides = lignes.filter((l) => l.some((c) => String(c ?? "").trim() !== ""));
  if (nonVides.length === 0) throw new ErreurDepot("vide");
  const largeur = Math.max(...nonVides.map((l) => l.length));
  const carre = nonVides.map((l) => Array.from({ length: largeur }, (_, i) => String(l[i] ?? "").trim()));
  if (carre[0].some((c) => isinDeCellule(c))) {
    return { entetes: Array.from({ length: largeur }, (_, i) => `Colonne ${i + 1}`), lignes: carre };
  }
  return { entetes: carre[0], lignes: carre.slice(1) };
}
