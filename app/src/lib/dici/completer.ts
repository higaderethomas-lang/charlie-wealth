// Compléter la fiche d'un fonds avec ce que dit son DICI. Règle : on ne remplit
// que les champs VIDES. Une valeur déjà en base vient d'un dépôt (Quantalys ou
// autre) que le CGP a validé ; le DICI la complète, il ne la contredit pas.
import type { PGlite } from "@electric-sql/pglite";
import { refreshDerived } from "@/lib/db/engine";

export type ChampDici =
  | "sri"
  | "ongoing_charges"
  | "entry_fee_max"
  | "exit_fee_max"
  | "sfdr_article"
  | "currency"
  | "inception_date"
  | "benchmark_index"
  | "management_company";

export const LIBELLES_DICI: Record<ChampDici, string> = {
  sri: "SRI",
  ongoing_charges: "frais courants",
  entry_fee_max: "frais d'entrée",
  exit_fee_max: "frais de sortie",
  sfdr_article: "article SFDR",
  currency: "devise",
  inception_date: "date de création",
  benchmark_index: "indice de référence",
  management_company: "société de gestion",
};

export const CHAMPS_DICI = Object.keys(LIBELLES_DICI) as ChampDici[];

/** « 2 % », « 2,5% », « 0 », « Néant », « Aucun » → fraction ; illisible → null. */
export function fractionDepuisTexte(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 && v <= 10 ? v / 100 : null;
  if (typeof v !== "string") return null;
  const t = v.trim().toLowerCase();
  if (/^(n[ée]ant|aucun|aucuns|sans frais|0)$/.test(t)) return 0;
  const m = t.match(/(\d{1,2}(?:[.,]\d{1,3})?)\s*%/);
  if (!m) return null;
  const n = Number(m[1]!.replace(",", "."));
  return n >= 0 && n <= 10 ? n / 100 : null;
}

/** Ce que la fiche lue apporte, dans les unités de la base (frais en fraction). */
export function valeursDici(fiche: Record<string, unknown>): Partial<Record<ChampDici, string | number>> {
  const out: Partial<Record<ChampDici, string | number>> = {};
  const sri = Number(fiche.sri);
  if (Number.isInteger(sri) && sri >= 1 && sri <= 7) out.sri = sri;
  const oc = typeof fiche.ongoing_charges === "number" ? fiche.ongoing_charges : Number.NaN;
  // Le DICI donne les frais courants en % (1,5 pour 1,5 %).
  if (Number.isFinite(oc) && oc >= 0 && oc <= 10) out.ongoing_charges = Math.round(oc * 1e4) / 1e6;
  const entree = fractionDepuisTexte(fiche.entry_fees_max);
  if (entree !== null) out.entry_fee_max = entree;
  const sortie = fractionDepuisTexte(fiche.exit_fees_max);
  if (sortie !== null) out.exit_fee_max = sortie;
  const sfdr = Number(fiche.sfdr_article);
  if (sfdr === 6 || sfdr === 8 || sfdr === 9) out.sfdr_article = sfdr;
  if (typeof fiche.currency === "string" && /^[A-Za-z]{3}$/.test(fiche.currency.trim())) {
    out.currency = fiche.currency.trim().toUpperCase();
  }
  if (typeof fiche.inception_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(fiche.inception_date)) {
    if (Number.isFinite(Date.parse(fiche.inception_date))) out.inception_date = fiche.inception_date;
  }
  // « Aucun », « Néant », « N/A » : le fonds n'a pas d'indice, ce n'est pas un nom d'indice.
  if (
    typeof fiche.benchmark === "string" &&
    fiche.benchmark.trim().length >= 3 &&
    !/^(aucun|aucune|n[ée]ant|n\/?a|non applicable|sans)\b/i.test(fiche.benchmark.trim())
  ) {
    out.benchmark_index = fiche.benchmark.trim().slice(0, 200);
  }
  if (typeof fiche.gestionnaire === "string" && fiche.gestionnaire.trim().length >= 2) {
    out.management_company = fiche.gestionnaire.trim().slice(0, 200);
  }
  return out;
}

/** Les seuls champs à écrire : ceux que le DICI apporte et que la base n'a pas. */
export function complements(
  existant: Partial<Record<ChampDici, unknown>>,
  apport: Partial<Record<ChampDici, string | number>>,
): Partial<Record<ChampDici, string | number>> {
  const out: Partial<Record<ChampDici, string | number>> = {};
  for (const k of CHAMPS_DICI) {
    const actuel = existant[k];
    const vide = actuel === null || actuel === undefined || actuel === "";
    if (vide && apport[k] !== undefined) out[k] = apport[k]!;
  }
  return out;
}

export class DiciAutreFonds extends Error {
  constructor(public isinDocument: string) {
    super(`Ce DICI concerne ${isinDocument}, pas ce fonds.`);
  }
}

/**
 * Écrit les compléments d'un DICI sur le fonds `isin`. Lève DiciAutreFonds si le
 * document porte un autre ISIN. Rend les champs écrits (vide si rien à ajouter),
 * ou null si le fonds n'existe pas.
 */
export async function completerFonds(
  pg: PGlite,
  isin: string,
  fiche: Record<string, unknown>,
  le = new Date(),
): Promise<ChampDici[] | null> {
  const docIsin = typeof fiche.isin === "string" ? fiche.isin.trim().toUpperCase() : "";
  if (/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(docIsin) && docIsin !== isin) throw new DiciAutreFonds(docIsin);

  const { rows } = await pg.query<Record<ChampDici, unknown>>(
    `SELECT ${CHAMPS_DICI.map((c) => `"${c}"`).join(", ")} FROM investissement_funds WHERE isin = $1`,
    [isin],
  );
  if (!rows[0]) return null;
  const ajout = complements(rows[0], valeursDici(fiche));
  const champs = Object.keys(ajout) as ChampDici[];
  if (champs.length === 0) return [];

  const date = le.toISOString().slice(0, 10);
  const sources = Object.fromEntries(champs.map((c) => [c, { source: "dici", date }]));
  const p: unknown[] = champs.map((c) => ajout[c]);
  const sets = champs.map((c, i) => `"${c}" = $${i + 1}`);
  p.push(JSON.stringify(sources), le.toISOString(), isin);
  const n = p.length;
  await pg.query(
    `UPDATE investissement_funds SET ${sets.join(", ")},
       "field_sources" = COALESCE("field_sources", '{}'::jsonb) || $${n - 2}::jsonb,
       "kid_parsed_at" = $${n - 1}, "updated_at" = $${n - 1}
     WHERE isin = $${n}`,
    p,
  );
  await refreshDerived(pg);
  return champs;
}
