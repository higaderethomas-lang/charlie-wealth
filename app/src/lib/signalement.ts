// Lien « Signaler un problème » : une fiche GitHub du dépôt du club, déjà remplie de
// ce qui aide à comprendre (version, écran). Rien sur les clients ni sur la base.
export const DEPOT_GITHUB = "https://github.com/higaderethomas-lang/charlie-wealth";

export function lienSignalement(contexte: { version?: string | null; ecran?: string | null } = {}): string {
  const p = new URLSearchParams({ template: "probleme.yml" });
  if (contexte.version) p.set("version", contexte.version);
  if (contexte.ecran) p.set("ecran", contexte.ecran);
  return `${DEPOT_GITHUB}/issues/new?${p.toString()}`;
}
