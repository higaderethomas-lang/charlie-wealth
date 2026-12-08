// Côté écran : passer du travail en cours à un dossier client, et inversement.
// Le travail, ce sont les clés de CLES_TRAVAIL (profil, cahier des charges,
// portefeuille, analyse…) : un dossier en est l'instantané.
import { CLES_TRAVAIL, resetTravail } from "@/lib/dossier";
import type { ContenuDossier } from "@/lib/dossiers";

export const CLE_DOSSIER_COURANT = "charlie_dossier_courant";
export type DossierCourant = { id: string; nom: string };

type Stockages = { local: Storage; session: Storage };

function stockages(): Stockages | null {
  try {
    return { local: window.localStorage, session: window.sessionStorage };
  } catch {
    return null;
  }
}

/** Instantané des clés de travail présentes (hors l'identité du dossier ouvert). */
export function capturerTravail(s: Stockages | null = stockages()): ContenuDossier {
  const out: ContenuDossier = { local: {}, session: {} };
  if (!s) return out;
  for (const k of CLES_TRAVAIL.local) {
    const v = s.local.getItem(k);
    if (v !== null) out.local[k] = v;
  }
  for (const k of CLES_TRAVAIL.session) {
    if (k === CLE_DOSSIER_COURANT) continue;
    const v = s.session.getItem(k);
    if (v !== null) out.session[k] = v;
  }
  return out;
}

/** true quand il y a un travail à enregistrer. */
export function aDuTravail(c: ContenuDossier): boolean {
  return Object.keys(c.local).length + Object.keys(c.session).length > 0;
}

/**
 * Remplace le travail en cours par celui du dossier : table rase (comme un
 * nouveau prompt), puis réécriture des seules clés de travail connues.
 */
export function restaurerTravail(c: ContenuDossier, dossier: DossierCourant, s: Stockages | null = stockages()): void {
  resetTravail();
  if (!s) return;
  const local = new Set<string>(CLES_TRAVAIL.local);
  const session = new Set<string>(CLES_TRAVAIL.session);
  for (const [k, v] of Object.entries(c.local)) if (local.has(k)) s.local.setItem(k, v);
  for (const [k, v] of Object.entries(c.session)) if (session.has(k) && k !== CLE_DOSSIER_COURANT) s.session.setItem(k, v);
  noterDossierCourant(dossier, s);
}

export function lireDossierCourant(s: Stockages | null = stockages()): DossierCourant | null {
  try {
    const v = JSON.parse(s?.session.getItem(CLE_DOSSIER_COURANT) ?? "null") as DossierCourant | null;
    return v && typeof v.id === "string" && typeof v.nom === "string" ? v : null;
  } catch {
    return null;
  }
}

export function noterDossierCourant(d: DossierCourant | null, s: Stockages | null = stockages()): void {
  if (!s) return;
  if (d) s.session.setItem(CLE_DOSSIER_COURANT, JSON.stringify(d));
  else s.session.removeItem(CLE_DOSSIER_COURANT);
}
