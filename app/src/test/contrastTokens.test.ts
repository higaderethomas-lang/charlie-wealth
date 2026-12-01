import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

// Garde-fou de contraste sur les tokens de couleur (globals.css).
//
// Les gris de texte `muted` et `muted-2` portent l'essentiel du texte secondaire
// du produit (plusieurs centaines d'usages) et doivent tenir AA sur toutes les
// surfaces. Ce test verrouille ce niveau : un token qu'on
// éclaircit « juste un peu pour faire plus discret » casse la conformité sans que
// rien ne se voie à l'écran.
//
// Le calcul est refait ici en pur TypeScript (oklch → sRGB → luminance relative)
// plutôt que dans un navigateur : un test doit tourner en CI sans Chromium. Les
// valeurs sont calées sur les mesures navigateur (canvas) au centième près.

/** oklch(L C H) → sRGB 0-255. Conversion standard oklab, pas une approximation. */
function oklchToRgb(L: number, C: number, Hdeg: number): [number, number, number] {
  const h = (Hdeg * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;

  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];

  return lin.map((c) => {
    const clamped = Math.min(1, Math.max(0, c));
    const srgb = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, srgb)) * 255);
  }) as [number, number, number];
}

function luminance([r, g, b]: [number, number, number]): number {
  const [R, G, B] = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}

function contrast(fg: [number, number, number], bg: [number, number, number]): number {
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const CSS_PATH = join(__dirname, "..", "app", "globals.css");
const css = readFileSync(CSS_PATH, "utf8");

/** Lit un token `--color-x: oklch(L C H)` dans globals.css. */
function token(name: string): [number, number, number] {
  const re = new RegExp(`--color-${name}:\\s*oklch\\(\\s*([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)\\s*\\)`);
  const m = css.match(re);
  if (!m) throw new Error(`token --color-${name} introuvable dans globals.css`);
  return oklchToRgb(Number(m[1]), Number(m[2]), Number(m[3]));
}

const AA = 4.5;

describe("la conversion oklch est fidèle au rendu du navigateur", () => {
  it("retrouve les ratios mesurés au canvas", () => {
    // Repères calculés sur la palette verte (mêmes tokens que globals.css, même
    // conversion oklch → sRGB que ci-dessus).
    // Si cette assertion casse, c'est la conversion qui est fausse, pas les
    // tokens : ne pas « corriger » les tokens pour la faire passer.
    expect(contrast(token("muted"), token("paper"))).toBeCloseTo(5.71, 1);
    expect(contrast(token("ink"), token("paper"))).toBeCloseTo(19.59, 0);
    expect(contrast(token("ink-2"), token("cream"))).toBeCloseTo(9.75, 1);
  });
});

describe("les gris de texte tiennent AA sur les surfaces où ils se posent", () => {
  // muted porte des libellés partout, y compris sur la surface enfoncée.
  const surfacesTexte = ["paper", "cream", "paper-2", "paper-3"] as const;

  for (const surface of surfacesTexte) {
    it(`muted sur ${surface}`, () => {
      const r = contrast(token("muted"), token(surface));
      expect(r, `${r.toFixed(2)}:1, seuil ${AA}`).toBeGreaterThanOrEqual(AA);
    });

    it(`ink-2 sur ${surface}`, () => {
      expect(contrast(token("ink-2"), token(surface))).toBeGreaterThanOrEqual(AA);
    });

    it(`ink sur ${surface}`, () => {
      expect(contrast(token("ink"), token(surface))).toBeGreaterThanOrEqual(AA);
    });
  }

  // muted-2 porte les placeholders. Les champs de saisie sont sur paper, paper-2 ou
  // cream ; aucun n'est sur paper-3, la surface enfoncée.
  for (const surface of ["paper", "cream", "paper-2"] as const) {
    it(`muted-2 sur ${surface}`, () => {
      const r = contrast(token("muted-2"), token(surface));
      expect(r, `${r.toFixed(2)}:1, seuil ${AA}`).toBeGreaterThanOrEqual(AA);
    });
  }
});

describe("les tokens de statut tiennent AA, y compris sur leur propre fond doux", () => {
  // `ok` et `warn` ne se mesurent pas sur `paper` seulement : il faut aussi
  // `paper-3`, et surtout le `-soft` de leur propre famille, qui porte les
  // pastilles d'enveloppe du tableau de fonds (des centaines sur un seul écran
  // de résultats).
  const surfaces = ["paper", "cream", "paper-2", "paper-3"] as const;

  for (const statut of ["ok", "warn", "danger"] as const) {
    for (const surface of surfaces) {
      it(`${statut} sur ${surface}`, () => {
        const r = contrast(token(statut), token(surface));
        expect(r, `${r.toFixed(2)}:1, seuil ${AA}`).toBeGreaterThanOrEqual(AA);
      });
    }

    it(`${statut} sur ${statut}-soft`, () => {
      const r = contrast(token(statut), token(`${statut}-soft`));
      expect(r, `${r.toFixed(2)}:1, seuil ${AA}`).toBeGreaterThanOrEqual(AA);
    });
  }

  it("accent-ink sur accent-soft", () => {
    const r = contrast(token("accent-ink"), token("accent-soft"));
    expect(r, `${r.toFixed(2)}:1, seuil ${AA}`).toBeGreaterThanOrEqual(AA);
  });
});

describe("aucune classe de couleur ne pointe vers un token qui n'existe pas", () => {
  it("tout text-*/bg-*/border-* de tonalité est déclaré dans globals.css", () => {
    // Tailwind ne génère rien pour un token absent (`text-warn-dark`, par
    // exemple) : le texte hérite de l'encre, et « Offensif » (SRI 5–7) s'afficherait
    // moins alarmant que « Dynamique ». L'erreur est muette, d'où cette garde.
    const declares = new Set(
      [...css.matchAll(/--color-([a-z0-9-]+):/g)].map((m) => m[1]),
    );
    // Familles de tonalité du produit. On ne vise pas les couleurs Tailwind
    // natives (`text-white`, `bg-black`…), qui ne passent pas par nos tokens.
    const familles = ["ink", "muted", "accent", "brown", "ok", "warn", "danger", "paper", "cream", "line"];
    const motif = new RegExp(
      `\\b(?:text|bg|border|border-l|fill|stroke|accent|ring|divide|from|to|via)-(${familles.join("|")})(-[a-z0-9-]+)?\\b`,
      "g",
    );

    const racine = join(__dirname, "..");
    const coupables: string[] = [];
    const parcourir = (dir: string) => {
      for (const entree of readdirSync(dir)) {
        if (entree === "node_modules" || entree === "test") continue;
        const chemin = join(dir, entree);
        if (statSync(chemin).isDirectory()) { parcourir(chemin); continue; }
        if (!/\.tsx?$/.test(entree)) continue;
        const contenu = readFileSync(chemin, "utf8");
        for (const m of contenu.matchAll(motif)) {
          const nom = m[1] + (m[2] ?? "");
          // `bg-paper-2/30`, `border-accent/20` : l'opacité n'est pas un token.
          const base = nom.split("/")[0];
          if (!declares.has(base)) {
            coupables.push(`${chemin.replace(racine, "src")} → ${m[0]} (--color-${base} absent)`);
          }
        }
      }
    };
    parcourir(racine);

    expect([...new Set(coupables)], `token(s) inexistant(s) : ${[...new Set(coupables)].join(" | ")}`).toEqual([]);
  });
});

describe("la hiérarchie des gris reste dans l'ordre", () => {
  it("va du plus dense au plus discret", () => {
    // Un token de texte plus clair que le suivant inverserait la hiérarchie : le
    // texte tertiaire deviendrait plus lisible que le secondaire.
    const l = (n: string) => luminance(token(n));
    expect(l("ink")).toBeLessThan(l("ink-2"));
    expect(l("ink-2")).toBeLessThan(l("muted"));
    expect(l("muted")).toBeLessThanOrEqual(l("muted-2"));
  });

  it("garde les bordures plus claires que le texte le plus discret", () => {
    // Si une bordure devenait plus foncée qu'un gris de texte, c'est qu'on aurait
    // confondu les deux familles de tokens.
    expect(luminance(token("muted-2"))).toBeLessThan(luminance(token("line")));
  });
});

describe("un survol qui teinte le fond teinte aussi l'encre", () => {
  it("aucun `hover:bg-accent-soft` ne laisse un gris de texte derrière lui", () => {
    // `accent-soft` n'est PAS une surface de texte courant : la couleur qu'on y
    // pose est `accent-ink` (7,76:1), et c'est ce que vérifie déjà « accent-ink
    // sur accent-soft » plus haut. Écrire `text-muted hover:bg-accent-soft` sans
    // changer l'encre ferait tomber le gris à 3,99:1 au survol, sous le plancher.
    //
    // 🛑 On corrige l'EMPLOI, pas le token. `muted` tient AA sur les quatre
    // surfaces de texte (paper, cream, paper-2, paper-3) ; l'assombrir pour deux
    // survols changerait l'apparence des 492 `text-muted` du produit. C'est le
    // même raisonnement qui exclut `muted-2` de `paper-3` plus haut : on teste
    // et on corrige les couples réellement employés.
    const racine = join(__dirname, "..");
    const coupables: string[] = [];

    const parcourir = (dir: string) => {
      for (const entree of readdirSync(dir)) {
        if (entree === "node_modules" || entree === "test") continue;
        const chemin = join(dir, entree);
        if (statSync(chemin).isDirectory()) { parcourir(chemin); continue; }
        if (!/\.tsx?$/.test(entree)) continue;
        for (const ligne of readFileSync(chemin, "utf8").split("\n")) {
          if (!/hover:bg-accent-soft/.test(ligne)) continue;
          // La classe d'encre et le survol doivent vivre dans le même littéral :
          // on regarde la ligne, c'est là que Tailwind les assemble.
          if (/\btext-muted(-2)?\b/.test(ligne) && !/hover:text-/.test(ligne)) {
            coupables.push(`${chemin.replace(racine, "src")} → ${ligne.trim().slice(0, 80)}`);
          }
        }
      }
    };
    parcourir(racine);

    expect(
      coupables,
      `ajouter hover:text-accent-ink : ${coupables.join(" | ")}`,
    ).toEqual([]);
  });
});

describe("aucun token de bordure ne sert de couleur de texte", () => {
  it("ni text-line ni text-line-soft dans les composants", () => {
    // `text-line` mesurait 1,54:1 sur la landing. Une bordure n'est pas un gris de
    // texte : pour du texte en retrait, le plancher est muted-2.
    const racine = join(__dirname, "..");
    const coupables: string[] = [];

    const parcourir = (dir: string) => {
      for (const entree of readdirSync(dir)) {
        if (entree === "node_modules" || entree === "test") continue;
        const chemin = join(dir, entree);
        if (statSync(chemin).isDirectory()) {
          parcourir(chemin);
          continue;
        }
        if (!/\.tsx?$/.test(entree)) continue;
        const contenu = readFileSync(chemin, "utf8");
        if (/\btext-line(-soft)?\b/.test(contenu)) {
          coupables.push(chemin.replace(racine, "src"));
        }
      }
    };
    parcourir(racine);

    expect(coupables, `à remplacer par text-muted-2 : ${coupables.join(", ")}`).toEqual([]);
  });
});
