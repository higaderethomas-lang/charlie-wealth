import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  CLES_TRAVAIL,
  CLES_CABINET,
  EVT_RESET_TRAVAIL,
  resetTravail,
} from "@/lib/dossier";

// La frontière entre ce qui est effacé par un prompt et ce qui ne l'est jamais.
// Se tromper de côté coûte cher dans les deux sens : laisser survivre un réglage
// de sujet fausse en silence tout ce qui suit, effacer un réglage de cabinet
// oblige à reparamétrer le cabinet à chaque nouveau client.

const TRAVAIL = [...CLES_TRAVAIL.local, ...CLES_TRAVAIL.session];

describe("classement des clés de stockage", () => {
  it("aucune clé n'est des deux côtés", () => {
    const cabinet = new Set<string>(CLES_CABINET);
    expect(TRAVAIL.filter((k) => cabinet.has(k))).toEqual([]);
  });

  it("aucune clé n'est déclarée deux fois", () => {
    expect(new Set(TRAVAIL).size).toBe(TRAVAIL.length);
    expect(new Set(CLES_CABINET).size).toBe(CLES_CABINET.length);
  });

  /**
   * La garde qui compte : une clé de stockage ajoutée au produit et oubliée ici
   * resterait du côté qui SURVIT, sans que rien ne le signale — exactement le
   * défaut qu'on vient de corriger, réintroduit par la porte de derrière.
   */
  it("toute clé de stockage du produit est classée d'un côté ou de l'autre", () => {
    const racine = join(__dirname, "..");
    const connues = new Set<string>([...TRAVAIL, ...CLES_CABINET]);
    const oubliees = new Map<string, string>();

    const parcourir = (dir: string) => {
      for (const entree of readdirSync(dir)) {
        const chemin = join(dir, entree);
        if (statSync(chemin).isDirectory()) {
          // Les tests sèment des clés à eux ; `dossier.ts` EST le classement.
          if (entree === "test") continue;
          parcourir(chemin);
          continue;
        }
        if (!/\.tsx?$/.test(entree) || chemin.endsWith("lib/dossier.ts")) continue;
        const source = readFileSync(chemin, "utf8");
        // Clés réellement posées ou lues dans un stockage du navigateur.
        for (const m of source.matchAll(
          /(?:local|session)Storage\.(?:getItem|setItem|removeItem)\(\s*([A-Za-z_$][\w$]*)/g,
        )) {
          const nom = m[1];
          // La constante est déclarée dans le même fichier : on lit sa valeur.
          const decl = source.match(
            new RegExp(`(?:const|let)\\s+${nom}\\s*=\\s*["'\`]([^"'\`]+)["'\`]`),
          );
          if (decl && !connues.has(decl[1])) oubliees.set(decl[1], chemin.replace(racine, "src"));
        }
      }
    };
    parcourir(racine);

    expect(
      [...oubliees].map(([cle, ou]) => `${cle} (${ou})`),
      "clé de stockage non classée : la ranger dans CLES_TRAVAIL ou CLES_CABINET",
    ).toEqual([]);
  });
});

describe("resetTravail", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("efface tout le travail en cours, des deux stockages", () => {
    for (const k of CLES_TRAVAIL.local) localStorage.setItem(k, "x");
    for (const k of CLES_TRAVAIL.session) sessionStorage.setItem(k, "x");

    resetTravail();

    for (const k of CLES_TRAVAIL.local) expect(localStorage.getItem(k), k).toBeNull();
    for (const k of CLES_TRAVAIL.session) expect(sessionStorage.getItem(k), k).toBeNull();
  });

  it("ne touche JAMAIS aux réglages du cabinet", () => {
    // Les effacer obligerait à reparamétrer le cabinet à chaque nouveau client :
    // exactement la ressaisie que le produit cherche à supprimer.
    for (const k of CLES_CABINET) {
      localStorage.setItem(k, "cabinet");
      sessionStorage.setItem(k, "cabinet");
    }

    resetTravail();

    for (const k of CLES_CABINET) {
      expect(localStorage.getItem(k), k).toBe("cabinet");
      expect(sessionStorage.getItem(k), k).toBe("cabinet");
    }
  });

  it("prévient les paniers montés au layout, qui ne sont pas démontés", () => {
    const vu = vi.fn();
    window.addEventListener(EVT_RESET_TRAVAIL, vu);
    resetTravail();
    window.removeEventListener(EVT_RESET_TRAVAIL, vu);
    expect(vu).toHaveBeenCalledTimes(1);
  });

  it("un stockage indisponible ne fait pas échouer la demande", () => {
    // Mode privé, quota plein : le nettoyage est un confort, jamais un blocage.
    vi.stubGlobal("localStorage", {
      removeItem: () => {
        throw new Error("indisponible");
      },
    });
    expect(() => resetTravail()).not.toThrow();
  });
});
