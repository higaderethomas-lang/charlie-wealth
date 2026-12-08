// D'où vient chaque chiffre, et de quand. Lit la provenance gardée en base par champ
// (dépôt Quantalys, fichier importé, DICI, démonstration) et la rend en phrases
// lisibles. Seules ces phrases sortent du serveur, jamais la provenance brute : une
// source inconnue devient « source non précisée ».
import type { PGlite } from "@electric-sql/pglite";

type Source = { source?: unknown; date?: unknown };

export const GROUPES = {
  Performances: ["performance_1y", "performance_3y", "performance_5y"],
  Risque: ["volatility_1y", "volatility_3y", "sharpe_1y", "sharpe_3y", "max_drawdown_1y", "max_drawdown_3y", "sri"],
  Frais: ["ongoing_charges", "ter", "entry_fee_max", "exit_fee_max", "performance_fee"],
  // Pas la devise : « EUR » est la valeur par défaut de la base, pas un chiffre sourcé.
  Caractéristiques: ["management_company", "sfdr_article", "inception_date", "benchmark_index", "aum_eur"],
} as const;

const jour = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const dateValide = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d);

/** « Quantalys, données au 30/09/2026 », « DICI, lu le 08/12/2026 », « Démonstration, chiffres fictifs ». */
export function libelleSource(source: unknown, date: unknown): string {
  const d = dateValide(date) ? jour(date) : null;
  switch (source) {
    case "quantalys":
      return d ? `Quantalys, données au ${d}` : "Quantalys";
    case "import":
      return d ? `Fichier importé, données au ${d}` : "Fichier importé";
    case "dici":
      return d ? `DICI, lu le ${d}` : "DICI";
    case "demo":
      return "Démonstration, chiffres fictifs";
    default:
      return "Source non précisée";
  }
}

export type LigneProvenance = { groupe: string; texte: string };

/**
 * Une ligne par groupe de chiffres renseigné. Un champ sans provenance propre prend
 * celle du fonds (`origine`), sans date.
 */
export function provenanceParGroupe(
  fonds: Record<string, unknown>,
  parChamp: Record<string, Source> | null,
  origine: unknown,
): LigneProvenance[] {
  const lignes: LigneProvenance[] = [];
  for (const [groupe, champs] of Object.entries(GROUPES)) {
    const textes = new Set<string>();
    for (const c of champs) {
      const v = fonds[c];
      if (v === null || v === undefined || v === "") continue;
      const s = parChamp?.[c];
      textes.add(s ? libelleSource(s.source, s.date) : libelleSource(origine, null));
    }
    if (textes.size) lignes.push({ groupe, texte: [...textes].join(" ; ") });
  }
  return lignes;
}

/** Ligne des VL : nombre de points, période couverte, source. */
export function ligneVl(points: number, du: string | null, au: string | null, importees: boolean): LigneProvenance | null {
  if (!points || !du || !au) return null;
  const n = new Intl.NumberFormat("fr-FR").format(points);
  return {
    groupe: "Valeurs liquidatives",
    texte: `${importees ? "Fichier importé" : "Base"}, ${n} VL du ${jour(du)} au ${jour(au)}`,
  };
}

/** Provenance des chiffres d'un fonds, prête à afficher. */
export async function lireProvenance(pg: PGlite, isin: string): Promise<LigneProvenance[]> {
  const cols = Object.values(GROUPES).flat();
  const { rows } = await pg.query<Record<string, unknown> & { fs: Record<string, Source> | null; ds: unknown }>(
    `SELECT ${cols.map((c) => `"${c}"`).join(", ")}, field_sources AS fs, data_source AS ds
       FROM investissement_funds WHERE isin = $1`,
    [isin],
  );
  if (!rows[0]) return [];
  const lignes = provenanceParGroupe(rows[0], rows[0].fs, rows[0].ds);
  const vl = await pg.query<{ n: number; du: string | null; au: string | null; imp: boolean }>(
    `SELECT count(*)::int AS n, min(price_date)::text AS du, max(price_date)::text AS au,
            bool_or(source_id = 10) AS imp
       FROM investissement_fund_prices WHERE isin = $1`,
    [isin],
  );
  const v = vl.rows[0];
  const l = v ? ligneVl(v.n, v.du, v.au, Boolean(v.imp)) : null;
  if (l) lignes.push(l);
  return lignes;
}

/**
 * Résumé pour un portefeuille : « Quantalys, données au 30/09/2026 (8 fonds) ».
 * Chaque fonds compte pour la source de ses performances, à défaut celle du fonds.
 */
export async function resumeProvenance(pg: PGlite, isins: string[]): Promise<string[]> {
  if (isins.length === 0) return [];
  const { rows } = await pg.query<{ fs: Record<string, Source> | null; ds: unknown }>(
    "SELECT field_sources AS fs, data_source AS ds FROM investissement_funds WHERE isin = ANY($1::text[])",
    [isins],
  );
  const compte = new Map<string, number>();
  for (const r of rows) {
    const s = r.fs?.performance_1y ?? r.fs?.performance_3y ?? r.fs?.ongoing_charges;
    const t = s ? libelleSource(s.source, s.date) : libelleSource(r.ds, null);
    compte.set(t, (compte.get(t) ?? 0) + 1);
  }
  const hors = isins.length - rows.length;
  const out = [...compte.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} (${n} fonds)`);
  if (hors > 0) out.push(`Hors base, frais lus sur le DICI ou saisis (${hors} fonds)`);
  return out;
}
