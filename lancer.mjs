// Lanceur de Charlie Wealth, appelé par « Lancer Charlie.command » (Mac) et
// « Lancer Charlie.bat » (Windows). Sans dépendance : Node seul suffit.
//
// 1. Récupère la dernière version publiée (si l'outil a été installé par git).
// 2. Installe les dépendances la première fois, et quand elles ont changé.
// 3. Prépare la version de production quand le code a changé (première fois,
//    après une mise à jour) : l'outil démarre ensuite en quelques secondes et
//    répond plus vite qu'en mode développement.
// 4. Démarre l'outil, puis ouvre le navigateur dès qu'il répond.
// Si l'outil tourne déjà, ouvre seulement le navigateur.
//
// `node lancer.mjs --preparer` fait les étapes 1 à 3 puis s'arrête, sans démarrer
// l'outil : c'est ce qu'appelle un assistant (Claude Code) qui installe Charlie
// pour un cabinet (cf. INSTALLATION.md). Le démarrage revient ensuite au fichier
// « Lancer Charlie », dont la fenêtre ne dépend pas de la session de l'assistant.

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RACINE = dirname(fileURLToPath(import.meta.url));
const APP = join(RACINE, "app");
const ADRESSE = "http://127.0.0.1:3000";
const WINDOWS = process.platform === "win32";
const NPM = WINDOWS ? "npm.cmd" : "npm";
export const TEMOIN = join(APP, "node_modules", ".charlie-installe");
export const TEMOIN_CONSTRUCTION = join(APP, ".next", ".charlie-construit");
/** Ce qui entre dans la version de production : un changement ici demande de la refaire. */
const SOURCES = ["src", "db", "public", "package-lock.json", "next.config.ts", "tsconfig.json", "postcss.config.mjs"];

const dire = (m) => console.log(`\n${m}`);

/** Empreinte du fichier des dépendances : elle change quand une mise à jour en apporte. */
export function empreinte(fichier) {
  return createHash("sha256").update(readFileSync(fichier)).digest("hex");
}

/** true quand les dépendances ne sont pas installées, ou plus à jour. */
export function besoinInstallation(lock = join(APP, "package-lock.json"), temoin = TEMOIN) {
  if (!existsSync(temoin)) return true;
  return readFileSync(temoin, "utf8").trim() !== empreinte(lock);
}

/** Empreinte du code (chemins, tailles, dates de modification) : change dès qu'un fichier change. */
export function empreinteCode(app = APP, sources = SOURCES) {
  const h = createHash("sha256");
  const parcourir = (chemin) => {
    if (!existsSync(chemin)) return;
    const st = statSync(chemin);
    if (st.isDirectory()) {
      for (const nom of readdirSync(chemin).sort()) parcourir(join(chemin, nom));
    } else {
      h.update(`${chemin.slice(app.length)}\0${st.size}\0${st.mtimeMs}\n`);
    }
  };
  for (const s of sources) parcourir(join(app, s));
  return h.digest("hex");
}

/** true quand la version de production manque, ou ne correspond plus au code. */
export function besoinConstruction(app = APP, temoin = TEMOIN_CONSTRUCTION) {
  if (!existsSync(join(app, ".next", "BUILD_ID")) || !existsSync(temoin)) return true;
  return readFileSync(temoin, "utf8").trim() !== empreinteCode(app);
}

/** Prépare la version de production si besoin. false si elle n'a pas pu être faite. */
function construire() {
  if (!besoinConstruction()) return true;
  dire("Préparation de Charlie Wealth (une à deux minutes, seulement après une mise à jour)…");
  const avant = empreinteCode();
  const r = spawnSync(NPM, ["run", "build"], { cwd: APP, stdio: "inherit", shell: WINDOWS });
  if (r.status !== 0) return false;
  writeFileSync(TEMOIN_CONSTRUCTION, avant);
  return true;
}

/**
 * Les commits présents seulement sur cet ordinateur ont-ils tous été republiés dans la
 * version en ligne (même auteur, même date ; une réécriture garde les deux et change le
 * reste) ? C'est la trace d'un historique réécrit : la mise à jour peut alors reprendre
 * la version en ligne sans rien perdre.
 */
export function historiqueReecrit(locaux, distants) {
  if (locaux.length === 0) return false;
  const connus = new Set(distants);
  return locaux.every((m) => connus.has(m));
}

const lignesGit = (args) => {
  const r = spawnSync("git", args, { cwd: RACINE, encoding: "utf8", shell: WINDOWS });
  return r.status === 0 ? r.stdout.split("\n").filter(Boolean) : null;
};

/** Après un échec de `git pull --ff-only` : reprend la version en ligne si l'historique a été réécrit. */
function reprendreHistoriqueReecrit() {
  if (spawnSync("git", ["fetch", "--quiet"], { cwd: RACINE, stdio: "inherit", shell: WINDOWS }).status !== 0) return false;
  const locaux = lignesGit(["log", "--format=%an %at", "@{u}..HEAD"]);
  const distants = lignesGit(["log", "--format=%an %at", "@{u}"]);
  if (!locaux || !distants || !historiqueReecrit(locaux, distants)) return false;
  return spawnSync("git", ["reset", "--hard", "--quiet", "@{u}"], { cwd: RACINE, stdio: "inherit", shell: WINDOWS }).status === 0;
}

function mettreAJour() {
  if (!existsSync(join(RACINE, ".git"))) return;
  if (spawnSync("git", ["--version"], { stdio: "ignore", shell: WINDOWS }).status !== 0) return;
  dire("Recherche d'une mise à jour…");
  const modifs = spawnSync("git", ["status", "--porcelain", "--untracked-files=no"], { cwd: RACINE, encoding: "utf8", shell: WINDOWS });
  if (modifs.stdout?.trim()) {
    dire("Des fichiers de l'outil ont été modifiés sur cet ordinateur : pas de mise à jour automatique.");
    return;
  }
  const r = spawnSync("git", ["pull", "--ff-only", "--quiet"], { cwd: RACINE, stdio: "inherit", shell: WINDOWS });
  if (r.status !== 0 && !reprendreHistoriqueReecrit()) dire("Mise à jour impossible pour l'instant (connexion ?). La version installée démarre.");
}

function installer() {
  if (!besoinInstallation()) return;
  dire("Installation des composants. La première fois, comptez quelques minutes…");
  const r = spawnSync(NPM, ["ci", "--no-audit", "--no-fund"], { cwd: APP, stdio: "inherit", shell: WINDOWS });
  if (r.status !== 0) {
    dire("L'installation a échoué. Vérifiez la connexion internet, puis relancez Charlie.");
    process.exit(1);
  }
  writeFileSync(TEMOIN, empreinte(join(APP, "package-lock.json")));
}

/** "preparer" : installer et construire sans démarrer ; "lancer" : le parcours complet. */
export function modeLancement(argv = process.argv.slice(2)) {
  return argv.includes("--preparer") ? "preparer" : "lancer";
}

/** La réponse de la sonde vient-elle de Charlie Wealth (et pas d'un autre logiciel) ? */
export function estCharlie(corps) {
  return !!corps && typeof corps === "object" && corps.app === "charlie-wealth";
}

/** Qui répond à l'adresse de l'outil : "charlie", "autre" (un autre logiciel occupe le port) ou null. */
async function quiRepond() {
  try {
    const r = await fetch(`${ADRESSE}/api/health`, { signal: AbortSignal.timeout(3000) });
    const corps = await r.json().catch(() => null);
    return estCharlie(corps) ? "charlie" : "autre";
  } catch {
    return null;
  }
}

function ouvrirNavigateur() {
  const [cmd, args] = WINDOWS
    ? ["cmd", ["/c", "start", "", ADRESSE]]
    : process.platform === "darwin"
      ? ["open", [ADRESSE]]
      : ["xdg-open", [ADRESSE]];
  spawn(cmd, args, { stdio: "ignore", detached: true }).unref();
}

async function main() {
  if (modeLancement() === "preparer") {
    mettreAJour();
    installer();
    if (!construire()) {
      dire("La préparation a échoué. Le message ci-dessus en donne la raison.");
      process.exit(1);
    }
    dire("Charlie Wealth est installé et prêt à démarrer.");
    return;
  }
  const present = await quiRepond();
  if (present === "charlie") {
    dire("Charlie Wealth tourne déjà : ouverture du navigateur.");
    ouvrirNavigateur();
    return;
  }
  if (present === "autre") {
    dire(
      "Un autre logiciel utilise déjà l'adresse de Charlie Wealth (port 3000). " +
        "Fermez-le, ou redémarrez l'ordinateur, puis relancez Charlie.",
    );
    process.exit(1);
  }
  mettreAJour();
  installer();

  // Si la préparation échoue, l'outil démarre tout de même, en mode développement.
  const production = construire();
  if (!production) dire("La préparation a échoué : Charlie Wealth démarre en mode développement, plus lent.");

  dire("Démarrage de Charlie Wealth. Gardez cette fenêtre ouverte : la fermer arrête l'outil.");
  const serveur = spawn(NPM, ["run", production ? "start" : "dev"], { cwd: APP, stdio: "inherit", shell: WINDOWS });
  serveur.on("exit", (code) => process.exit(code ?? 0));
  for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => serveur.kill(s));

  // Le premier lancement crée la base (une quinzaine de secondes) : on attend qu'il réponde.
  for (let i = 0; i < 180; i++) {
    if ((await quiRepond()) === "charlie") {
      dire(`Charlie Wealth est prêt : ${ADRESSE}`);
      ouvrirNavigateur();
      return;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  dire(`Charlie Wealth met du temps à démarrer. Ouvrez ${ADRESSE} dans votre navigateur dans un instant.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
