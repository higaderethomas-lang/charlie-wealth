import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

// /resultat/[token] ne doit pas rendre 500 : CHAQUE lien envoyé par mail mènerait à une
// page d'erreur.
//
// Le piège : la page est rendue sur le serveur ; appeler `btnClass()`, exporté par
// `components/ui/Btn.tsx`, un module marqué `"use client"`, est refusé par React :
// « Attempted to call btnClass() from the server but btnClass is on the client. »
//
// CE QUI REND CE DÉFAUT DANGEREUX : ni `tsc` ni les tests unitaires ne le voient. Le
// type est correct, l'import est correct, le composant existe. Seul le rendu réel
// échoue, à la première ouverture de la page dans un navigateur.
//
// Le correctif : les fabriques de classes vivent dans `components/ui/controlStyles.ts`,
// SANS directive client, et restent réexportées par Btn et Chip pour les appelants
// clients. Ce test garde les deux moitiés de ce correctif.

const SRC = join(process.cwd(), "src");

function fichiers(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) fichiers(p, out);
    else if (/\.tsx?$/.test(e)) out.push(p);
  }
  return out;
}

/** Un fichier est-il un module client (directive en tête, avant tout code). */
function estClient(source: string): boolean {
  return /^\s*(["'])use client\1/.test(source);
}

describe("les pages serveur n'appellent pas de fonction d'un module client", () => {
  const pages = fichiers(join(SRC, "app")).filter(
    (f) => /\/(page|layout|route)\.tsx?$/.test(f) && !estClient(readFileSync(f, "utf8")),
  );

  it("trouve bien des pages serveur (le test ne doit pas passer à vide)", () => {
    expect(pages.length).toBeGreaterThan(5);
  });

  it.each([
    ["btnClass", "@/components/ui/Btn"],
    ["chipClass", "@/components/ui/Chip"],
  ])(
    "aucune page serveur n'importe %s depuis %s",
    (fonction, moduleClient) => {
      const coupables = pages.filter((f) => {
        const src = readFileSync(f, "utf8");
        if (!src.includes(fonction)) return false;
        // L'import doit venir de controlStyles, jamais du composant client.
        const re = new RegExp(
          `import\\s*\\{[^}]*\\b${fonction}\\b[^}]*\\}\\s*from\\s*["']${moduleClient}["']`,
        );
        return re.test(src);
      });
      expect(coupables.map((f) => f.replace(SRC, ""))).toEqual([]);
    },
  );

  it("controlStyles n'est PAS un module client, sinon le correctif ne corrige rien", () => {
    const src = readFileSync(join(SRC, "components/ui/controlStyles.ts"), "utf8");
    expect(estClient(src)).toBe(false);
  });

  it("Btn et Chip réexportent les fabriques, pour ne rien casser côté client", () => {
    // Sans ces réexports, les dizaines d'appelants clients existants casseraient, et la
    // tentation serait de tout réimporter à la main dans chaque fichier.
    for (const f of ["Btn.tsx", "Chip.tsx"]) {
      const src = readFileSync(join(SRC, "components/ui", f), "utf8");
      expect(src).toMatch(/export\s*\{\s*\w*[cC]lass\s*\}/);
    }
  });
});
