// Moteur de la base locale : un Postgres embarqué (PGlite), dont les données vivent
// dans un dossier de la machine. Aucune installation : la base se crée au premier appel.
//
// Server-only.

import { PGlite, type Transaction } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { unaccent } from "@electric-sql/pglite/contrib/unaccent";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

/** Dossier des fichiers SQL versionnés (schéma, données de référence, migrations). */
const SQL_DIR = join(process.cwd(), "db");

/** Où vivent les données. `DATA_DIR` permet de les placer ailleurs. */
export function dataDir(): string {
  const env = process.env.DATA_DIR?.trim();
  return env ? env : join(process.cwd(), "data", "pgdata");
}

function processusVivant(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Verrou exclusif `<dossier>.lock` (PID du détenteur). PGlite ne verrouille rien : deux
 * processus sur le même dossier (deux `npm run dev`, dev et start ensemble) s'ouvrent
 * sans erreur et perdent des écritures. Un verrou laissé par un processus disparu est
 * repris. Rend la fonction qui le libère.
 */
function verrouiller(dir: string): () => void {
  const chemin = `${dir}.lock`;
  for (let essai = 0; essai < 2; essai++) {
    try {
      const fd = openSync(chemin, "wx");
      writeSync(fd, String(process.pid));
      closeSync(fd);
      let libere = false;
      const liberer = () => {
        if (libere) return;
        libere = true;
        rmSync(chemin, { force: true });
        process.off("exit", liberer);
      };
      process.on("exit", liberer);
      return liberer;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      const pid = Number(readFileSync(chemin, "utf8").trim());
      if (Number.isInteger(pid) && pid > 0 && processusVivant(pid)) {
        throw new Error(
          `La base est déjà ouverte par un autre processus (PID ${pid}) : Charlie Wealth tourne déjà. ` +
            `Fermez-le avant d'en lancer un second, ou indiquez un autre dossier dans DATA_DIR.`,
        );
      }
      rmSync(chemin, { force: true }); // verrou orphelin : on le reprend
    }
  }
  throw new Error(`Impossible de verrouiller ${chemin}`);
}

/** Instance neuve. Sans `dataDir`, la base vit en mémoire (tests). */
export async function createPg(opts: { dataDir?: string } = {}): Promise<PGlite> {
  if (!opts.dataDir) return PGlite.create({ extensions: { pg_trgm, unaccent } });
  // PGlite crée le dossier final mais pas ses parents : sur une installation neuve,
  // `data/` n'existe pas encore.
  mkdirSync(opts.dataDir, { recursive: true });
  const liberer = verrouiller(opts.dataDir);
  try {
    // `PGlite.create` et non `new PGlite(undefined, options)` : avec un premier argument
    // `undefined`, le constructeur ignore les options, donc les extensions.
    const pg = await PGlite.create({ dataDir: opts.dataDir, extensions: { pg_trgm, unaccent } });
    const fermer = pg.close.bind(pg);
    pg.close = async () => {
      try {
        await fermer();
      } finally {
        liberer();
      }
    };
    return pg;
  } catch (e) {
    liberer();
    throw e;
  }
}

/**
 * Ouvre la base d'un dossier et la prépare. Si la préparation échoue, la base est
 * refermée : sinon l'appel suivant rouvrirait le même dossier par-dessus.
 */
export async function ouvrirBase(
  dir: string,
  preparer: (pg: PGlite) => Promise<void> = applySchema,
): Promise<PGlite> {
  const pg = await createPg({ dataDir: dir });
  try {
    await preparer(pg);
    return pg;
  } catch (e) {
    await pg.close().catch(() => {});
    throw e;
  }
}

function sqlFiles(sub: string): string[] {
  const dir = join(SQL_DIR, sub);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /\.(sql|sql\.gz|tsv\.gz)$/.test(f))
    .sort()
    .map((f) => `${sub}/${f}`);
}

function readText(name: string): string {
  const buf = readFileSync(join(SQL_DIR, name));
  return (name.endsWith(".gz") ? gunzipSync(buf) : buf).toString("utf8");
}

/**
 * Charge un fichier `NNN_<table>.tsv.gz` : première ligne = colonnes, puis lignes au
 * format texte de COPY. Bien plus rapide que des INSERT pour des centaines de milliers
 * de lignes.
 */
async function copyTsv(tx: Transaction, name: string): Promise<void> {
  const table = name.replace(/^.*\/\d+_/, "").replace(/\.tsv\.gz$/, "");
  const text = readText(name);
  const nl = text.indexOf("\n");
  const cols = text.slice(0, nl).split("\t").map((c) => `"${c}"`).join(", ");
  await tx.query(`COPY "${table}" (${cols}) FROM '/dev/blob'`, [], {
    blob: new Blob([text.slice(nl + 1)]),
  });
}

/**
 * Applique, une seule fois chacun et dans l'ordre : `schema.sql`, puis `seed/*`, puis
 * `migrations/*`. Ce qui est appliqué est noté dans `schema_version`. Les seeds peuvent
 * être compressés (`.sql.gz`) ou des tables brutes (`.tsv.gz`).
 */
export async function applySchema(pg: PGlite, opts: { seed?: boolean } = {}): Promise<void> {
  await pg.exec(
    "CREATE TABLE IF NOT EXISTS schema_version (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
  );
  const done = new Set(
    (await pg.query<{ name: string }>("SELECT name FROM schema_version")).rows.map((r) => r.name),
  );
  // `seed: false` : schéma et migrations seuls (tests qui n'ont pas besoin des données
  // de référence, dont le chargement prend une quinzaine de secondes).
  const seeds = opts.seed === false ? [] : sqlFiles("seed");
  for (const name of ["schema.sql", ...seeds, ...sqlFiles("migrations")]) {
    if (done.has(name)) continue;
    await pg.transaction(async (tx) => {
      if (name.endsWith(".tsv.gz")) await copyTsv(tx, name);
      else await tx.exec(readText(name));
      await tx.query("INSERT INTO schema_version (name) VALUES ($1)", [name]);
    });
  }
  // Les vues matérialisées sortent du schéma « WITH NO DATA » : sans ce premier
  // remplissage, les lire lève une erreur même sur une base vide.
  await refreshDerived(pg, { onlyUnpopulated: true });
}

/**
 * Recalcule les vues matérialisées (assureurs, contrats, fonds par assureur). À appeler
 * après toute écriture en masse. `onlyUnpopulated` : seulement celles jamais remplies.
 */
export async function refreshDerived(pg: PGlite, opts: { onlyUnpopulated?: boolean } = {}): Promise<void> {
  // L'ordre de création suit les dépendances entre vues : on le reprend (oid croissant).
  const { rows } = await pg.query<{ name: string }>(
    `SELECT c.relname AS name FROM pg_matviews m
       JOIN pg_class c ON c.relname = m.matviewname AND c.relkind = 'm'
      WHERE m.schemaname = 'public' ${opts.onlyUnpopulated ? "AND NOT m.ispopulated" : ""}
      ORDER BY c.oid`,
  );
  for (const { name } of rows) await pg.exec(`REFRESH MATERIALIZED VIEW "${name}"`);
}

// L'instance est gardée sur `globalThis` : en développement, Next réévalue les modules
// à chaque modification, et deux PGlite ouverts sur le même dossier le corrompraient.
const KEY = Symbol.for("charlie.pglite");
type Holder = { [KEY]?: Promise<PGlite> };

/** L'instance de l'application, créée (et la base initialisée) au premier appel. */
export function getPg(): Promise<PGlite> {
  const g = globalThis as Holder;
  if (!g[KEY]) {
    g[KEY] = ouvrirBase(dataDir());
    // Un échec d'ouverture ne doit pas rester en cache : le prochain appel réessaie.
    g[KEY].catch(() => {
      delete g[KEY];
    });
  }
  return g[KEY];
}
