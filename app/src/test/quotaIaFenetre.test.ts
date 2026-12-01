import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

// Quota IA atteint : aucun écran ne doit afficher « rate_limited » à un conseiller.
//
// Le piège tient en deux conventions opposées sur le même champ. Les routes
// mettent une PHRASE FRANÇAISE dans `error` (« Aucune demande à analyser ») et
// le code machine dans `code` ; le limiteur partagé (`aiRateLimit`) fait
// l'inverse : le code dans `error`, la phrase dans `message`. Un écran qui relaie
// `error` sans regarder qui répond tombe juste ou faux selon le cas.
//
// Le produit a une réponse dessinée pour ce moment : `RateLimitDialog`, montée au
// layout, déclenchée par `handledRateLimit`, à brancher sur chaque point d'entrée
// IA. Cette garde tient le compte : un appel neuf
// vers une route limitée sans la fenêtre est un écran qui, le jour du quota,
// affichera un code machine à un conseiller.

/** Routes protégées par `aiRateLimit` : ce sont elles qui peuvent rendre 429. */
const ROUTES_IA = [
  "/api/dici/parse",
  "/api/parse-profile",
  "/api/parse",
  "/api/portfolio/brief",
  "/api/portfolio/review",
  "/api/releve",
];

/**
 * Appelants dispensés de la fenêtre, et pourquoi.
 *
 * Dispenser est une décision : la question est « que voit le conseiller au
 * moment du quota ? ». Si la réponse est « un écran qui ne dit rien d'utile »,
 * le fichier n'a rien à faire ici.
 */
const DISPENSES = new Map<string, string>();

/** Fichiers client (hors tests) qui appellent une route IA en `fetch`. */
function appelantsIa(racine: string): Map<string, string> {
  const out = new Map<string, string>();
  const parcourir = (dir: string) => {
    for (const entree of readdirSync(dir)) {
      const chemin = join(dir, entree);
      if (statSync(chemin).isDirectory()) {
        if (entree === "test" || entree === "api" || entree === "node_modules") continue;
        parcourir(chemin);
        continue;
      }
      if (!/\.tsx?$/.test(entree)) continue;
      const source = readFileSync(chemin, "utf8");
      const touche = ROUTES_IA.find((r) => source.includes(`"${r}"`) || source.includes(`'${r}'`));
      if (touche) out.set(chemin.slice(racine.length + 1), source);
    }
  };
  parcourir(racine);
  return out;
}

describe("la fenêtre de quota est branchée partout où un 429 peut tomber", () => {
  const racine = join(__dirname, "..");
  const appelants = appelantsIa(racine);

  it("trouve bien les appelants (sinon la garde ne garde rien)", () => {
    // Un renommage de route rendrait la liste vide et le test vert à tort.
    expect(appelants.size).toBeGreaterThanOrEqual(3);
  });

  it("chaque appelant déclenche la fenêtre, ou est dispensé nommément", () => {
    const nus: string[] = [];
    for (const [fichier, source] of appelants) {
      if (DISPENSES.has(fichier)) continue;
      if (!source.includes("handledRateLimit")) nus.push(fichier);
    }
    expect(nus, "appellent une route IA sans traiter le 429").toEqual([]);
  });

  it("aucune dispense ne survit à la disparition de son fichier", () => {
    // Une dispense oubliée couvrirait un jour un fichier recréé pour autre chose.
    const orphelines = [...DISPENSES.keys()].filter((f) => !appelants.has(f));
    expect(orphelines, "dispenses sans appelant correspondant").toEqual([]);
  });
});

describe("aucun code machine ne peut atteindre l'écran", () => {
  const racine = join(__dirname, "..");

  it("personne n'affiche `error` sans regarder `message` d'abord", () => {
    // `error` porte une phrase chez les routes et un code chez le limiteur. Le
    // lire seul, c'est parier sur l'émetteur ; `message ?? error` est juste dans
    // les deux cas, et le tri du 429 en amont retire le seul cas de code.
    const coupables: string[] = [];
    const parcourir = (dir: string) => {
      for (const entree of readdirSync(dir)) {
        const chemin = join(dir, entree);
        if (statSync(chemin).isDirectory()) {
          if (entree === "test" || entree === "api" || entree === "node_modules") continue;
          parcourir(chemin);
          continue;
        }
        if (!/\.tsx?$/.test(entree)) continue;
        const source = readFileSync(chemin, "utf8");
        // Un `?.error` / `.error` posé NU dans un setter d'affichage.
        for (const m of source.matchAll(
          /set[A-Za-z]*(?:Error|Note|Msg|Message)\(\s*[a-zA-Z_$][\w$]*\??\.error\s*[),]/g,
        )) {
          coupables.push(`${chemin.slice(racine.length + 1)} : ${m[0].trim()}`);
        }
      }
    };
    parcourir(racine);
    expect(coupables, "affiche `error` sans repli sur `message`").toEqual([]);
  });
});
