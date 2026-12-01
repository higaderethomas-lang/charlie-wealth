import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

// Les sorties publiques (`/api/funds`, `/api/dici/[isin]`, l'optimiseur et son `detail`,
// affiché tel quel par le studio) ne renvoient jamais le message PostgREST, qui nomme
// tables, vues et colonnes : elles passent par `dbFailure` (lib/apiError). Les routes admin (mot de passe) et jobs (CRON_SECRET),
// authentifiées, gardent leur message : il sert à l'exploitant et aux journaux du job.

const API = join(process.cwd(), "src", "app", "api");

function routes(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) out.push(...routes(full));
    else if (e.name === "route.ts") out.push(full);
  }
  return out;
}

const PUBLIQUES = routes(API).filter((f) => {
  const [racine] = relative(API, f).split(sep);
  return racine !== "admin" && racine !== "jobs";
});

describe("le message d'erreur de la base ne sort pas des routes publiques", () => {
  it("aucune route publique ne sert `xxx.message` d'une erreur de base en JSON", () => {
    const motif = /json\(\s*\{\s*error:\s*\w*(?:[eE]rr|[eE]rror)\.message/;
    const fautives = PUBLIQUES.filter((f) => motif.test(readFileSync(f, "utf8"))).map((f) =>
      relative(API, f),
    );
    expect(fautives).toEqual([]);
  });

  it("l'optimiseur ne met plus le message de la base dans `detail`", () => {
    const source = readFileSync(join(process.cwd(), "src", "lib", "allocationService.ts"), "utf8");
    expect(source).not.toMatch(/unavailable\(\s*\w+(?:\?)?\.error\.message\s*\)/);
  });
});
