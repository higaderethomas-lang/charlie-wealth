# Base locale PGlite — plan de mise en œuvre

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remplacer Supabase par une base PGlite locale, créée au premier lancement, avec la structure de production et les données de référence de Charlie, sans changer le comportement des deux onglets.

**Architecture:** `app/src/lib/db/` contient le moteur (singleton PGlite + application du schéma et des migrations), un compilateur de requêtes au contrat du sous-ensemble `supabase-js` utilisé, et `rpc()`. Les sites d'appel changent seulement leur import. Le bouclier, les limites de débit, l'analytics, l'admin, le sitemap et robots disparaissent.

**Tech Stack:** Next.js 16, Node 26, TypeScript strict, vitest, `@electric-sql/pglite@0.5.16` (extensions `pg_trgm`, `unaccent` via `@electric-sql/pglite/contrib/*`).

**Spec:** `docs/superpowers/specs/2026-11-30-base-locale-pglite-design.md`

## Global Constraints

- Ne jamais affaiblir `app/src/lib/simulateurs/horsCatalogue.ts` ni `app/src/test/simulateursHorsPerimetre.regression-1.test.ts` (sauf retrait de l'assertion sitemap si `sitemap.ts` disparaît : la remplacer par une assertion équivalente sur ce qui reste).
- Textes visibles : français, sobres, pas de tiret cadratin, conformes à `design.md`.
- Lire `app/node_modules/next/dist/docs/` avant d'écrire du code Next (cf. `app/AGENTS.md`).
- SQL toujours paramétré ; noms de table/colonne validés contre le schéma.
- Dossier de données : `app/data/pgdata/` par défaut, surchargé par `DATA_DIR` ; ignoré par git.
- Le démarrage marche avec un `.env.local` vide.
- Vérification de fin de tâche : `cd app && npx tsc --noEmit && npm test` vert.
- Aucune donnée de fonds, prix, composition, lead, événement ou contact nominatif dans le repo.

## Review Focus

1. Deux requêtes simultanées au premier lancement → une seule création de base (pas de double application du schéma). Test dans Task 1.
2. Une valeur utilisateur contenant `'`, `,`, `(` ou `.` dans un filtre `or()`/`ilike()` → aucune injection, résultat correct. Test dans Task 2.
3. Recherche floue avec accents (« societe generale » vs « Société Générale ») → retrouve le fonds. Test dans Task 5.
4. Fiche d'un ISIN absent ou mal formé → 404, jamais 500. Test dans Task 6.
5. `next build` sans dossier de données → réussit sans ouvrir la base. Vérifié dans Task 6.

---

### Task 1: Schéma nettoyé + moteur PGlite

**Files:**
- Create: `app/db/schema.sql`, `app/db/migrations/.gitkeep`, `app/scripts/clean-schema.mjs`, `app/src/lib/db/engine.ts`
- Modify: `app/package.json` (dépendance `@electric-sql/pglite@0.5.16`), `.gitignore` (`app/data/`)
- Test: `app/src/test/db/engine.test.ts`

**Interfaces:**
- Produces: `getPg(): Promise<PGlite>` (singleton, crée la base au premier appel) ; `createPg(opts?: { dataDir?: string }): Promise<PGlite>` (instance neuve, `dataDir` absent = mémoire, utilisée par les tests) ; `applySchema(pg: PGlite): Promise<void>` (applique `schema.sql`, puis `db/seed/*.sql`, puis `db/migrations/*.sql` dans l'ordre, suivi dans `schema_version(name text primary key, applied_at timestamptz)`).

- [ ] **Step 1:** `clean-schema.mjs <dump.sql> > app/db/schema.sql` : lit l'export `supabase db dump` (dans le scratchpad, hors repo) et retire : `ALTER ... OWNER`, `GRANT/REVOKE`, `ENABLE ROW LEVEL SECURITY`, `CREATE POLICY`, `SET` de session, `COMMENT ON EXTENSION`, préfixe `extensions.`, tables `*_backup_*`, et tables/fonctions du tunnel et du bouclier : `investissement_leads`, `_lead_messages`, `_invitations`, `_resultats`, `_user_events`, `_feedback`, `_admin_auth`, `_ai_usage`, `_ip_allowlist`, `_ip_blocklist`, `_ip_cadence`, `_shield_config`, `_pipeline_runs`, `_management_company_contacts`, `inv_data_rate_limit`, `inv_ai_rate_limit` (et leurs index, vues, triggers dépendants). Ajoute en tête `CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS unaccent;`.
- [ ] **Step 2: Tests**
  - `applique le schéma sur une base neuve` : `createPg()` + `applySchema` sans erreur ; `select count(*) from information_schema.tables where table_name='investissement_funds'` = 1.
  - `expose toutes les fonctions appelées par le code` : pour chaque nom de `get_contract_overview get_contracts_list get_data_freshness get_fund_contract_economics get_fund_insurers get_insurers_list get_management_companies_list get_partner_attributes get_screener_filter_options get_similar_funds inv_compter_fiches inv_fund_correlation inv_fund_factor_betas inv_funds_search inv_nlp_cache_get inv_portfolio_analyze inv_resolve_funds_by_name inv_search_funds_fuzzy`, une ligne dans `pg_proc`.
  - `n'applique qu'une fois` : `applySchema` deux fois de suite → pas d'erreur, `schema_version` inchangée.
  - `getPg concurrent` : `Promise.all([getPg(), getPg()])` avec `DATA_DIR` temporaire → même instance.
- [ ] **Step 3:** Implémenter `engine.ts` ; corriger `schema.sql` jusqu'à ce que les tests passent (ce qui ne passe pas sur PGlite est noté en tête de `schema.sql`).
- [ ] **Step 4:** `npx vitest run src/test/db/engine.test.ts` PASS.
- [ ] **Step 5:** Commit `feat(db): schéma local et moteur PGlite`.

### Task 2: Compilateur de requêtes au contrat supabase-js

**Files:**
- Create: `app/src/lib/db/query.ts`, `app/src/lib/db/orGrammar.ts`, `app/src/lib/db/index.ts`
- Test: `app/src/test/db/query.test.ts`

**Interfaces:**
- Consumes: `getPg()` (Task 1).
- Produces: `export const db: { from(table: string): QueryBuilder; rpc(fn: string, args?: Record<string, unknown>, opts?: { count?: "exact" }): QueryBuilder; sql<T>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T[]>; transaction<T>(fn: (tx) => Promise<T>): Promise<T>; refreshDerived(): Promise<void> }` dans `@/lib/db`. `QueryBuilder` est thenable et rend `{ data, error, count }` comme supabase-js ; méthodes : `select(cols?, { count?, head? })`, `eq neq gt gte lt lte in not is ilike like contains overlaps match or filter order range limit single maybeSingle insert upsert(rows, { onConflict? }) update delete`. `error` est `{ message, code }` ou `null` ; une table/colonne inconnue rend `error`, jamais une exception.
- `rpc` peut être suivi de `select/eq/order/range/limit` (cas de `api/funds/route.ts`) : enveloppe `select ... from fn(args) ...`. Arguments nommés : `fn(a => $1, b => $2)`.
- `refreshDerived()` : `REFRESH MATERIALIZED VIEW` sur chaque `*_mv` du schéma.

- [ ] **Step 1: Tests** (base mémoire avec une table de test créée dans le `beforeAll`) : un test par méthode avec le SQL attendu et le résultat ; `or("name.ilike.%a%,isin.eq.FR0000000001")` ; `or` imbriqué `and(...)` ; valeur avec `'`, `,`, `(` dans `ilike` → pas d'injection (une ligne piège `x'); drop table t;--` reste une valeur) ; colonne inconnue → `error.message` contient le nom ; `single()` sur 0 ligne → `error`, `maybeSingle()` → `data: null` ; `select("*", { count: "exact", head: true })` → `count` seul ; `rpc` + `range`.
- [ ] **Step 2:** Lancer, voir échouer.
- [ ] **Step 3:** Implémenter. Grammaire `or()` : couvrir exactement les formes présentes dans `grep -rn "\.or(" app/src --exclude-dir=test`.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(db): requêtes au contrat supabase-js sur PGlite`.

### Task 3: Test de vitesse (porte go/no-go)

**Files:**
- Create: `app/scripts/bench-db.mjs`, `app/src/test/fixtures/fakeFunds.ts`

**Interfaces:**
- Produces: `fakeFunds(n: number, seed?: number): Array<Record<string, unknown>>` (fonds fictifs, ISIN valides `XX` + 9 chiffres + clé, noms avec accents, colonnes réellement lues par la recherche) ; réutilisé par les tests de Task 5.

- [ ] **Step 1:** `bench-db.mjs` : base mémoire + schéma, insère `fakeFunds(45000)`, `refreshDerived()`, puis chronomètre 5 fois chacun : `inv_funds_search` avec 3 filtres types, `inv_search_funds_fuzzy('societe generale')`, `get_similar_funds` sur un ISIN. Affiche médiane et max.
- [ ] **Step 2:** `node scripts/bench-db.mjs`. Critère : médiane < 1 000 ms pour chaque appel.
- [ ] **Step 3:** Si échec : ajouter/ajuster les index dans `schema.sql` et relancer. Si toujours au-dessus, **arrêter et rapporter les chiffres à Thomas** (option B).
- [ ] **Step 4:** Commit `test(db): banc de vitesse sur 45 000 fonds`.

### Task 4: Données de référence

**Files:**
- Create: `app/scripts/export-reference.mjs`, `app/db/seed/reference.sql`
- Test: `app/src/test/db/seed.test.ts`

**Interfaces:**
- Consumes: `applySchema` (applique `db/seed/*.sql` après `schema.sql`).

- [ ] **Step 1:** Arrêter la liste des tables de référence : celles du spec §2 bis, croisées avec ce que lit le code conservé (`grep` des noms de table dans `app/src` et dans les corps des fonctions de `schema.sql`). **Montrer la liste et le nombre de lignes par table à Thomas avant d'écrire le fichier.**
- [ ] **Step 2:** `export-reference.mjs` produit `reference.sql` (`INSERT` multi-lignes) depuis le projet lié via `supabase db dump --linked --data-only --schema public` filtré sur la liste, en local seulement.
- [ ] **Step 3: Tests** : base neuve → chaque table de la liste a ≥ 1 ligne ; `get_insurers_list()` rend ≥ 1 ligne ; aucune table hors liste n'a de ligne (`investissement_funds` = 0).
- [ ] **Step 4:** PASS. Commit `feat(db): données de référence embarquées`.

### Task 5: Rebrancher le code et retirer Supabase

**Files:**
- Modify: les 31 fichiers qui importent `@/lib/supabase` (import → `import { db } from "@/lib/db"`, `supabase.` → `db.`) ; les 13 tests qui mockent `@/lib/supabase` (→ `@/lib/db`).
- Delete: `src/lib/supabase.ts`, `src/lib/rateLimit.ts`, `src/lib/agentDetect.ts`, `src/lib/botFilter*`, `src/lib/analytics.ts`, `src/lib/adminAuth.ts`, `src/lib/robotsVerifies.ts`, `src/app/sitemap.ts`, `src/app/robots.ts`, `src/lib/sitemapPaths.ts`, `supabase/` (racine), leurs tests ; dépendances `@supabase/supabase-js`, `@vercel/analytics`.
- Modify: `src/proxy.ts` (retirer admin, bouclier ; supprimer le fichier s'il ne fait plus rien), chaque route API (retirer `guardData`, `dataRateLimit`, `botGuard`, `aiRateLimit`, `logEvent`, `trackVercel`), `src/app/layout.tsx` (retirer Vercel Analytics, JSON-LD et Open Graph publics).
- Test: `app/src/test/db/rpc.integration.test.ts`

**Interfaces:**
- Consumes: `db` (Task 2), `fakeFunds` (Task 3).

- [ ] **Step 1: Tests d'intégration** : base mémoire + schéma + seed + `fakeFunds(50)` ; pour chacune des 18 fonctions listées en Task 1, un appel via `db.rpc` avec des arguments valides → `error === null` et forme attendue (clés lues par l'appelant). Plus : `inv_search_funds_fuzzy('societe generale')` retrouve le fonds fictif « Société Générale Actions ».
- [ ] **Step 2:** Rebrancher les imports, retirer les gardes et l'analytics, supprimer les fichiers. `grep -rn "supabase\|guardData\|dataRateLimit\|logEvent" app/src` ne rend plus que des commentaires à nettoyer.
- [ ] **Step 3:** Supprimer ou adapter les tests qui ne portaient que sur le bouclier, l'analytics, le sitemap et l'admin (`routeGuards`, `shieldGuard`, `scrapeAlert`, `robots`, etc.).
- [ ] **Step 4:** `npx tsc --noEmit && npm test` PASS.
- [ ] **Step 5:** Commit `refactor(db): l'app lit la base locale, Supabase et le bouclier retirés`.

### Task 6: Base vide, build, configuration

**Files:**
- Modify: `src/app/(app)/fonds/[isin]/page.tsx`, `src/app/(app)/recherche/resultat/page.tsx`, `src/components/portfolio/StudioInputs.tsx` (ou le composant qui lance la construction), `.env.example`, `README.md`, `CLAUDE.md` (section navigateur automatisé et bouclier : retirer)
- Test: `app/src/test/db/baseVide.test.tsx`

- [ ] **Step 1: Tests** : base mémoire avec schéma + seed, sans fonds : la route `/api/funds` rend `{ data: [] }` en 200 ; la page fiche avec `LU0000000000` et avec `pasunisin` appelle `notFound()` ; le rendu de l'écran résultat de recherche contient « Aucun fonds dans votre base ».
- [ ] **Step 2:** Implémenter les états vides (texte exact : « Aucun fonds dans votre base. Importez vos données pour commencer. » ; portefeuille : « Ajoutez des fonds à votre base pour construire un portefeuille. »).
- [ ] **Step 3:** Les pages qui lisent la base sont dynamiques (`export const dynamic = "force-dynamic"` ou l'équivalent Next 16 trouvé dans la doc locale). `.env.example` ne garde que `NEXT_PUBLIC_SITE_URL=http://localhost:3000`, `DATA_DIR=` et le bloc IA. README : installation en trois commandes, emplacement des données, comment repartir de zéro (supprimer `app/data/`).
- [ ] **Step 4:** `rm -rf app/data && npm run build && npm start` : build OK, puis `/`, `/recherche`, `/recherche/resultat`, `/portefeuille`, `/fonds/LU0000000000` (404) répondent sans 500 ; `app/data/pgdata` créé au premier appel.
- [ ] **Step 5:** `npx tsc --noEmit && npm test` PASS. Commit `feat: base vide propre, build local, configuration minimale`.
