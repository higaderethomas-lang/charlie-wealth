#!/usr/bin/env node
// Nettoie un export `supabase db dump --schema public` pour en faire app/db/schema.sql.
//
// Usage : node scripts/clean-schema.mjs <export.sql> > db/schema.sql
//
// Retire tout ce qui est propre à Supabase (rôles, droits, RLS, réglages de session) et
// les objets qui n'ont plus de sens dans un outil local : tunnel commercial (leads,
// messages, invitations, résultats), analytics, admin, bouclier anti-scraping, tables de
// sauvegarde ponctuelles et contacts nominatifs.

import { readFileSync } from "node:fs";

const EXCLUDED = [
  /_backup_\d+$/,
  /^investissement_(leads|lead_messages|invitations|resultats|user_events|feedback|admin_auth|ai_usage|ip_allowlist|ip_blocklist|ip_cadence|shield_config|pipeline_runs|management_company_contacts)$/,
  /^investissement_metrics_/,
  /^charlie_dossier/,
  /^crm_/,
  /^inv_(admin_metrics|ai_rate_limit|data_rate_limit|purge_user_events|shield_report)$/,
];

const isExcluded = (name) => EXCLUDED.some((re) => re.test(name));

/** Découpe en instructions, en respectant chaînes, identifiants et corps `$tag$`. */
export function splitStatements(sql) {
  const out = [];
  let start = 0;
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    if (c === "-" && sql[i + 1] === "-") {
      const nl = sql.indexOf("\n", i);
      i = nl === -1 ? sql.length : nl + 1;
    } else if (c === "'" || c === '"') {
      i++;
      while (i < sql.length) {
        if (sql[i] === c && sql[i + 1] === c) i += 2;
        else if (sql[i] === c) { i++; break; }
        else i++;
      }
    } else if (c === "$") {
      const m = /^\$[A-Za-z_0-9]*\$/.exec(sql.slice(i));
      if (m) {
        const end = sql.indexOf(m[0], i + m[0].length);
        i = end === -1 ? sql.length : end + m[0].length;
      } else i++;
    } else if (c === ";") {
      out.push(sql.slice(start, i + 1).trim());
      start = i + 1;
      i++;
    } else i++;
  }
  const rest = sql.slice(start).trim();
  if (rest) out.push(rest);
  return out.filter(Boolean);
}

/** Noms d'objets `public` cités dans l'en-tête de l'instruction (avant tout corps). */
function objectNames(stmt) {
  const head = stmt.split(/\bAS\s+\$/)[0];
  return [...head.matchAll(/"public"\."([a-z_0-9]+)"/g)].map((m) => m[1]);
}

const DROP = [
  /^SET\s/i,
  /^SELECT pg_catalog\.set_config/i,
  /^(GRANT|REVOKE)\s/i,
  /^ALTER DEFAULT PRIVILEGES/i,
  /^ALTER\s+(TABLE|FUNCTION|VIEW|MATERIALIZED VIEW|SEQUENCE|SCHEMA|TYPE)\b[\s\S]*\bOWNER TO\b/i,
  /ENABLE ROW LEVEL SECURITY/i,
  /^CREATE POLICY/i,
  /^CREATE SCHEMA/i,
  /^COMMENT ON SCHEMA/i,
  /^COMMENT ON EXTENSION/i,
  /^CREATE EXTENSION/i,
  /^CREATE PUBLICATION/i,
  /^ALTER PUBLICATION/i,
  // Les taux de fonds euros sont des données de référence embarquées, présentes avant
  // que le CGP importe ses fonds : ils ne peuvent pas exiger la ligne du fonds.
  /ADD CONSTRAINT "investissement_fonds_euros_rates_isin_fkey"/,
];

export function cleanSchema(sql) {
  const kept = [];
  for (let stmt of splitStatements(sql)) {
    if (!/[A-Za-z]/.test(stmt.replace(/--.*$/gm, ""))) continue;
    if (DROP.some((re) => re.test(stmt))) continue;
    if (objectNames(stmt).some(isExcluded)) continue;
    stmt = stmt.replace(/"extensions"\./g, "").replace(/\bextensions\./g, "");
    kept.push(stmt);
  }
  return [
    "-- Structure de la base locale de Charlie Wealth.",
    "-- Générée par scripts/clean-schema.mjs depuis un export de la base de production",
    "-- (structure seule, aucune donnée). Les évolutions passent par db/migrations/.",
    "",
    "CREATE EXTENSION IF NOT EXISTS pg_trgm;",
    "CREATE EXTENSION IF NOT EXISTS unaccent;",
    "SET check_function_bodies = false;",
    "",
    kept.join("\n\n"),
    "",
  ].join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = process.argv[2];
  if (!file) {
    console.error("Usage : node scripts/clean-schema.mjs <export.sql>");
    process.exit(1);
  }
  process.stdout.write(cleanSchema(readFileSync(file, "utf8")));
}
