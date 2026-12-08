// Le rappel affiché dans la barre du haut : un seul à la fois, le plus utile.
// 1. Des données de fonds trop anciennes (plus de 45 jours) : les résultats en dépendent.
// 2. Aucune sauvegarde depuis 30 jours alors que la base contient des fonds.
// Les fonds de démonstration ne déclenchent rien : il n'y a rien à perdre ni à actualiser.
import { sauvegardeEnRetard } from "@/lib/sauvegardeRappel";

const JOUR_MS = 86_400_000;
export const JOURS_FRAICHEUR = 45;

export type EtatPourRappel = {
  nbFonds: number;
  nbDemo?: number;
  dernierDepot: { le: string; dateDonnees: string | null } | null;
  derniereSauvegarde: string | null;
};

export function ageDonneesJours(depot: EtatPourRappel["dernierDepot"], maintenant = Date.now()): number | null {
  if (!depot) return null;
  const ref = Date.parse(depot.dateDonnees ?? depot.le);
  return Number.isFinite(ref) ? Math.floor((maintenant - ref) / JOUR_MS) : null;
}

export function rappelBase(e: EtatPourRappel, maintenant = Date.now()): string | null {
  const fondsReels = e.nbFonds - (e.nbDemo ?? 0);
  if (fondsReels <= 0) return null;
  const age = ageDonneesJours(e.dernierDepot, maintenant);
  if (age !== null && age > JOURS_FRAICHEUR) return `Données de fonds de ${age} jours`;
  if (sauvegardeEnRetard(e.derniereSauvegarde, fondsReels, maintenant)) return "Sauvegarde à faire";
  return null;
}
