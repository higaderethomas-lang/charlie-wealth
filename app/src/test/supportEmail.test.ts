// Une seule adresse pour tout le produit : support@charliefinance.fr.
//
// Règle de design.md (§5) : adresse générique Charlie, jamais une adresse
// personnelle, jamais une seconde adresse. Ce garde-fou rend la règle vérifiable — il relit les sources et échoue sur
// toute adresse d'un domaine Charlie qui ne serait pas celle-ci.
//
// 🛑 DEUX ANGLES MORTS À NE PAS ROUVRIR. Ne lire que `app/src` en .ts/.tsx, ou ne
// chercher que `@charliefinance.fr`, laisserait passer une adresse d'un autre domaine
// dans un fichier hors de `app/src` (un en-tête de client HTTP, par exemple). Le garde
// couvre donc TOUT le dépôt et TOUS nos domaines, passés compris.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SUPPORT_EMAIL } from "@/lib/site";

/** Racine du dépôt : app/src/test → app/src → app → racine. */
const RACINE = join(import.meta.dirname, "..", "..", "..");

/** Ce qui PART chez un client ou chez un tiers : code et configuration. */
const EXT = [".ts", ".tsx", ".mjs", ".yml", ".yaml"];

/**
 * Dossiers ignorés. `test` porte des adresses factices (a@…, b@…) qui exercent
 * le parsing ; les autres ne sont pas notre code.
 */
const IGNORE = new Set([
  "test", "node_modules", ".next", ".git", "venv", ".venv", "__pycache__", "dist", "build",
  // Outillage local des sessions Claude (worktrees, snapshots) : des copies du
  // dépôt hors git — les scanner comptait chaque adresse une fois par worktree
  // résiduel, et le test ne passait que sur les machines qui n'en avaient pas.
  ".claude",
]);

/**
 * TOUS les domaines Charlie, y compris ceux qu'on n'utilise plus. C'est le
 * point : les adresses périmées vivent sur les ANCIENS domaines, et ne
 * chercher que le domaine courant revient à ne rien chercher du tout.
 */
const DOMAINES = /[a-zA-Z0-9._%+-]+@charlie[a-z]*\.fr/g;

function fichiers(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (IGNORE.has(entry)) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...fichiers(path));
    else if (EXT.some((e) => entry.endsWith(e))) out.push(path);
  }
  return out;
}

describe("adresse e-mail du produit", () => {
  it("est la seule adresse Charlie écrite dans le dépôt", () => {
    const trouvees = new Map<string, string[]>();
    for (const file of fichiers(RACINE)) {
      for (const m of readFileSync(file, "utf8").matchAll(DOMAINES)) {
        trouvees.set(m[0], [...(trouvees.get(m[0]) ?? []), file.slice(RACINE.length + 1)]);
      }
    }
    const intruses = [...trouvees].filter(([adresse]) => adresse !== SUPPORT_EMAIL);
    expect(intruses.map(([a, f]) => `${a} (${f.join(", ")})`)).toEqual([]);
  });

  it("couvre bien autre chose que app/src (le trou d'origine)", () => {
    // Sans cette garde, le test précédent pourrait rétrécir sans qu'on le voie :
    // il redeviendrait vert en ne lisant plus rien.
    const lus = fichiers(RACINE);
    expect(lus.some((f) => f.includes("/app/scripts/"))).toBe(true);
    expect(lus.some((f) => f.includes("/.github/workflows/"))).toBe(true);
  });

  it("est générique, pas une adresse personnelle", () => {
    expect(SUPPORT_EMAIL).toBe("support@charliefinance.fr");
  });
});
