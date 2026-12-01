import { NextResponse } from "next/server";

// ─── Réponse d'erreur base pour les routes PUBLIQUES ─────────────────────────
//
// Aucune route publique ne renvoie `error.message` verbatim au client. Un message
// PostgREST cite les noms de
// colonnes, de vues et de fonctions, parfois le détail SQL : de quoi cartographier
// le schéma sans aucun accès à la base, simplement en envoyant des paramètres
// malformés. Couplé à une expression de filtre mal bornée, ça donne l'oracle
// complet — c'est exactement l'enchaînement que le durcissement de /api/funds
// referme de l'autre côté.
//
// Le détail n'est pas perdu, il change de destinataire : il part dans les journaux
// serveur (Vercel), lisibles par l'exploitant, et le client reçoit un code stable
// sur lequel l'UI peut brancher un message. Les routes /api/admin/* gardent
// `error.message` À DESSEIN : elles sont derrière le jeton admin, et l'opérateur a
// besoin du message exact pour diagnostiquer.

/**
 * Journalise l'erreur base côté serveur et renvoie une 500 sans détail interne.
 * `scope` identifie le site d'appel dans les journaux (ex. "screener/filters").
 */
export function dbFailure(scope: string, error: unknown): NextResponse {
  const detail =
    error && typeof error === "object" && "message" in error
      ? String((error as { message: unknown }).message)
      : String(error);
  console.error(`[db] ${scope} a échoué:`, detail);
  return NextResponse.json({ error: "db_failed" }, { status: 500 });
}
