import type { ContratGamme } from "@/lib/gamme/donnees";

/** « 12/11/2026 » d'une date ISO. */
export function jourFr(iso: string): string {
  return iso.slice(0, 10).split("-").reverse().join("/");
}

/** Ce qu'on sait de la liste d'UC d'un contrat de la gamme, en une ligne. */
export function resumeListe(g: ContratGamme, supportsCatalogue: number | null): string {
  if (g.listeFichier && g.listeLe) return `${g.ucListe} UC · liste assureur du ${jourFr(g.listeLe)}`;
  if (supportsCatalogue) return `${supportsCatalogue} UC · catalogue public`;
  return "En attente de la liste de l'assureur";
}

/** Ajoute un contrat à la gamme. Rend la réponse brute (409 : contrat déjà connu). */
export function posterContrat(corps: { assureur: string; contrat: string; origine: string }): Promise<Response> {
  return fetch("/api/gamme", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corps),
  });
}
