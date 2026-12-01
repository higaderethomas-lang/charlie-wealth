import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Outil sans authentification ni limite d'appels IA : il ne doit répondre qu'à la
// machine du conseiller. Next écoute par défaut sur 0.0.0.0, donc sur tout le réseau
// local (bureau partagé, café) : n'importe qui pourrait lire la base ou consommer la
// clé d'IA. Qui veut l'exposer le fait sciemment, avec `-H`.
describe("écoute locale", () => {
  const scripts = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")).scripts;

  it.each(["dev", "start"])("`npm run %s` n'écoute que 127.0.0.1", (nom) => {
    expect(scripts[nom]).toMatch(/-H 127\.0\.0\.1\b/);
  });
});
