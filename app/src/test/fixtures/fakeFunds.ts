// Fonds FICTIFS pour les tests et le banc de vitesse. Aucun n'existe : noms et ISIN
// sont inventés (préfixe pays réel, clé de contrôle valide pour passer `isValidIsin`).
// Unités conformes à docs/data-standards-v3.md : performances et volatilités en %,
// `ter` et `ongoing_charges` en fraction, `aum_eur` en euros entiers.

import type { PGlite } from "@electric-sql/pglite";

/** Générateur pseudo-aléatoire déterministe (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Clé de contrôle ISIN (Luhn sur les chiffres, lettres converties en nombres). */
export function isinCheckDigit(body: string): number {
  const digits = body
    .toUpperCase()
    .split("")
    .map((c) => (/[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c))
    .join("");
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 0) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return (10 - (sum % 10)) % 10;
}

export function fakeIsin(country: string, n: number): string {
  const body = `${country}${String(n).padStart(9, "0")}`;
  return `${body}${isinCheckDigit(body)}`;
}

const SOCIETES = ["Société Générale", "Carmignac", "Amundi", "Comgest", "Lazard Frères", "Édmond de Rothschild", "Sycomore", "DNCA"];
const THEMES = ["Actions Monde", "Obligations Euro", "Actions Europe", "Patrimoine", "Small Caps France", "Monétaire", "Actions Émergentes", "Flexible"];
const CLASSES = ["equity", "bond", "equity", "diversified", "equity", "money_market", "equity", "diversified"];
const REGIONS = ["monde", "europe", "france", "usa", "emergents"];
const TYPES = ["opcvm", "opcvm", "opcvm", "etf", "etf"];

export function fakeFunds(n: number, seed = 42): Array<Record<string, unknown>> {
  const r = rng(seed);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const round = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
  const out: Array<Record<string, unknown>> = [];
  for (let i = 0; i < n; i++) {
    const t = Math.floor(r() * THEMES.length);
    const societe = i === 0 ? "Société Générale" : pick(SOCIETES);
    const vol = round(3 + r() * 25);
    const p1 = round(-15 + r() * 40);
    const years = round(1 + r() * 20, 1);
    out.push({
      isin: fakeIsin(i % 2 ? "LU" : "FR", 100000 + i),
      name: i === 0 ? "Société Générale Actions" : `${societe} ${THEMES[t]} ${i}`,
      product_type: pick(TYPES),
      management_company: societe,
      management_company_normalized: societe,
      category_normalized: THEMES[t],
      asset_class: CLASSES[t],
      asset_class_broad: CLASSES[t],
      region_normalized: pick(REGIONS),
      currency: "EUR",
      srri: 1 + Math.floor(r() * 7),
      sri: 1 + Math.floor(r() * 7),
      aum_eur: Math.floor(5e6 + r() * 5e9),
      ter: round(0.001 + r() * 0.025, 4),
      ongoing_charges: round(0.001 + r() * 0.025, 4),
      performance_1y: p1,
      performance_3y: round(p1 * 2.5 + (r() - 0.5) * 10),
      performance_5y: round(p1 * 4 + (r() - 0.5) * 20),
      volatility_1y: vol,
      volatility_3y: round(vol * (0.8 + r() * 0.4)),
      sharpe_1y: round(p1 / vol),
      sharpe_3y: round(p1 / vol),
      max_drawdown_1y: -round(vol * (0.5 + r())),
      max_drawdown_3y: -round(vol * (0.8 + r() * 1.5)),
      sfdr_article: pick([6, 8, 8, 9]),
      pea_eligible: r() < 0.3,
      av_fr_eligible: r() < 0.7,
      cto_eligible: true,
      per_eligible: r() < 0.4,
      morningstar_rating: 1 + Math.floor(r() * 5),
      inception_date: `${2026 - Math.floor(years)}-01-15`,
      track_record_years: years,
      data_completeness: 60 + Math.floor(r() * 40),
      is_primary_share_class: true,
      labels: JSON.stringify(r() < 0.3 ? ["ISR"] : []),
    });
  }
  return out;
}

/** Insère des lignes dans investissement_funds, par paquets de 500. */
export async function insertFunds(pg: PGlite, rows: Array<Record<string, unknown>>): Promise<void> {
  if (rows.length === 0) return;
  const cols = Object.keys(rows[0]);
  const CHUNK = 500;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const part = rows.slice(i, i + CHUNK);
    const values: unknown[] = [];
    const tuples = part.map((row, j) => {
      const ph = cols.map((c, k) => {
        values.push(row[c]);
        return `$${j * cols.length + k + 1}`;
      });
      return `(${ph.join(",")})`;
    });
    await pg.query(
      `INSERT INTO investissement_funds (${cols.map((c) => `"${c}"`).join(",")}) VALUES ${tuples.join(",")}`,
      values,
    );
  }
}
