// Où l'on en était, onglet par onglet.
//
// Le TRAVAIL survit déjà au changement d'onglet : chaque atelier écrit son
// instantané de session et le rejoue au remontage (`lib/studioSnapshot`,
// `lib/feeSnapshot`, le cache du screener, celui de l'analyse). Ce qui ne
// survivait pas, c'est la NAVIGATION. Le rail renvoyait toujours sur la racine
// de l'onglet, c'est-à-dire sur ses RÉGLAGES : le conseiller qui construisait un
// portefeuille, passait voir ce qu'il coûte et revenait tombait sur le
// formulaire vide de l'atelier. Rien n'était perdu — mais rien ne le disait, et
// le portefeuille, lui, était introuvable sans connaître son adresse.
//
// On mémorise donc le dernier écran VU dans chaque onglet, et le rail y renvoie.
//
// Deux écrans par onglet, pas un de plus : ses réglages (la racine) et son
// résultat. Revenir aux réglages par le lien « Réglages » de l'écran résultat
// EFFACE la mémoire — c'est un geste explicite, il dit où l'on veut être. Et
// tout prompt l'efface aussi, comme le reste du travail (cf. `lib/dossier`, où
// la clé est rangée côté TRAVAIL).
//
// On ne garde que le CHEMIN, jamais la requête : chaque écran de résultat se
// restitue depuis son propre instantané de session, et redirige vers ses
// réglages quand il n'a rien à montrer. Un chemin suffit, et il ne périme pas.

export const DERNIER_ECRAN_KEY = "charlie_dernier_ecran";

/**
 * L'écran de résultat de chaque onglet de travail, NOMMÉ.
 *
 * Et non « toute route qui finit par /resultat » : l'onglet Portefeuille en
 * porte deux de plus (`/portefeuille/construire/resultat`,
 * `/portefeuille/analyser/resultat`) qui ne sont que des redirections gardées
 * pour les vieux liens : les mémoriser renverrait l'onglet sur une redirection.
 */
const RESULTATS: Record<string, string> = {
  "/recherche": "/recherche/resultat",
  "/portefeuille": "/portefeuille/resultat",
};

/** Dernier écran retenu, par racine d'onglet. */
export type DerniersEcrans = Record<string, string>;

/** L'onglet auquel appartient un chemin, ou null s'il n'en est d'aucun. */
export function ongletDe(chemin: string): string | null {
  for (const onglet of Object.keys(RESULTATS)) {
    if (chemin === onglet || chemin.startsWith(`${onglet}/`)) return onglet;
  }
  return null;
}

/** Ce chemin est-il L'écran de résultat de son onglet ? */
export function estEcranResultat(chemin: string): boolean {
  const onglet = ongletDe(chemin);
  return onglet != null && RESULTATS[onglet] === chemin;
}

/**
 * La mémoire après une visite. Fonction PURE — c'est elle qui porte la règle,
 * et c'est elle qu'on teste.
 *
 * Un chemin hors onglet (fiche fonds, Mon cabinet, Partenaires) ne touche à
 * rien : on quitte l'onglet, on n'en change pas l'état.
 */
export function apresVisite(memoire: DerniersEcrans, chemin: string): DerniersEcrans {
  const onglet = ongletDe(chemin);
  if (!onglet) return memoire;
  if (estEcranResultat(chemin)) {
    if (memoire[onglet] === chemin) return memoire;
    return { ...memoire, [onglet]: chemin };
  }
  if (!(onglet in memoire)) return memoire;
  const suivant = { ...memoire };
  delete suivant[onglet];
  return suivant;
}

/** Parse défensif : une mémoire illisible vaut une mémoire vide. */
export function parseDerniersEcrans(raw: string | null): DerniersEcrans {
  if (!raw) return {};
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return {};
  const out: DerniersEcrans = {};
  for (const [onglet, chemin] of Object.entries(obj as Record<string, unknown>)) {
    // On ne rend que ce qu'on saurait réécrire : un chemin inconnu (produit
    // d'une version antérieure, d'une route supprimée) est écarté ici plutôt que
    // de renvoyer le conseiller sur une adresse morte.
    if (typeof chemin === "string" && RESULTATS[onglet] === chemin) out[onglet] = chemin;
  }
  return out;
}

export function lireDerniersEcrans(): DerniersEcrans {
  if (typeof window === "undefined") return {};
  try {
    return parseDerniersEcrans(sessionStorage.getItem(DERNIER_ECRAN_KEY));
  } catch {
    return {};
  }
}

/**
 * Note l'écran courant et rend la mémoire à jour. Jamais bloquant : un stockage
 * indisponible (mode privé, quota) coûte le confort, pas la navigation.
 */
export function noterEcran(chemin: string): DerniersEcrans {
  const memoire = lireDerniersEcrans();
  const suivant = apresVisite(memoire, chemin);
  if (suivant === memoire) return memoire;
  if (typeof window !== "undefined") {
    try {
      sessionStorage.setItem(DERNIER_ECRAN_KEY, JSON.stringify(suivant));
    } catch {
      /* stockage indisponible : la navigation reste correcte, sans mémoire */
    }
  }
  return suivant;
}
