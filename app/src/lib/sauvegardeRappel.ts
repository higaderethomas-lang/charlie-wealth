// Quand rappeler de sauvegarder. Module sans dépendance serveur.
export const JOURS_RAPPEL_SAUVEGARDE = 30;
const JOUR_MS = 86_400_000;

/** true quand une base qui contient des fonds n'a jamais été sauvegardée, ou pas depuis 30 jours. */
export function sauvegardeEnRetard(derniere: string | null, nbFonds: number, maintenant = Date.now()): boolean {
  if (nbFonds === 0) return false;
  if (!derniere) return true;
  return maintenant - Date.parse(derniere) > JOURS_RAPPEL_SAUVEGARDE * JOUR_MS;
}
