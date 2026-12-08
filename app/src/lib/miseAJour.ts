// Mise à jour de l'outil depuis le dépôt GitHub du club, sans terminal.
// L'outil a été installé par `git clone` (ou par le lanceur) : on compare avec la
// version publiée, puis on la récupère (`git pull --ff-only`). Une installation sans
// git (archive ZIP) ne se met pas à jour d'ici : on le dit.
import { execFile } from "node:child_process";
import { join } from "node:path";

export type Executer = (args: string[]) => Promise<string>;

/** Racine du dépôt : le dossier au-dessus de `app/`. */
export const RACINE = join(process.cwd(), "..");

export const executerGit: Executer = (args) =>
  new Promise((ok, ko) => {
    execFile("git", args, { cwd: RACINE, timeout: 60_000 }, (err, stdout) => (err ? ko(err) : ok(String(stdout).trim())));
  });

export type EtatVersion = {
  /** Installé par git : la mise à jour depuis l'outil est possible. */
  git: boolean;
  /** Identifiant court et date de la version installée. */
  commit: string | null;
  date: string | null;
  /** Nombre de mises à jour publiées et pas encore récupérées ; null si GitHub ne répond pas. */
  enRetard: number | null;
};

export async function etatVersion(git: Executer = executerGit): Promise<EtatVersion> {
  let commit: string;
  let date: string;
  try {
    [commit, date] = (await git(["log", "-1", "--format=%h%n%cI"])).split("\n");
  } catch {
    return { git: false, commit: null, date: null, enRetard: null };
  }
  let enRetard: number | null = null;
  try {
    await git(["fetch", "--quiet"]);
    // Branche suivie, sinon la branche principale publiée.
    const cible = await git(["rev-parse", "--abbrev-ref", "@{u}"]).catch(() => "origin/main");
    enRetard = Number(await git(["rev-list", "--count", `HEAD..${cible}`]));
    if (!Number.isFinite(enRetard)) enRetard = null;
  } catch {
    enRetard = null;
  }
  return { git: true, commit, date, enRetard };
}

export type ResultatMiseAJour =
  | { ok: true; aRelancer: boolean }
  | { ok: false; code: "sans_git" | "modifications_locales" | "echec"; message: string };

/**
 * Récupère la version publiée. `aRelancer` : il faut fermer et relancer l'outil,
 * parce que les dépendances ont changé (le lanceur les installe au démarrage) ou
 * parce que l'outil tourne en version de production, qui ne voit pas le nouveau
 * code avant d'être refaite (le lanceur la refait au démarrage).
 */
export async function mettreAJour(
  git: Executer = executerGit,
  production = process.env.NODE_ENV === "production",
): Promise<ResultatMiseAJour> {
  let avant: string;
  try {
    avant = await git(["rev-parse", "HEAD"]);
  } catch {
    return {
      ok: false,
      code: "sans_git",
      message: "Cette installation ne se met pas à jour d'ici. Téléchargez la nouvelle version depuis GitHub.",
    };
  }
  try {
    const modifs = await git(["status", "--porcelain", "--untracked-files=no"]);
    if (modifs) {
      return {
        ok: false,
        code: "modifications_locales",
        message: "Des fichiers de l'outil ont été modifiés sur cet ordinateur : la mise à jour les écraserait. Elle n'a pas été faite.",
      };
    }
    await git(["pull", "--ff-only", "--quiet"]);
    const changes = await git(["diff", "--name-only", avant, "HEAD", "--", "app/package-lock.json"]);
    if (production) return { ok: true, aRelancer: (await git(["rev-parse", "HEAD"])) !== avant };
    return { ok: true, aRelancer: changes !== "" };
  } catch {
    return { ok: false, code: "echec", message: "La mise à jour n'a pas pu être faite. Vérifiez la connexion et recommencez." };
  }
}
