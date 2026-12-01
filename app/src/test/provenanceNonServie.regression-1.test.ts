import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// `data_source` et `field_sources` (la provenance de chaque champ d'un fonds,
// « morningstar » compris) ne partent ni dans la réponse de `/api/funds/[isin]` ni dans
// les props de la fiche `/fonds/[isin]`, donc jamais dans le HTML public et indexé de
// chaque fiche. Aucun écran ne les lit. Elles restent en base, jamais servies.
//
// Garde structurelle sur les sources, comme `routeGuards` : elle couvre aussi une route
// ou une page qui n'existe pas encore.

const SRC = join(process.cwd(), "src");

function fichiers(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) out.push(...fichiers(full));
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(full);
  }
  return out;
}

describe("la provenance des données de fonds ne sort pas du serveur", () => {
  const servis = fichiers(join(SRC, "app"));

  it("aucune route ni page ne lit `field_sources` ni `data_source`", () => {
    const fautifs = servis.filter((f) => /\b(field_sources|data_source)\b/.test(readFileSync(f, "utf8")));
    expect(fautifs).toEqual([]);
  });
});
