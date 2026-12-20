// Écriture du dépôt dans investissement_funds : upsert par ISIN, tout ou rien, sans jamais
// remplacer une valeur existante par une valeur absente (seules les clés présentes sont écrites).
import type { PGlite } from "@electric-sql/pglite";
import { refreshDerived } from "@/lib/db/engine";
import { createDb } from "@/lib/db/query";
import { ecrireParametre, lireParametre, supprimerParametre } from "@/lib/parametres";
import { CHAMPS_CIBLES } from "./correspondance";
import type { FondsDerive } from "./categories";

const CHAMPS_DERIVES = [
  "asset_class",
  "asset_class_broad",
  "region_normalized",
  "category_normalized",
  "management_company_normalized",
] as const;

// Liste blanche : seuls ces noms de colonnes peuvent apparaître dans le SQL.
const COLONNES = new Set<string>([...CHAMPS_CIBLES.map((c) => c.champ), ...CHAMPS_DERIVES]);

const JOURS_FRAICHEUR = 45;
const JOUR_MS = 86_400_000;

export type Depot = { nomFichier: string; le: string; dateDonnees: string | null };
type DernierDepot = Depot & { ajoutes?: number; misAJour?: number };

export async function ecrireFonds(
  pg: PGlite,
  fonds: FondsDerive[],
  meta: { source: "charlie" | "import" | "demo"; nomFichier: string; dateDonnees: string | null },
  /**
   * noterDepot false : ne pas noter l'écriture comme dernier dépôt (fonds de démonstration).
   * retirerAbsents : le fichier est complet (le fichier du mois) ; les fonds déposés
   * qui n'y figurent plus sont retirés de la base, dans la même transaction.
   */
  opts: { noterDepot?: boolean; retirerAbsents?: boolean } = {},
): Promise<{ ajoutes: number; misAJour: number; retires: number }> {
  // Validation avant toute écriture.
  for (const f of fonds) {
    for (const k of Object.keys(f)) {
      if (!COLONNES.has(k)) throw new Error(`Champ inconnu : ${k}`);
    }
    if (typeof f.isin !== "string" || !f.isin) throw new Error("ISIN absent");
  }

  const le = new Date().toISOString();
  let ajoutes = 0;
  let misAJour = 0;
  let retires = 0;

  await pg.transaction(async (tx) => {
    const isins = [...new Set(fonds.map((f) => f.isin))];
    const existants = new Set(
      (await tx.query<{ isin: string }>("SELECT isin FROM investissement_funds WHERE isin = ANY($1::text[])", [isins]))
        .rows.map((r) => r.isin),
    );
    const vus = new Set<string>();

    for (const f of fonds) {
      const present = existants.has(f.isin) || vus.has(f.isin);
      if (!present && (typeof f.name !== "string" || !f.name.trim())) {
        throw new Error(`Nom absent pour le nouveau fonds ${f.isin}`);
      }
      if (present) misAJour++;
      else ajoutes++;
      vus.add(f.isin);

      // Une clé absente reste intacte ; un null explicite est écrit.
      const champs = Object.keys(f).filter((k) => (f as Record<string, unknown>)[k] !== undefined);
      const valeurs = champs.map((k) => {
        const v = (f as Record<string, unknown>)[k];
        return k === "labels" ? JSON.stringify(v ?? []) : v;
      });
      const ecrits = champs.filter((k) => k !== "isin");
      const sources: Record<string, { source: string; date: string | null }> = {};
      for (const k of ecrits) sources[k] = { source: meta.source, date: meta.dateDonnees };

      if (present) {
        // Fonds déjà en base (ou déjà vu dans le lot) : UPDATE sur les seules colonnes présentes,
        // sans passer par un INSERT qui exigerait `name` (NOT NULL).
        const p: unknown[] = [];
        const sets = ecrits.map((k) => {
          p.push(valeurs[champs.indexOf(k)]);
          return `"${k}" = $${p.length}`;
        });
        p.push(meta.source, JSON.stringify(sources), le, f.isin);
        const n = p.length;
        await tx.query(
          `UPDATE investissement_funds SET ${sets.map((x) => `${x}, `).join("")}
             "data_source" = $${n - 3},
             "field_sources" = COALESCE("field_sources", '{}'::jsonb) || $${n - 2}::jsonb,
             "updated_at" = $${n - 1}
           WHERE isin = $${n}`,
          p,
        );
        continue;
      }

      const colonnes = [...champs, "data_source", "field_sources", "updated_at"];
      const params = [...valeurs, meta.source, JSON.stringify(sources), le];
      await tx.query(
        `INSERT INTO investissement_funds (${colonnes.map((c) => `"${c}"`).join(", ")})
         VALUES (${colonnes.map((_, i) => `$${i + 1}`).join(", ")})`,
        params,
      );
    }

    if (opts.retirerAbsents) {
      const res = await tx.query(
        "DELETE FROM investissement_funds WHERE NOT (isin = ANY($1::text[])) AND data_source IS DISTINCT FROM 'demo'",
        [[...vus]],
      );
      retires = res.affectedRows ?? 0;
    }
  });

  // Après la transaction : si elle a échoué, on n'arrive pas ici et dernier_depot reste intact.
  await refreshDerived(pg);
  if (opts.noterDepot !== false) {
    const depot: DernierDepot = { nomFichier: meta.nomFichier, le, dateDonnees: meta.dateDonnees, ajoutes, misAJour };
    await ecrireParametre("dernier_depot", depot, createDb(async () => pg));
  }
  return { ajoutes, misAJour, retires };
}

/** Fonds déposés (hors démonstration) que la base contient et que ce fichier ne cite pas. */
export async function fondsAbsents(pg: PGlite, isins: string[]): Promise<number> {
  const { rows } = await pg.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM investissement_funds
      WHERE NOT (isin = ANY($1::text[])) AND data_source IS DISTINCT FROM 'demo'`,
    [isins],
  );
  return rows[0].n;
}

/** UC des listes d'assureur déposées qui ne sont toujours pas dans les données. */
export async function ucGammeIntrouvables(pg: PGlite): Promise<number> {
  const { rows } = await pg.query<{ n: number }>(
    `SELECT count(DISTINCT s.isin)::int AS n
       FROM gamme_supports s
       JOIN gamme_contrats g ON g.cle = s.cle AND g.liste_fichier IS NOT NULL
      WHERE NOT EXISTS (SELECT 1 FROM investissement_funds f WHERE f.isin = s.isin)`,
  );
  return rows[0].n;
}

export async function etatBase(pg: PGlite): Promise<{
  nbFonds: number;
  dernierDepot: Depot | null;
  aRafraichir: boolean;
}> {
  const { rows } = await pg.query<{ n: number }>("SELECT count(*)::int AS n FROM investissement_funds");
  const brut = await lireParametre<DernierDepot>("dernier_depot", createDb(async () => pg));
  if (!brut) return { nbFonds: rows[0].n, dernierDepot: null, aRafraichir: false };
  const dernierDepot: Depot = { nomFichier: brut.nomFichier, le: brut.le, dateDonnees: brut.dateDonnees ?? null };
  const reference = Date.parse(dernierDepot.dateDonnees ?? dernierDepot.le);
  const aRafraichir = Number.isFinite(reference) && Date.now() - reference > JOURS_FRAICHEUR * JOUR_MS;
  return { nbFonds: rows[0].n, dernierDepot, aRafraichir };
}

/**
 * Supprime les fonds déposés. Les tables qui en dépendent (fund_geos, fund_holdings, fund_prices,
 * fund_sectors, scpi_metrics, scpi_price_history, structured_products) ont une clé étrangère
 * ON DELETE CASCADE vers investissement_funds : elles se vident avec. Les données de référence
 * (éligibilités assureurs, frais de contrats) et la clé IA sont conservées.
 */
export async function reinitialiserFonds(pg: PGlite): Promise<number> {
  const res = await pg.query("DELETE FROM investissement_funds");
  await supprimerParametre("dernier_depot", createDb(async () => pg));
  await refreshDerived(pg);
  return res.affectedRows ?? 0;
}
