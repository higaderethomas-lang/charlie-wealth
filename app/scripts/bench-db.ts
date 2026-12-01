// Banc de vitesse de la base locale : ~45 000 fonds fictifs, recherches types.
// Usage : npx tsx scripts/bench-db.ts [nombre]
// Critère : médiane sous 1 000 ms pour chaque requête.

import { createPg, applySchema } from "../src/lib/db/engine";
import { fakeFunds, insertFunds } from "../src/test/fixtures/fakeFunds";

async function chrono(label: string, fn: () => Promise<unknown>, runs = 5) {
  const t: number[] = [];
  for (let i = 0; i < runs; i++) {
    const s = performance.now();
    await fn();
    t.push(performance.now() - s);
  }
  t.sort((a, b) => a - b);
  const med = t[Math.floor(t.length / 2)];
  console.log(`${med < 1000 ? "OK " : "LENT"} ${label.padEnd(44)} médiane ${med.toFixed(0)} ms, max ${t[t.length - 1].toFixed(0)} ms`);
  return med;
}

async function main() {
  const n = Number(process.argv[2] ?? 45000);
  const pg = await createPg();
  await applySchema(pg);
  const s = performance.now();
  const funds = fakeFunds(n);
  await insertFunds(pg, funds);
  await pg.exec("ANALYZE");
  console.log(`${n} fonds insérés en ${((performance.now() - s) / 1000).toFixed(1)} s`);

  const meds = [
    await chrono("écran recherche (3 filtres, tri, page 1)", () =>
      pg.query(
        `SELECT * FROM investissement_funds_cgp WHERE product_type = 'opcvm' AND risk_score <= 4 AND av_fr_eligible
         ORDER BY aum_eur DESC NULLS LAST LIMIT 25`,
      )),
    await chrono("compte de l'écran recherche", () =>
      pg.query(
        `SELECT count(*) FROM investissement_funds_cgp WHERE product_type = 'opcvm' AND risk_score <= 4 AND av_fr_eligible`,
      )),
    await chrono("recherche floue « societe generale »", () =>
      pg.query(`SELECT * FROM inv_search_funds_fuzzy('societe generale', 50)`)),
    await chrono("recherche par nom inv_funds_search", () =>
      pg.query(`SELECT isin FROM inv_funds_search('carmignac patrimoine') LIMIT 25`)),
    await chrono("fonds similaires", () =>
      pg.query(`SELECT get_similar_funds($1, 6)`, [funds[10].isin])),
  ];
  await pg.close();
  const ok = meds.every((m) => m < 1000);
  console.log(ok ? "\nVERDICT : vitesse suffisante" : "\nVERDICT : trop lent");
  process.exit(ok ? 0 : 1);
}

if (process.argv[1]?.endsWith("bench-db.ts")) {
  main().catch((e: Error) => {
    console.error(`ERREUR : ${e.message}`);
    process.exit(2);
  });
}
