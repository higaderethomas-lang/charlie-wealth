import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

// ─── Garde structurelle : toute table lue s'appelle par son vrai nom ──────────
//
// 🛑 CE QUE CE TEST RATTRAPE, RIEN D'AUTRE NE LE VOIT. Un nom de table est une CHAÎNE :
// `db.from("funds")` compile, se type, et passe toute la suite de tests — les
// modules qui touchent la base y sont montés en double. L'erreur n'apparaît qu'à
// l'exécution, en production, sous la forme d'un `relation "funds" does not exist` que
// la route transforme en 500 muet.
//
// Exemple : une route qui interroge `funds`, alors que toutes les tables de ce projet
// portent le préfixe `investissement_`. `tsc`, les tests et le build restent verts ;
// seul un appel réel à la base le montre.
//
// La base est PARTAGÉE avec d'autres applications : le
// préfixe n'est pas une convention d'esthétique, c'est ce qui sépare nos tables de celles
// des voisins. Une requête sans préfixe ne lit pas la mauvaise table — elle n'en lit
// aucune, ou pire, celle de quelqu'un d'autre.

const SRC = join(process.cwd(), "src");

function fichiersSource(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    // Les tests posent des doubles avec des noms libres : ils ne parlent pas à la base.
    if (entry.isDirectory() && entry.name !== "test") out.push(...fichiersSource(full));
    else if (/\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

/**
 * Tables citées dans un fichier qui parle à la base locale.
 *
 * Le filtre sur l'import est ce qui rend le test utilisable : `.from()` existe ailleurs
 * (`pptxgenjs` en a un), et sans ce filtre la garde crierait sur du code qui ne touche
 * aucune base.
 *
 * 🛑 LES APPELS LES PLUS CHAUDS NE PASSENT PAS DE LITTÉRAL. `api/funds/route.ts` fait
 * `.from(VIEW)` et `.from(sortSource)`, `allocationService.ts` fait `.from(VIEW)` — soit
 * le screener et le moteur d'allocation, précisément les deux modules où se tromper de
 * table coûterait le plus cher. Une garde qui ne lit que les littéraux les laisse
 * entièrement dehors (tous les appels de ces deux fichiers lui échapperaient). On résout donc aussi les constantes déclarées dans le MÊME fichier, qui
 * est la forme que prend le nom de table quand il sert plusieurs fois.
 *
 * Ce qui reste hors de portée, et qui est assumé : un nom construit à l'exécution
 * (concaténation, valeur venant d'un autre module). Aucun n'existe aujourd'hui, et ce
 * test le fait remarquer en comptant les `.from(identifiant)` qu'il n'a pas su résoudre.
 */
/** Un fichier parle-t-il à la base locale ? */
function parleALaBase(source: string): boolean {
  return /from\s+"@\/lib\/db"/.test(source);
}

/** `Buffer.from(buf)` n'est pas une requête. On écarte les `.from` des types natifs. */
const NON_SUPABASE = new Set(["Buffer", "Array", "Object", "Set", "Map", "Date", "String"]);

function tablesDe(source: string): { resolues: string[]; irresolues: string[] } {
  if (!parleALaBase(source)) return { resolues: [], irresolues: [] };

  const constantes = new Map<string, string>();
  for (const m of source.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*"([^"]+)"/g)) {
    constantes.set(m[1], m[2]);
  }
  // `const x = cond ? A : B` — les deux branches comptent, c'est le motif de `sortSource`.
  for (const m of source.matchAll(
    /\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*[^;\n]*\?\s*([A-Za-z_$][\w$]*|"[^"]+")\s*:\s*([A-Za-z_$][\w$]*|"[^"]+")/g,
  )) {
    for (const branche of [m[2], m[3]]) {
      const val = branche.startsWith('"') ? branche.slice(1, -1) : constantes.get(branche);
      if (val) constantes.set(`${m[1]}::${branche}`, val);
    }
  }

  const resolues: string[] = [];
  const irresolues: string[] = [];
  for (const m of source.matchAll(
    /(?:([A-Za-z_$][\w$]*)\s*)?\.from\(\s*(?:"([^"]+)"|([A-Za-z_$][\w$]*))\s*\)/g,
  )) {
    if (m[1] && NON_SUPABASE.has(m[1])) continue;
    if (m[2] !== undefined) {
      resolues.push(m[2]);
      continue;
    }
    const nom = m[3];
    const directes = constantes.get(nom);
    const ternaires = [...constantes.entries()]
      .filter(([k]) => k.startsWith(`${nom}::`))
      .map(([, v]) => v);
    if (directes) resolues.push(directes);
    if (ternaires.length) resolues.push(...ternaires);
    if (!directes && !ternaires.length) irresolues.push(nom);
  }
  return { resolues, irresolues };
}

/** Vues et tables hors de notre espace de noms, listées une par une et en connaissance de cause. */
const HORS_PREFIXE = new Set<string>(["parametres"]); // réglages locaux du CGP (migration 001)

describe("noms des tables de la base locale", () => {
  const fichiers = fichiersSource(SRC).map((f) => {
    const { resolues, irresolues } = tablesDe(readFileSync(f, "utf8"));
    return { nom: relative(SRC, f).split(sep).join("/"), tables: resolues, irresolues };
  });

  it("trouve bien des requêtes (le test ne doit pas passer à vide)", () => {
    const total = fichiers.reduce((n, f) => n + f.tables.length, 0);
    expect(total).toBeGreaterThan(20);
  });

  it("préfixe chaque table par `investissement_`", () => {
    const fautives = fichiers.flatMap((f) =>
      f.tables
        .filter((t) => !t.startsWith("investissement_") && !HORS_PREFIXE.has(t))
        .map((t) => `${f.nom} → ${t}`),
    );
    expect(fautives, `tables hors de l'espace de noms du projet :\n${fautives.join("\n")}`).toEqual(
      [],
    );
  });

  it("couvre le screener et le moteur d'allocation, qui passent par une constante", () => {
    // Sans la résolution des constantes, ces deux fichiers ne contribuaient AUCUNE table à
    // la garde. Le test échouerait donc silencieusement à protéger ce qui compte le plus —
    // et c'est le genre de régression qu'un refactor introduit sans le vouloir.
    for (const chemin of ["app/api/funds/route.ts", "lib/allocationService.ts"]) {
      const f = fichiers.find((x) => x.nom === chemin);
      expect(f, `${chemin} introuvable`).toBeDefined();
      expect(f!.tables.length, `${chemin} : aucune table résolue`).toBeGreaterThan(0);
      expect(f!.tables.every((t) => t.startsWith("investissement_"))).toBe(true);
    }
  });

  it("chaque table lue existe dans db/schema.sql", () => {
    const migrations = readdirSync(join(process.cwd(), "db", "migrations"))
      .filter((n) => n.endsWith(".sql"))
      .map((n) => readFileSync(join(process.cwd(), "db", "migrations", n), "utf8"))
      .join("\n")
      .replace(/CREATE TABLE IF NOT EXISTS ([a-z_0-9]+) /g, 'CREATE TABLE IF NOT EXISTS "public"."$1" ');
    const schema = readFileSync(join(process.cwd(), "db", "schema.sql"), "utf8") + "\n" + migrations;
    const connues = new Set(
      [...schema.matchAll(/CREATE (?:TABLE IF NOT EXISTS|OR REPLACE VIEW|MATERIALIZED VIEW(?: IF NOT EXISTS)?|VIEW) "public"\."([a-z_0-9]+)"/g)].map((m) => m[1]),
    );
    const inconnues = fichiers.flatMap((f) => f.tables.filter((t) => !connues.has(t)).map((t) => `${f.nom} → ${t}`));
    expect(inconnues).toEqual([]);
  });

  it("ne laisse aucun nom de table irrésolu", () => {
    // Un nom construit à l'exécution échapperait à la garde sans qu'elle le dise. Elle le
    // dit. Si un tel cas devient légitime un jour, c'est ici qu'on l'inscrira — pas en
    // silence.
    const opaques = fichiers.flatMap((f) => f.irresolues.map((n) => `${f.nom} → .from(${n})`));
    expect(
      opaques,
      `noms de table que la garde n'a pas pu résoudre :\n${opaques.join("\n")}`,
    ).toEqual([]);
  });
});
