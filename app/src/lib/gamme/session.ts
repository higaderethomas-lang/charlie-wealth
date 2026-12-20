// Entre l'aperçu d'une liste d'UC et sa validation : les ISIN déjà extraits du fichier.
import { creerStockage } from "@/lib/depot/session";

export type SessionListe = { cle: string; isins: string[]; nomFichier: string };

const listes = creerStockage<SessionListe>("__sessionsListeGamme");

export const creerSessionListe = (s: SessionListe) => listes.creer(s);
export const lireSessionListe = (jeton: string) => listes.lire(jeton);
export const consommerSessionListe = (jeton: string) => listes.consommer(jeton);
/** Pour les tests. */
export const viderSessionsGamme = () => listes.vider();
