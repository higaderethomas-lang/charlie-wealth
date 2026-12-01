#!/usr/bin/env node
// Transforme un export « données seules » (`supabase db dump --data-only --use-copy`)
// des tables de référence en fichiers de seed versionnés :
//   db/seed/001_reference.sql.gz           petites tables, en INSERT
//   db/seed/002_<table>.tsv.gz             grosses tables, chargées par COPY
//
// Usage : node scripts/export-reference.mjs <export.sql>
//
// Les colonnes de prospection et de contact de Charlie sont vidées : elles ne quittent
// jamais la base de production.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SEED_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "db", "seed");

/** Tables embarquées (décision du 30/11/2026). Toute autre table est ignorée. */
export const TABLES = [
  "investissement_av_contract_terms",
  "investissement_av_fonds_euros_history",
  "investissement_av_fund_envelope_terms",
  "investissement_av_insurer_profiles",
  "investissement_av_lux_companies",
  "investissement_index_catalog",
  "investissement_index_composites",
  "investissement_index_prices",
  "investissement_benchmark_rules",
  "investissement_fonds_euros_rates",
  "investissement_management_companies",
];

/** Grosses tables : fichier TSV compressé, chargé par COPY. Colonnes gardées. */
export const BULK = {
  investissement_av_lux_eligibility: ["isin", "company_name", "contract_name", "source_url", "scraped_at"],
};

/** Colonnes remises à leur valeur par défaut (contacts et prospection internes à Charlie). */
export const BLANKED = {
  investissement_management_companies: [
    "phone", "generic_email", "email_pattern", "pitch_note", "is_target", "segment",
    "budget_install", "budget_recurrent", "team_page_url", "contacts_scanned_at",
    "actionnariat_note", "rep_note",
  ],
};

/** Une adresse e-mail n'a rien à faire dans un seed partagé, quelle que soit la colonne. */
const looksLikeEmail = (v) => /^[^\s@'"]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(v);

/** Valeur du format texte de COPY → littéral SQL. */
export function copyToLiteral(v) {
  if (v === "\\N") return "NULL";
  const s = v.replace(/\\(.)/g, (_, c) => ({ t: "\t", n: "\n", r: "\r", b: "\b", f: "\f", v: "\v", "\\": "\\" })[c] ?? c);
  return `'${s.replace(/'/g, "''")}'`;
}

/** Lit les blocs COPY d'un export : { table, columns, rows (champs bruts) }. */
export function* copyBlocks(text) {
  const re = /^COPY "public"\."([a-z_0-9]+)" \(([^)]*)\) FROM stdin;\n([\s\S]*?)^\\\.$/gm;
  for (const m of text.matchAll(re)) {
    const columns = [...m[2].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    const rows = m[3].split("\n").filter((l) => l.length > 0).map((l) => l.split("\t"));
    yield { table: m[1], columns, rows };
  }
}

function main(file) {
  const text = readFileSync(file, "utf8");
  mkdirSync(SEED_DIR, { recursive: true });
  const sql = ["-- Données de référence compilées par Charlie. Générées par scripts/export-reference.mjs."];
  for (const { table, columns, rows } of copyBlocks(text)) {
    if (BULK[table]) {
      const keep = BULK[table].map((c) => columns.indexOf(c));
      const lines = [BULK[table].join("\t"), ...rows.map((r) => keep.map((i) => r[i]).join("\t"))];
      writeFileSync(join(SEED_DIR, `002_${table}.tsv.gz`), gzipSync(lines.join("\n") + "\n", { level: 9 }));
      console.error(`${table} : ${rows.length} lignes (TSV)`);
      continue;
    }
    if (!TABLES.includes(table)) continue;
    const blank = new Set(BLANKED[table] ?? []);
    const cols = columns.map((c) => `"${c}"`).join(", ");
    for (let i = 0; i < rows.length; i += 500) {
      const values = rows
        .slice(i, i + 500)
        .map((r) => `(${r.map((v, j) => (blank.has(columns[j]) ? "DEFAULT" : looksLikeEmail(v) ? "NULL" : copyToLiteral(v))).join(", ")})`);
      sql.push(`INSERT INTO "${table}" (${cols}) VALUES\n${values.join(",\n")};`);
    }
    console.error(`${table} : ${rows.length} lignes`);
  }
  writeFileSync(join(SEED_DIR, "001_reference.sql.gz"), gzipSync(sql.join("\n\n") + "\n", { level: 9 }));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!process.argv[2]) {
    console.error("Usage : node scripts/export-reference.mjs <export.sql>");
    process.exit(1);
  }
  main(process.argv[2]);
}
