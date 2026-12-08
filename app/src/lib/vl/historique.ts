// Historique des valeurs liquidatives importé d'un fichier (export Quantalys, fichier
// de la société de gestion, tableur maison). Deux formes acceptées :
// - un seul fonds : une colonne de dates et une colonne de VL (l'ISIN est donné à part) ;
// - plusieurs fonds : une colonne ISIN en plus, une ligne par fonds et par date.
// Les VL alimentent corrélations, volatilité, pertes maximales et tests de crise.
import type { PGlite } from "@electric-sql/pglite";
import { estAbsent, lireNombre } from "@/lib/depot/conversion";
import { normaliser } from "@/lib/depot/devinette";
import type { Tableau } from "@/lib/depot/lecture";

export type PointVl = { date: string; vl: number };
export const SOURCE_VL_IMPORT = 10;
const RE_ISIN = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;

/** « 31/12/2025 », « 2025-12-31 », « 31.12.2025 », « 31-12-25 », numéro de série Excel → AAAA-MM-JJ. */
export function lireDateVl(brut: string): string | null {
  const s = brut.trim();
  let a: number, m: number, j: number;
  let r = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (r) [a, m, j] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else if ((r = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/))) {
    [j, m, a] = [Number(r[1]), Number(r[2]), Number(r[3])];
    if (a < 100) a += a >= 70 ? 1900 : 2000;
  } else if (/^\d{5}(\.\d+)?$/.test(s)) {
    // Excel : jours depuis le 30/12/1899.
    const n = Math.floor(Number(s));
    if (n < 20000 || n > 80000) return null;
    return new Date(Date.UTC(1899, 11, 30) + n * 86_400_000).toISOString().slice(0, 10);
  } else return null;
  const d = new Date(Date.UTC(a, m - 1, j));
  if (d.getUTCFullYear() !== a || d.getUTCMonth() !== m - 1 || d.getUTCDate() !== j) return null;
  if (a < 1970 || d.getTime() > Date.now() + 86_400_000) return null;
  return d.toISOString().slice(0, 10);
}

function part<T>(vals: T[], test: (v: T) => boolean): number {
  return vals.length ? vals.filter(test).length / vals.length : 0;
}

function colonne(t: Tableau, i: number, n = 200): string[] {
  const out: string[] = [];
  for (const l of t.lignes) {
    const v = (l[i] ?? "").trim();
    if (v && !estAbsent(v)) out.push(v);
    if (out.length >= n) break;
  }
  return out;
}

export type ColonnesVl = { date: number; vl: number; isin: number | null };

/** Repère les colonnes date, VL et (si présente) ISIN : par leur nom, sinon par leur contenu. */
export function colonnesVl(t: Tableau): ColonnesVl | null {
  const noms = t.entetes.map(normaliser);
  const vals = t.entetes.map((_, i) => colonne(t, i));
  const estDate = (i: number) => part(vals[i]!, (v) => lireDateVl(v) !== null) >= 0.8;
  const estNombre = (i: number) => part(vals[i]!, (v) => lireNombre(v) !== null) >= 0.8;
  const estIsin = (i: number) => part(vals[i]!, (v) => RE_ISIN.test(v.toUpperCase())) >= 0.8;

  const idx = t.entetes.map((_, i) => i);
  const isin = idx.find((i) => /\bisin\b/.test(noms[i]!) && estIsin(i)) ?? idx.find(estIsin) ?? null;
  const date =
    idx.find((i) => i !== isin && /\bdate\b/.test(noms[i]!) && estDate(i)) ?? idx.find((i) => i !== isin && estDate(i));
  if (date === undefined) return null;
  const vl =
    idx.find((i) => i !== date && i !== isin && /\b(vl|valeur liquidative|nav|cours|close|cloture|prix|price|valeur)\b/.test(noms[i]!) && estNombre(i)) ??
    idx.find((i) => i !== date && i !== isin && estNombre(i));
  if (vl === undefined) return null;
  return { date, vl, isin };
}

export type LectureVl = { series: Map<string, PointVl[]>; lignesIgnorees: number };

/**
 * Séries par ISIN. Sans colonne ISIN, tout va à `isinParDefaut` (le fonds de la fiche).
 * Une date en double garde la dernière ligne lue ; une VL nulle ou négative est ignorée.
 */
export function lireHistorique(t: Tableau, isinParDefaut?: string): LectureVl | null {
  const c = colonnesVl(t);
  if (!c) return null;
  if (c.isin === null && !isinParDefaut) return null;
  const parIsin = new Map<string, Map<string, number>>();
  let lignesIgnorees = 0;
  for (const l of t.lignes) {
    const isin = c.isin === null ? isinParDefaut! : (l[c.isin] ?? "").trim().toUpperCase();
    const date = lireDateVl(l[c.date] ?? "");
    const vl = lireNombre(l[c.vl] ?? "");
    if (!RE_ISIN.test(isin) || !date || vl === null || !(vl > 0) || vl > 1e9) {
      lignesIgnorees++;
      continue;
    }
    if (isinParDefaut && c.isin !== null && isin !== isinParDefaut) {
      lignesIgnorees++;
      continue;
    }
    const s = parIsin.get(isin) ?? new Map<string, number>();
    s.set(date, vl);
    parIsin.set(isin, s);
  }
  const series = new Map<string, PointVl[]>();
  for (const [isin, s] of parIsin) {
    series.set(isin, [...s.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, vl]) => ({ date, vl })));
  }
  return { series, lignesIgnorees };
}

export type BilanVl = { isin: string; points: number; du: string; au: string };

/**
 * Écrit les séries des fonds présents en base (les autres sont comptés à part).
 * Une VL déjà en base à la même date est remplacée par celle du fichier.
 */
export async function ecrireHistorique(
  pg: PGlite,
  series: Map<string, PointVl[]>,
): Promise<{ ecrits: BilanVl[]; inconnus: string[] }> {
  const isins = [...series.keys()];
  const connus = new Set(
    isins.length
      ? (await pg.query<{ isin: string }>("SELECT isin FROM investissement_funds WHERE isin = ANY($1::text[])", [isins])).rows.map((r) => r.isin)
      : [],
  );
  const ecrits: BilanVl[] = [];
  await pg.transaction(async (tx) => {
    for (const [isin, pts] of series) {
      if (!connus.has(isin) || pts.length === 0) continue;
      await tx.query(
        `INSERT INTO investissement_fund_prices (isin, price_date, nav, source_id)
         SELECT $1, d::date, v::numeric, $4 FROM unnest($2::text[], $3::float8[]) AS u(d, v)
         ON CONFLICT (isin, price_date) DO UPDATE SET nav = EXCLUDED.nav, source_id = EXCLUDED.source_id`,
        [isin, pts.map((p) => p.date), pts.map((p) => p.vl), SOURCE_VL_IMPORT],
      );
      ecrits.push({ isin, points: pts.length, du: pts[0]!.date, au: pts[pts.length - 1]!.date });
    }
  });
  return { ecrits, inconnus: isins.filter((i) => !connus.has(i)) };
}
