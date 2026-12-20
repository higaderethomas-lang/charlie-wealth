// Sauvegarde des données du CGP, dans un seul fichier JSON :
// - les fonds déposés (toute la table investissement_funds : aucun fonds n'est livré
//   avec l'outil, ils viennent tous des dépôts) ;
// - la gamme produit (contrats du cabinet et listes d'UC déposées) ;
// - les réglages (table parametres), SAUF la clé IA : un fichier qu'on copie sur une
//   clé USB ou qu'on envoie par e-mail ne doit pas emporter un secret ;
// - les données gardées par le navigateur (cabinet, dossiers clients, dernier
//   portefeuille), ajoutées par l'écran, seul à pouvoir les lire.
//
// Les données de référence (contrats, assureurs, indices) ne sont pas sauvegardées :
// elles sont livrées avec le projet. Le fichier survit donc aux mises à jour : une
// colonne disparue est ignorée, une colonne nouvelle prend sa valeur par défaut.
import type { PGlite } from "@electric-sql/pglite";
import type { Db } from "@/lib/db";
import { refreshDerived } from "@/lib/db/engine";
import { ecrireParametre, lireParametre } from "@/lib/parametres";
import { CLE_IA } from "@/lib/cleIa";
import { cleNavigateurSauvegardee } from "@/lib/sauvegardeNavigateur";

export const FORMAT_SAUVEGARDE = "charlie-wealth-sauvegarde";
export const VERSION_SAUVEGARDE = 1;
export const DERNIERE_SAUVEGARDE = "derniere_sauvegarde";


export type Sauvegarde = {
  format: typeof FORMAT_SAUVEGARDE;
  version: number;
  creeLe: string;
  fonds: Record<string, unknown>[];
  parametres: { cle: string; valeur: unknown }[];
  /** Dossiers clients (absent des sauvegardes faites avant leur arrivée). */
  dossiers?: { id: string; nom: string; contenu: unknown; cree_le: string; modifie_le: string }[];
  /** Gamme produit (absente des sauvegardes faites avant son arrivée). */
  gamme?: ContratSauve[];
  /** Historiques de VL (absent des sauvegardes faites avant leur arrivée). */
  vl?: { isin: string; date: string; vl: number; source: number | null }[];
  navigateur: Record<string, string>;
};

type LigneVl = NonNullable<Sauvegarde["vl"]>[number];

type ContratSauve = {
  cle: string;
  assureur: string;
  contrat: string;
  origine: string;
  liste_fichier: string | null;
  liste_le: string | null;
  ajoute_le: string;
  isins: string[];
};

/** Paramètres jamais exportés ni écrasés par une restauration. */
const PARAMETRES_EXCLUS = new Set([CLE_IA, DERNIERE_SAUVEGARDE]);

export async function exporterDonnees(pg: PGlite, maintenant = new Date()): Promise<Sauvegarde> {
  const fonds = (
    await pg.query<{ f: Record<string, unknown> }>("SELECT to_jsonb(f) AS f FROM investissement_funds f ORDER BY isin")
  ).rows.map((r) => r.f);
  const parametres = (await pg.query<{ cle: string; valeur: unknown }>("SELECT cle, valeur FROM parametres ORDER BY cle"))
    .rows.filter((p) => !PARAMETRES_EXCLUS.has(p.cle));
  const dossiers = (
    await pg.query<{ id: string; nom: string; contenu: unknown; cree_le: string; modifie_le: string }>(
      "SELECT id, nom, contenu, cree_le::text AS cree_le, modifie_le::text AS modifie_le FROM dossiers ORDER BY cree_le",
    )
  ).rows;
  const vl = (
    await pg.query<LigneVl>(
      `SELECT isin, price_date::text AS date, nav::float8 AS vl, source_id AS source
         FROM investissement_fund_prices WHERE nav IS NOT NULL ORDER BY isin, price_date`,
    )
  ).rows;
  const gamme = (
    await pg.query<ContratSauve>(
      `SELECT g.cle, g.assureur, g.contrat, g.origine, g.liste_fichier, g.liste_le::text AS liste_le,
              g.ajoute_le::text AS ajoute_le,
              COALESCE((SELECT array_agg(s.isin ORDER BY s.isin) FROM gamme_supports s WHERE s.cle = g.cle), '{}') AS isins
         FROM gamme_contrats g ORDER BY g.cle`,
    )
  ).rows;
  return {
    format: FORMAT_SAUVEGARDE,
    version: VERSION_SAUVEGARDE,
    creeLe: maintenant.toISOString(),
    fonds,
    parametres,
    dossiers,
    gamme,
    vl,
    navigateur: {},
  };
}

export class SauvegardeInvalide extends Error {
  constructor() {
    super("Ce fichier n'est pas une sauvegarde de Charlie Wealth.");
    this.name = "SauvegardeInvalide";
  }
}

/** Vérifie la forme d'un fichier relu. Lève SauvegardeInvalide sinon. */
export function lireSauvegarde(brut: unknown): Sauvegarde {
  const s = brut as Partial<Sauvegarde> | null;
  if (
    !s ||
    typeof s !== "object" ||
    s.format !== FORMAT_SAUVEGARDE ||
    typeof s.version !== "number" ||
    s.version > VERSION_SAUVEGARDE ||
    !Array.isArray(s.fonds) ||
    !Array.isArray(s.parametres) ||
    s.fonds.some((f) => !f || typeof f !== "object" || typeof (f as { isin?: unknown }).isin !== "string") ||
    s.parametres.some((p) => !p || typeof p !== "object" || typeof (p as { cle?: unknown }).cle !== "string") ||
    (s.dossiers !== undefined &&
      (!Array.isArray(s.dossiers) ||
        s.dossiers.some((d) => !d || typeof d.id !== "string" || typeof d.nom !== "string" || !d.nom.trim()))) ||
    (s.gamme !== undefined &&
      (!Array.isArray(s.gamme) ||
        s.gamme.some(
          (g) =>
            !g ||
            typeof g.cle !== "string" ||
            typeof g.assureur !== "string" ||
            typeof g.contrat !== "string" ||
            !Array.isArray(g.isins),
        ))) ||
    (s.vl !== undefined &&
      (!Array.isArray(s.vl) ||
        s.vl.some((v) => !v || typeof v.isin !== "string" || typeof v.date !== "string" || typeof v.vl !== "number")))
  ) {
    throw new SauvegardeInvalide();
  }
  const navigateur: Record<string, string> = {};
  if (s.navigateur && typeof s.navigateur === "object") {
    for (const [k, v] of Object.entries(s.navigateur)) {
      if (cleNavigateurSauvegardee(k) && typeof v === "string") navigateur[k] = v;
    }
  }
  return { ...(s as Sauvegarde), navigateur };
}

/**
 * Remplace les fonds et les réglages par ceux de la sauvegarde, tout ou rien.
 * La clé IA en place est conservée. Rend le nombre de fonds restaurés.
 */
export async function restaurerDonnees(pg: PGlite, s: Sauvegarde): Promise<number> {
  // Colonnes qu'on peut écrire aujourd'hui (pas les colonnes calculées), et que la
  // sauvegarde connaît.
  const ecrivables = new Set(
    (
      await pg.query<{ c: string }>(
        `SELECT column_name AS c FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'investissement_funds'
            AND is_generated = 'NEVER' AND identity_generation IS DISTINCT FROM 'ALWAYS'`,
      )
    ).rows.map((r) => r.c),
  );
  const presentes = new Set<string>();
  for (const f of s.fonds) for (const k of Object.keys(f)) presentes.add(k);
  const colonnes = [...presentes].filter((c) => ecrivables.has(c));
  if (s.fonds.length > 0 && !colonnes.includes("isin")) throw new SauvegardeInvalide();
  const liste = colonnes.map((c) => `"${c.replace(/"/g, '""')}"`).join(", ");

  await pg.transaction(async (tx) => {
    // Supprimer les fonds supprime leurs VL (cascade). Une sauvegarde d'avant les VL
    // n'en dit rien : on garde celles en place pour les fonds qui reviennent.
    const vl: LigneVl[] =
      s.vl ??
      (
        await tx.query<LigneVl>(
          `SELECT isin, price_date::text AS date, nav::float8 AS vl, source_id AS source
             FROM investissement_fund_prices WHERE nav IS NOT NULL`,
        )
      ).rows;
    await tx.query("DELETE FROM investissement_funds");
    if (s.fonds.length > 0) {
      await tx.query(
        `INSERT INTO investissement_funds (${liste})
         SELECT ${liste} FROM jsonb_populate_recordset(NULL::investissement_funds, $1::jsonb)`,
        [JSON.stringify(s.fonds)],
      );
    }
    if (vl.length > 0) {
      await tx.query(
        `INSERT INTO investissement_fund_prices (isin, price_date, nav, source_id)
         SELECT u.isin, u.d::date, u.v, s.id
           FROM unnest($1::text[], $2::text[], $3::float8[], $4::int[]) AS u(isin, d, v, src)
           JOIN investissement_funds f ON f.isin = u.isin
           LEFT JOIN investissement_fund_price_sources s ON s.id = u.src
         ON CONFLICT (isin, price_date) DO NOTHING`,
        [vl.map((x) => x.isin), vl.map((x) => x.date), vl.map((x) => x.vl), vl.map((x) => x.source)],
      );
    }
    // Une sauvegarde antérieure aux dossiers n'en dit rien : on garde ceux en place.
    if (s.dossiers) {
      await tx.query("DELETE FROM dossiers");
      for (const d of s.dossiers) {
        await tx.query(
          `INSERT INTO dossiers (id, nom, contenu, cree_le, modifie_le)
           VALUES ($1, $2, $3::jsonb, COALESCE($4::timestamptz, now()), COALESCE($5::timestamptz, now()))`,
          [d.id, d.nom, JSON.stringify(d.contenu ?? {}), d.cree_le ?? null, d.modifie_le ?? null],
        );
      }
    }
    // Une sauvegarde antérieure à la gamme n'en dit rien : on garde celle en place.
    if (s.gamme) {
      await tx.query("DELETE FROM gamme_contrats");
      for (const g of s.gamme) {
        await tx.query(
          `INSERT INTO gamme_contrats (cle, assureur, contrat, origine, liste_fichier, liste_le, ajoute_le)
           VALUES ($1, $2, $3, $4, $5, $6::timestamptz, COALESCE($7::timestamptz, now()))`,
          [g.cle, g.assureur, g.contrat, g.origine, g.liste_fichier ?? null, g.liste_le ?? null, g.ajoute_le ?? null],
        );
        if (g.isins.length)
          await tx.query("INSERT INTO gamme_supports (cle, isin) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING", [
            g.cle,
            g.isins,
          ]);
      }
    }
    await tx.query("DELETE FROM parametres WHERE NOT (cle = ANY($1::text[]))", [[...PARAMETRES_EXCLUS]]);
    for (const p of s.parametres) {
      if (PARAMETRES_EXCLUS.has(p.cle)) continue;
      await tx.query(
        `INSERT INTO parametres (cle, valeur, modifie_le) VALUES ($1, $2::jsonb, now())
         ON CONFLICT (cle) DO UPDATE SET valeur = EXCLUDED.valeur, modifie_le = now()`,
        [p.cle, JSON.stringify(p.valeur ?? null)],
      );
    }
  });
  await refreshDerived(pg);
  return s.fonds.length;
}

export async function noterSauvegarde(db?: Db, le = new Date()): Promise<void> {
  await ecrireParametre(DERNIERE_SAUVEGARDE, le.toISOString(), db);
}

export async function derniereSauvegarde(db?: Db): Promise<string | null> {
  const v = await lireParametre<string>(DERNIERE_SAUVEGARDE, db);
  return typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null;
}

export { sauvegardeEnRetard } from "@/lib/sauvegardeRappel";
