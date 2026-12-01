import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

// « Pas de cadratin (—) dans le texte visible. » C'est une règle DURE de
// `design.md` (principe 3 et section 1). Une règle d'écriture qu'aucun test ne
// tient se re-casse à chaque écran neuf.
//
// Ce que la garde vise : les chaînes qui finissent SOUS LES YEUX d'un
// utilisateur — libellés, messages d'erreur, textes d'aide, notes du moteur.
//
// Ce qu'elle ne vise pas :
//   — les commentaires de code, qui sont de la documentation interne (la charte
//     tolère explicitement le cadratin dans les docs) ;
//   — les prompts envoyés à un modèle, qui ne sont pas de l'interface : le
//     cadratin y sépare une consigne de son explication, et le retirer
//     dégraderait des instructions rodées pour un bénéfice nul.

/**
 * Fichiers dont les chaînes s'adressent à un MODÈLE, jamais à un humain.
 * Ajouter un fichier ici est une décision, pas un contournement : la question à
 * se poser est « cette chaîne peut-elle apparaître à l'écran ? ». Si oui, elle
 * n'a rien à faire dans cette liste.
 */
const PROMPTS = new Set([
  "app/api/releve/route.ts",
  "lib/allocationReview.ts",
  "lib/claude.ts",
  "lib/portfolioBrief.ts",
  "lib/simulateurs/parse.ts",
]);

/** Retire commentaires de bloc et de ligne : seul le code reste. */
function sansCommentaires(source: string): string {
  const sansBloc = source.replace(/\/\*[\s\S]*?\*\//g, "");
  return sansBloc
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("//"))
    .join("\n");
}

/**
 * Chaînes littérales d'une ligne et texte JSX contenant un cadratin.
 *
 * On ignore volontairement les gabarits multilignes : ils portent surtout des
 * requêtes SQL et des prompts, et un motif qui les traverse ramasse le
 * commentaire d'à côté plutôt que du texte visible.
 */
function cadratins(code: string): string[] {
  const motifs = [
    /"([^"\n]*—[^"\n]*)"/g,
    /'([^'\n]*—[^'\n]*)'/g,
    /`([^`\n]*—[^`\n]*)`/g,
    />\s*([^<>{}\n]*—[^<>{}\n]*)\s*</g,
  ];
  const out: string[] = [];
  for (const m of motifs) {
    for (const found of code.matchAll(m)) {
      const t = found[1]?.trim();
      if (t) out.push(t);
    }
  }
  return out;
}

describe("aucun cadratin dans le texte visible", () => {
  it("les sources de production n'en portent pas", () => {
    const racine = join(__dirname, "..");
    const coupables: string[] = [];

    const parcourir = (dir: string) => {
      for (const entree of readdirSync(dir)) {
        const chemin = join(dir, entree);
        if (statSync(chemin).isDirectory()) {
          if (entree === "test" || entree === "node_modules") continue;
          parcourir(chemin);
          continue;
        }
        if (!/\.tsx?$/.test(entree) || entree.endsWith(".d.ts")) continue;
        const relatif = chemin.slice(racine.length + 1);
        if (PROMPTS.has(relatif)) continue;

        for (const texte of cadratins(sansCommentaires(readFileSync(chemin, "utf8")))) {
          coupables.push(`${relatif} : « ${texte.slice(0, 90)} »`);
        }
      }
    };
    parcourir(racine);

    expect(coupables, "cadratin interdit dans l'UI (design.md, principe 3)").toEqual([]);
  });

  /**
   * La garde ne vaut que si elle sait encore attraper. Un motif cassé par un
   * refactor rendrait le test vert sur un produit fautif.
   */
  it("attrape bien un cadratin qu'on lui présente", () => {
    expect(cadratins('const m = "un texte — coupable";')).toEqual(["un texte — coupable"]);
    expect(cadratins("<p>visible — donc fautif</p>")).toEqual(["visible — donc fautif"]);
    expect(cadratins("// un commentaire — toléré")).toEqual([]);
  });

  it("ne se déclenche pas sur un commentaire", () => {
    expect(cadratins(sansCommentaires("// doc interne — tolérée\nconst a = 1;"))).toEqual([]);
    expect(cadratins(sansCommentaires("/* bloc — toléré */\nconst a = 1;"))).toEqual([]);
  });
});
