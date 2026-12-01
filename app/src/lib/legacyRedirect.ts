import { redirect } from "next/navigation";

/** Ce que Next passe à une page en `searchParams`. */
export type PageSearchParams = Record<string, string | string[] | undefined>;

/**
 * Recompose l'adresse de destination en gardant la chaîne de requête d'origine.
 *
 * Une route déplacée garde des liens profonds derrière elle : le simulateur de
 * frais ouvre l'analyse avec `?isins=&weights=&montant=`, la landing ouvre
 * l'atelier avec `?q=`. Rediriger vers le chemin nu ferait arriver sur un écran
 * vide, ce qui est pire qu'un lien mort : on croit avoir transporté le contexte.
 */
export function withQuery(to: string, params: PageSearchParams): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) value.forEach((v) => qs.append(key, v));
    else if (value !== undefined) qs.set(key, value);
  }
  const search = qs.toString();
  return search ? `${to}?${search}` : to;
}

/** Redirection d'une route conservée pour les signets, requête comprise. */
export async function redirectKeepingQuery(
  to: string,
  searchParams: Promise<PageSearchParams>,
): Promise<never> {
  redirect(withQuery(to, await searchParams));
}
