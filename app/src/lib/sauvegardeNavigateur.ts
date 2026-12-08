// Ce que la sauvegarde reprend du navigateur (cabinet, dossiers clients, dernier
// portefeuille). Module sans dépendance serveur : l'écran l'importe.

/** Préfixe des clés du navigateur propres à l'outil. */
export const PREFIXE_NAVIGATEUR = "charlie_";
/** Clés qui ne se sauvegardent pas (état d'affichage, pas des données). */
export const CLES_NAVIGATEUR_EXCLUES = new Set(["charlie_tour_v11_done"]);

export function cleNavigateurSauvegardee(cle: string): boolean {
  return cle.startsWith(PREFIXE_NAVIGATEUR) && !CLES_NAVIGATEUR_EXCLUES.has(cle);
}

/** Clés de l'outil présentes dans `stockage`, avec leur valeur. */
export function lireNavigateur(stockage: Storage): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < stockage.length; i++) {
    const cle = stockage.key(i);
    if (cle && cleNavigateurSauvegardee(cle)) {
      const v = stockage.getItem(cle);
      if (v !== null) out[cle] = v;
    }
  }
  return out;
}

/** Remplace les clés de l'outil de `stockage` par celles de la sauvegarde. */
export function ecrireNavigateur(stockage: Storage, valeurs: Record<string, string>): void {
  for (const cle of Object.keys(lireNavigateur(stockage))) stockage.removeItem(cle);
  for (const [cle, v] of Object.entries(valeurs)) if (cleNavigateurSauvegardee(cle)) stockage.setItem(cle, v);
}
