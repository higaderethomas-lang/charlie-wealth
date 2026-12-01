import { readFile } from "node:fs/promises";
import { join } from "node:path";

// Marque du cabinet reçue du client (localStorage → corps de requête) pour teindre
// les decks PowerPoint générés côté serveur. Le client envoie un logo DÉJÀ converti
// en PNG (data URI). Pas d'état mutable ici : la couleur d'accent est passée telle
// quelle à buildFondsDeck, qui la propage à la palette du deck.

const HEX6 = /^#?[0-9a-fA-F]{6}$/;
const MAX_LOGO_CHARS = 1_500_000;

export interface DeckBranding {
  accent: string | null;
  logo: string | null;
  orgName: string | null;
}

/** Extrait accent (#rrggbb), logo PNG et nom de cabinet valides d'un objet `branding`. */
export function parseDeckBranding(raw: unknown): DeckBranding {
  const b = (raw ?? {}) as Record<string, unknown>;
  const accent = typeof b.accent === "string" && HEX6.test(b.accent.replace("#", "")) ? b.accent : null;
  const logo =
    typeof b.logo === "string" && b.logo.startsWith("data:image/png") && b.logo.length <= MAX_LOGO_CHARS
      ? b.logo
      : null;
  const orgName = typeof b.orgName === "string" && b.orgName.trim() ? b.orgName.trim().slice(0, 60) : null;
  return { accent, logo, orgName };
}

let logoCache: string | null | undefined;

/** Logo Charlie (« C ») en data URI, lu sur disque au rendu (routes Node), mémoïsé. */
export async function loadCharlieLogo(): Promise<string | undefined> {
  if (logoCache === undefined) {
    try {
      const png = await readFile(join(process.cwd(), "public", "charlie-logo.png"));
      logoCache = `data:image/png;base64,${png.toString("base64")}`;
    } catch {
      logoCache = null;
    }
  }
  return logoCache ?? undefined;
}
