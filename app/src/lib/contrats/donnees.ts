// Les contrats des assureurs, lus dans la base locale. Un contrat se juge sur trois
// choses : ce qu'il coûte (frais du contrat), la solidité de l'assureur, et la qualité
// de ses unités de compte, que l'on résume par les médianes de performance, de
// volatilité et de Sharpe à 3 ans de son univers. Les variantes d'un même contrat
// (AV, capitalisation, PER au même univers) sont regroupées sous une seule clé.
import type { PGlite } from "@electric-sql/pglite";

/** Les fonds d'un contrat : part principale, assez renseignée (même prédicat que les vues de contrats). */
const SUPPORTS = `
  SELECT u.k AS key, f.*
    FROM fonds f, unnest(f.contracts) u(k)
   WHERE true`;

/**
 * Chaque fonds lu UNE fois dans la vue, avant de le démultiplier par contrat. La vue
 * applique ses règles de fraîcheur ligne à ligne : interrogée après le dépliage des
 * contrats, elle les rejouait 142 000 fois (6 s pour la liste) au lieu de quelques
 * milliers. `filtre` restreint les fonds lus (un contrat), vide pour la liste.
 */
function fonds(filtre = ""): string {
  return `fonds AS MATERIALIZED (
    SELECT v.isin, v.name, v.product_type, v.asset_class_broad, v.category_normalized,
           v.gestionnaire, v.risk_score, v.sfdr_article, v.retrocession_cgp, v.contracts,
           COALESCE(v.ongoing_charges, v.ter) AS fee,
           v.performance_1y AS p1,
           -- La vue rend déjà les performances 3 et 5 ans annualisées : ne pas réannualiser.
           v.performance_3y AS p3,
           v.performance_5y AS p5,
           v.volatility_3y AS vol3, v.sharpe_3y AS sharpe3, v.max_drawdown_3y AS mdd3
      FROM investissement_funds_cgp_ref v
     WHERE v.is_primary_share_class
       AND (v.data_completeness >= 50 OR v.performance_1y IS NOT NULL)
       ${filtre}
  )`;
}

const TERMES = `
  LEFT JOIN LATERAL (
    SELECT tt.frais_entree_pct, tt.frais_gestion_uc_pct, tt.frais_gestion_fonds_euros_pct,
           tt.frais_arbitrage_pct, tt.frais_arbitrage_note, tt.fonds_euros_nom,
           tt.fonds_euros_taux_pct, tt.fonds_euros_annee, tt.gestion_sous_mandat,
           tt.ticket_entree, tt.versement_min, tt.as_of
      FROM investissement_av_contract_terms tt
     WHERE tt.key IN (SELECT g2.key FROM investissement_contract_groups_mv g2 WHERE g2.group_key = g.group_key)
     ORDER BY (tt.key = g.repr_key) DESC,
              CASE tt.confidence WHEN 'scraped' THEN 3 WHEN 'curated' THEN 2 ELSE 1 END DESC,
              tt.as_of DESC NULLS LAST
     LIMIT 1
  ) t ON true
  LEFT JOIN investissement_av_insurer_profiles p ON p.company = g.company`;

const GROUPES = `
  SELECT company, group_key, repr_key, repr_contract,
         bool_and(closed) AS closed,
         array_agg(DISTINCT contract_type ORDER BY contract_type) AS types
    FROM investissement_contract_groups_mv
   GROUP BY company, group_key, repr_key, repr_contract`;

export type Enveloppe = "av" | "capi" | "per" | "pea" | "pep";

export type ContratLigne = {
  key: string;
  assureur: string;
  contrat: string;
  enveloppes: Enveloppe[];
  ferme: boolean;
  luxembourg: boolean;
  supports: number;
  /** Médianes de l'univers d'unités de compte. Performance annualisée, en %. */
  perf3: number | null;
  vol3: number | null;
  sharpe3: number | null;
  /** Frais du contrat, en % par an (gestion UC) ou du versement (entrée). */
  fraisGestionUc: number | null;
  fraisEntree: number | null;
  fondsEurosTaux: number | null;
  fondsEurosAnnee: number | null;
  solvabilite: number | null;
};

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const arrondi = (v: unknown, d = 2): number | null => {
  const n = num(v);
  return n === null ? null : Math.round(n * 10 ** d) / 10 ** d;
};

type LigneBrute = Record<string, unknown>;

function versLigne(r: LigneBrute): ContratLigne {
  return {
    key: String(r.repr_key),
    assureur: String(r.company),
    contrat: String(r.repr_contract),
    enveloppes: (r.types as Enveloppe[] | null) ?? ["av"],
    ferme: Boolean(r.closed),
    luxembourg: r.kind === "lux",
    supports: Number(r.n ?? 0),
    perf3: arrondi(r.perf3),
    vol3: arrondi(r.vol3),
    sharpe3: arrondi(r.sharpe3),
    fraisGestionUc: arrondi(r.frais_gestion_uc_pct),
    fraisEntree: arrondi(r.frais_entree_pct),
    fondsEurosTaux: arrondi(r.fonds_euros_taux_pct),
    fondsEurosAnnee: num(r.fonds_euros_annee),
    solvabilite: arrondi(r.solvabilite_2_pct, 0),
  };
}

const SELECT_LIGNE = `
  g.company, g.repr_key, g.repr_contract, g.closed, g.types,
  COALESCE(s.n, 0) AS n, s.perf3, s.vol3, s.sharpe3,
  t.*, p.kind, p.solvabilite_2_pct, p.notation, p.notation_agence, p.ppb_pct, p.groupe`;

/**
 * En dessous de ce nombre de supports notés, une médiane ne résume rien : un contrat
 * à deux fonds montait en tête du tri par Sharpe avec la médiane de ses deux fonds.
 * On n'en affiche alors aucune.
 */
export const MIN_MEDIANE = 10;

const stats = (min: number) => `
  SELECT key, count(*) AS n,
         CASE WHEN count(p3) >= ${min} THEN percentile_cont(0.5) WITHIN GROUP (ORDER BY p3) END AS perf3,
         CASE WHEN count(vol3) >= ${min} THEN percentile_cont(0.5) WITHIN GROUP (ORDER BY vol3) END AS vol3,
         CASE WHEN count(sharpe3) >= ${min} THEN percentile_cont(0.5) WITHIN GROUP (ORDER BY sharpe3) END AS sharpe3
    FROM sup GROUP BY key`;

/** Tous les contrats, ouverts d'abord, puis par nombre de supports. */
export async function listerContrats(pg: PGlite, { minMediane = MIN_MEDIANE } = {}): Promise<ContratLigne[]> {
  const { rows } = await pg.query<LigneBrute>(`
    WITH g AS (${GROUPES}),
         ${fonds()},
         sup AS (${SUPPORTS} AND u.k IN (SELECT repr_key FROM investissement_contract_groups_mv)),
         s AS (${stats(Math.max(1, Math.floor(minMediane)))})
    SELECT ${SELECT_LIGNE}
      FROM g LEFT JOIN s ON s.key = g.repr_key
      ${TERMES}
     ORDER BY g.closed, COALESCE(s.n, 0) DESC, g.company, g.repr_contract`);
  return rows.map(versLigne);
}

export type Support = {
  isin: string;
  nom: string;
  type: string | null;
  classe: string | null;
  categorie: string | null;
  gestionnaire: string | null;
  sri: number | null;
  sfdr: number | null;
  /** Frais courants, en %. */
  frais: number | null;
  retro: number | null;
  perf1: number | null;
  perf3: number | null;
  perf5: number | null;
  vol3: number | null;
  sharpe3: number | null;
  perteMax3: number | null;
};

export type FicheContrat = ContratLigne & {
  variantes: { key: string; contrat: string }[];
  fraisGestionFondsEuros: number | null;
  fraisArbitrage: number | null;
  fraisArbitrageNote: string | null;
  fondsEurosNom: string | null;
  sousMandat: boolean | null;
  ticketEntree: string | null;
  termesAu: string | null;
  notation: string | null;
  ppb: number | null;
  groupe: string | null;
  supportsListe: Support[];
};

/** Un contrat et son univers complet, ou `null` si la clé n'est pas un contrat référencé. */
export async function lireContrat(
  pg: PGlite,
  key: string,
  { minMediane = MIN_MEDIANE } = {},
): Promise<FicheContrat | null> {
  // Une clé de variante (« … Capi ») mène au contrat qui la représente.
  const grp = await pg.query<{ repr_key: string; group_key: string; company: string }>(
    "SELECT repr_key, group_key, company FROM investissement_contract_groups_mv WHERE key = $1 LIMIT 1",
    [key],
  );
  const g0 = grp.rows[0];
  if (!g0) return null;
  const repr = g0.repr_key;

  const [entete, variantes, supports] = await Promise.all([
    pg.query<LigneBrute>(
      `WITH g AS (SELECT * FROM (${GROUPES}) x WHERE repr_key = $1),
            ${fonds("AND v.contracts @> ARRAY[$1]")},
            sup AS (${SUPPORTS} AND u.k = $1),
            s AS (${stats(Math.max(1, Math.floor(minMediane)))})
       SELECT ${SELECT_LIGNE}
         FROM g LEFT JOIN s ON s.key = g.repr_key
         ${TERMES}`,
      [repr],
    ),
    pg.query<{ key: string; contract: string }>(
      `SELECT key, contract FROM investissement_contract_groups_mv
        WHERE group_key = $1 AND company = $2 AND key <> $3 ORDER BY contract`,
      [g0.group_key, g0.company, repr],
    ),
    pg.query<LigneBrute>(
      `WITH ${fonds("AND v.contracts @> ARRAY[$1]")} ${SUPPORTS} AND u.k = $1 ORDER BY f.sharpe3 DESC NULLS LAST, f.name`,
      [repr],
    ),
  ]);
  const r = entete.rows[0];
  if (!r) return null;

  return {
    ...versLigne(r),
    variantes: variantes.rows.map((v) => ({ key: v.key, contrat: v.contract })),
    fraisGestionFondsEuros: arrondi(r.frais_gestion_fonds_euros_pct),
    fraisArbitrage: arrondi(r.frais_arbitrage_pct),
    fraisArbitrageNote: (r.frais_arbitrage_note as string | null) ?? null,
    fondsEurosNom: (r.fonds_euros_nom as string | null) ?? null,
    sousMandat: (r.gestion_sous_mandat as boolean | null) ?? null,
    ticketEntree: (r.ticket_entree as string | null) ?? (r.versement_min as string | null) ?? null,
    termesAu: r.as_of ? String(r.as_of instanceof Date ? r.as_of.toISOString() : r.as_of).slice(0, 10) : null,
    notation: r.notation ? `${r.notation}${r.notation_agence ? ` (${r.notation_agence})` : ""}` : null,
    ppb: arrondi(r.ppb_pct, 1),
    groupe: (r.groupe as string | null) ?? null,
    supportsListe: supports.rows.map((s) => ({
      isin: String(s.isin),
      nom: String(s.name ?? s.isin),
      type: (s.product_type as string | null) ?? null,
      classe: (s.asset_class_broad as string | null) ?? null,
      categorie: (s.category_normalized as string | null) ?? null,
      gestionnaire: (s.gestionnaire as string | null) ?? null,
      sri: num(s.risk_score),
      sfdr: num(s.sfdr_article),
      // Frais courants stockés en fraction (0,018) : affichés en %.
      frais: s.fee == null ? null : arrondi(Number(s.fee) * 100),
      retro: s.retrocession_cgp == null ? null : arrondi(Number(s.retrocession_cgp) * 100),
      perf1: arrondi(s.p1),
      perf3: arrondi(s.p3),
      perf5: arrondi(s.p5),
      vol3: arrondi(s.vol3),
      sharpe3: arrondi(s.sharpe3),
      perteMax3: arrondi(s.mdd3),
    })),
  };
}

/** Plusieurs contrats en regard (comparateur), dans l'ordre demandé. */
export async function comparerContrats(
  pg: PGlite,
  keys: string[],
  opts: { minMediane?: number } = {},
): Promise<FicheContrat[]> {
  const fiches = await Promise.all(keys.slice(0, 4).map((k) => lireContrat(pg, k, opts)));
  return fiches.filter((f): f is FicheContrat => f !== null);
}
