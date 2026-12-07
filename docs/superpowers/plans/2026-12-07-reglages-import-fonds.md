# Onglet Réglages (dépôt des fonds lu par IA) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un CGP qui vient de cloner Charlie Wealth dépose l'export de son outil (Quantalys ou autre) dans un onglet Réglages, valide un aperçu, et retrouve ses fonds dans la recherche et le portefeuille ; il y pose aussi sa clé IA et voit l'état de sa base.

**Architecture:** Pipeline serveur en quatre modules purs sous `app/src/lib/depot/` : lecture du fichier → correspondance (Quantalys intégrée, sinon IA sur en-têtes + 10 lignes) → conversion par transformations fermées et gardes-fous d'unité → écriture upsert transactionnelle. Une table `parametres` (migration) porte la clé IA et l'état du dernier dépôt ; un accesseur unique `cleIa()` remplace les lectures de `process.env.ANTHROPIC_API_KEY`. Routes `/api/reglages/*`, page `/reglages` en pied de rail.

**Tech Stack:** Next.js 16 (App Router, lire `app/AGENTS.md`), TypeScript strict, PGlite (`@/lib/db`), `xlsx` (déjà en dépendance), `@anthropic-ai/sdk` (déjà en dépendance), vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-07-reglages-import-fonds-design.md` (lire en entier avant toute tâche).

## Global Constraints

- Tout se passe dans `app/`. Vérification : `cd app && npx tsc --noEmit && npm test`.
- `design.md` fait autorité pour tout texte et toute interface : français, sobre, **aucun cadratin `—` dans l'UI** (un test `cadratinUi.test.ts` le vérifie), pas de `!` ni d'emoji, verbe **« Déposer »** pour charger un fichier, « Réinitialiser » pour remettre à zéro, chiffres via `@/lib/format`.
- Unités en base (`docs/data-standards-v3.md`) : `performance_1y/3y/5y` en **% absolu** (12.5 = 12,5 %), 3y et 5y **cumulés** ; `volatility_*` en % absolu ; `max_drawdown_*` en **% négatif** (-19.07) ; `ter`, `ongoing_charges`, `entry_fee_max`, `exit_fee_max` en **fraction**, bornées [0 ; 0,5].
- Les tests n'appellent ni l'IA ni le réseau : le client Anthropic est injecté et simulé.
- Aucune donnée réelle (export Quantalys, ISIN réel) dans le dépôt : fixtures fictives seulement (ISIN via `fakeIsin` de `src/test/fixtures/fakeFunds.ts`).
- Ne jamais toucher `src/lib/simulateurs/horsCatalogue.ts` ni `src/test/simulateursHorsPerimetre.regression-1.test.ts`.
- Schéma : uniquement par un nouveau fichier `app/db/migrations/001_parametres.sql` (le dossier est vide aujourd'hui ; `applySchema` applique les migrations une fois, dans l'ordre).
- Modèle IA : `EXTRACTION_MODEL` de `src/lib/claude.ts`.
- Limites : fichier ≤ 30 Mo, ≤ 50 000 lignes ; appel IA borné à 60 s ; seuil de fraîcheur 45 jours.
- Commits sur la branche `feat/reglages-import-fonds`, message en français, terminé par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Un vrai export Quantalys : UTF-16 LE **sans BOM**, `;`, CRLF, `N/A`, ligne vide finale. Il doit se lire sans IA, avec les performances passées de fraction en % (Tâches 2 et 4).
2. Un CSV réenregistré par Excel en UTF-8 avec BOM, `;` et virgule décimale. Il doit se lire à l'identique (Tâche 2).
3. Une colonne Excel au format % : la valeur brute est une fraction alors que l'IA déclare « pourcentage ». La médiane hors bornes doit lever « Unité douteuse » et proposer l'autre unité (Tâche 3).
4. Un second dépôt où une cellule est vide, ou une colonne absente, pour un fonds déjà en base. La valeur existante doit rester (Tâche 6).
5. « Valider » envoyé avec un jeton expiré ou déjà consommé : il faut un 410 avec un message clair, et rien d'écrit (Tâche 7).

---

### Task 1: Table de paramètres et accesseur unique de la clé IA

**Files:**
- Create: `app/db/migrations/001_parametres.sql`
- Create: `app/src/lib/parametres.ts`
- Create: `app/src/lib/cleIa.ts`
- Modify: `app/src/lib/claude.ts:11`, `app/src/app/api/releve/route.ts:22`, `app/src/app/api/dici/parse/route.ts:10`, `app/src/lib/allocationReview.ts:22`, `app/src/app/api/portfolio/review/route.ts:25`, et toute autre lecture de `process.env.ANTHROPIC_API_KEY` trouvée par `grep -rn ANTHROPIC_API_KEY app/src` (hors tests).
- Test: `app/src/test/db/parametres.test.ts`, `app/src/test/cleIa.test.ts`

**Interfaces:**
- Produces:
  - table `parametres (cle text PRIMARY KEY, valeur jsonb NOT NULL, modifie_le timestamptz NOT NULL DEFAULT now())`
  - `lireParametre<T>(cle: string, db?: Db): Promise<T | null>` ; `ecrireParametre(cle: string, valeur: unknown, db?: Db): Promise<void>` ; `supprimerParametre(cle: string, db?: Db): Promise<void>` (dans `parametres.ts`, `db` par défaut = `@/lib/db`)
  - `cleIa(db?: Db): Promise<string | null>` : la base (`cle_ia`), puis `process.env.ANTHROPIC_API_KEY`, sinon null. Une chaîne vide compte comme absente.
  - `clientIa(db?: Db): Promise<Anthropic | null>` : un client construit avec `cleIa()`. Il est recréé quand la clé change : on garde en mémoire le couple (clé, client).
  - `invaliderClientIa(): void`, appelée après chaque écriture ou suppression de la clé.
  - `masquerCle(cle: string): string`, qui rend `"••••" + 4 derniers caractères`.

- [ ] **Step 1: Write the failing tests**

`parametres.test.ts` (`// @vitest-environment node`, PGlite en mémoire avec `applySchema(pg, { seed: false })`). Il vérifie trois choses :
- écrire puis lire `{a:1}` rend `{a:1}` ;
- réécrire la même clé remplace la valeur ;
- supprimer, puis lire, rend `null`.

`cleIa.test.ts` vérifie quatre comportements :
- la base l'emporte sur l'environnement : `ecrireParametre("cle_ia","sk-base")` avec `process.env.ANTHROPIC_API_KEY="sk-env"` rend `"sk-base"` ;
- sans valeur en base, la fonction rend `"sk-env"` ;
- avec `""` en base et rien dans l'environnement, elle rend `null` ;
- `masquerCle("sk-ant-abcdef1234")` vaut `"••••1234"`.

- [ ] **Step 2:** Run `cd app && npx vitest run src/test/db/parametres.test.ts src/test/cleIa.test.ts`. Expected: FAIL, modules introuvables.
- [ ] **Step 3:** Implement the migration and both modules. Then replace each direct `new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })` with `await clientIa()`. When it returns `null`, each route keeps its current behaviour for a missing key (read each call site). In `portfolio/review` the condition becomes `AI_REVIEW_ENABLED !== "1" || !(await cleIa())`.
- [ ] **Step 4:** Run the two tests plus `npx tsc --noEmit && npm test`. Expected: PASS, with the existing suite still green.
- [ ] **Step 5:** Commit `Réglages : table des paramètres et clé IA lue depuis la base`.

### Task 2: Lecture d'un fichier déposé

**Files:**
- Create: `app/src/lib/depot/lecture.ts`
- Test: `app/src/test/depot/lecture.test.ts`

**Interfaces:**
- Produces: `type Tableau = { entetes: string[]; lignes: string[][] }`. Every cell is raw text, trimmed. For xlsx, numeric cells are rendered as their **raw** value with a point (`0.0123`), never as the displayed format.
- Produces: `lireFichier(octets: Uint8Array, nomFichier: string): Tableau`. It throws `ErreurDepot` (exported, with `code: "format_illisible" | "trop_volumineux" | "vide"` and a `message` in French for the user).

- [ ] **Step 1: Write the failing tests.** Fictitious data, files built in the test:
  - UTF-16 LE without BOM, `;`, CRLF, trailing empty line, one `N/A` cell. Expect 2 rows, the header intact, and `N/A` kept as text.
  - UTF-8 with BOM, `;`, decimal comma. The first header has no BOM left.
  - UTF-8, `,` separator, quoted fields containing a `,`.
  - Tab separator.
  - xlsx built with `XLSX.utils.aoa_to_sheet` containing a numeric cell 0.0123 formatted `0.00%`. The cell is read as `"0.0123"`.
  - 30 Mo + 1 octet gives `trop_volumineux`. 50 001 rows give `trop_volumineux`. A header with no rows gives `vide`. A random binary gives `format_illisible`.
- [ ] **Step 2:** Run `npx vitest run src/test/depot/lecture.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement it.
  - **Encoding:** BOM first. Without a BOM, if more than 30 % of the odd bytes among the first 2,000 are `0x00`, read UTF-16 LE (even bytes: UTF-16 BE). Otherwise read UTF-8.
  - **Separator:** the one among `;`, `,`, tab that occurs most often in the first line, outside quotes.
  - **Excel:** `.xlsx`/`.xls` are read through `xlsx`, first sheet, `raw: true`.
  - **Empty rows** are dropped.
- [ ] **Step 4:** Run the test. Expected: PASS.
- [ ] **Step 5:** Commit `Dépôt : lecture des CSV (encodages, séparateurs) et des fichiers Excel`.

### Task 3: Correspondance, transformations et gardes-fous d'unité

**Files:**
- Create: `app/src/lib/depot/correspondance.ts` (types and validation)
- Create: `app/src/lib/depot/conversion.ts`
- Test: `app/src/test/depot/conversion.test.ts`

**Interfaces:**
- Produces (`correspondance.ts`):
  - `CHAMPS_CIBLES`, a frozen table where each target field carries `{ champ, libelle, type: "texte"|"entier"|"booleen"|"nombre"|"sfdr"|"date"|"labels", unite?: "pourcent"|"fraction"|"pourcent_negatif", periode?: 1|3|5 }`. The implementer draws the list from the columns that `src/test/fixtures/fakeFunds.ts` fills and that the screens and RPCs read (spec §2). It must contain at least:
    - `isin`, `name`, `management_company`, `currency`, `product_type`, `category` ;
    - `sri`, `srri` ;
    - `performance_1y/3y/5y` ;
    - `volatility_1y/3y`, `sharpe_1y/3y`, `max_drawdown_1y/3y` ;
    - `ongoing_charges`, `ter`, `entry_fee_max`, `exit_fee_max` ;
    - `pea_eligible`, `pea_pme_eligible` ;
    - `sfdr_article`, `labels`, `aum_eur`, `min_subscription_eur`, `benchmark_index`.
    The French `libelle` is used by the preview.
  - `type ChampCible = (typeof CHAMPS_CIBLES)[number]["champ"]`.
  - `type LigneCorrespondance = { champ: ChampCible; colonne: string; source: "fraction" | "pourcent" | "nombre" | "texte" | "entier" | "booleen" | "sfdr" | "date" | "labels"; forme?: "cumulee" | "annualisee" }`.
  - `type Correspondance = { origine: "quantalys" | "ia"; lignes: LigneCorrespondance[]; dateDonnees?: { colonne: string } }`.
  - `validerCorrespondance(c: unknown, entetes: string[]): Correspondance`. It throws if the shape is wrong, if a column is absent from `entetes`, if a field is unknown or duplicated, if `isin` or `name` is missing, or if a `source` does not fit the target type.
- Produces (`conversion.ts`):
  - `type FondsConverti = { isin: string } & Partial<Record<ChampCible, string | number | boolean | string[] | null>>`.
  - `type Ecart = { ligne: number; motif: "isin_absent" | "isin_invalide" | "nom_absent" | "doublon" | "hors_perimetre" | "valeur_hors_bornes"; champ?: ChampCible }`.
  - `type AlerteUnite = { champ: ChampCible; mediane: number; proposition: "fraction" | "pourcent" }`.
  - `convertir(t: Tableau, c: Correspondance): { fonds: FondsConverti[]; ecarts: Ecart[]; alertes: AlerteUnite[]; dateDonnees: string | null }`.

- [ ] **Step 1: Write the failing tests** (one `it` per rule):
  - `"0,0093"` with source fraction to `performance_1y` gives `0.93`. `"12,5 %"` with source pourcent gives `12.5`.
  - `"-0,2249"` with source fraction to `max_drawdown_3y` gives `-22.49`, and `"22,49"` with source pourcent gives `-22.49` too: always negative.
  - `"0,0216"` with source fraction to `ongoing_charges` gives `0.0216`. `"2,16 %"` with source pourcent gives `0.0216`.
  - An annualised 3-year performance of 10 % (`forme: "annualisee"`, `"0,10"` fraction) gives `33.1` (cumulated, rounded to 2 decimals).
  - `N/A`, `-`, empty cell, `n.d.` all mean the field is absent from the object (not `null`).
  - Booleans: `Oui`, `oui`, `Yes`, `1`, `X` are `true`. `Non`, `No`, `0` are `false`. Empty means absent.
  - SFDR: `"Article 8"`, `"8"` and `"Art. 9"` give 8, 8 and 9. `"Article 6"` gives 6. Any other text means absent.
  - Dates: `"2026-09-30"`, `"30/09/2026"` and Excel serial `46295` all give `"2026-09-30"`. `dateDonnees` is the most recent date of the column.
  - Rejected rows:
    - an empty ISIN gives `isin_absent` ;
    - `FR0000000000` with a wrong check digit gives `isin_invalide` (use `isValidIsin` from `@/lib/releve`) ;
    - an empty name gives `nom_absent` ;
    - an ISIN repeated twice gives `doublon`, and the last row wins ;
    - a `product_type` cell reading « Action » or « Obligation » gives `hors_perimetre`.
  - An isolated `ongoing_charges` value of 0.8 (fraction) gives an `Ecart valeur_hors_bornes` and the field is absent for that fund.
  - **Review Focus 3.** A file with 20 funds whose `ongoing_charges` are around 0.015, read with `source: "pourcent"`: the median of 0.00015 falls outside [0.001 ; 0.04], so `alertes` contains `{ champ: "ongoing_charges", proposition: "fraction" }`. The same applies to `volatility_3y` outside [1 ; 60] %.
- [ ] **Step 2:** Run `npx vitest run src/test/depot/conversion.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement it. Bounds are checked after conversion: fees in [0 ; 0.5], everything else unbounded. Medians are computed over the converted values that are not absent, with at least 5 values.
- [ ] **Step 4:** Run the test. Expected: PASS.
- [ ] **Step 5:** Commit `Dépôt : correspondance et conversion vers les unités de la base`.

### Task 4: Format Quantalys intégré et classement des catégories par règles

**Files:**
- Create: `docs/formats/quantalys-csv-complet.md`. Copy the column table from the reference dictionary `~/Desktop/Charlie-Saint-Loup.nosync/docs/contexte/04-dictionnaire-export-quantalys.md`, **with the "Exemple" column emptied** (no real data). Keep the "Format du fichier" paragraph.
- Create: `app/src/lib/depot/quantalys.ts`
- Create: `app/src/lib/depot/categories.ts`
- Create: `app/src/test/fixtures/exportQuantalys.ts` (generates a fictitious file in the exact format)
- Test: `app/src/test/depot/quantalys.test.ts`, `app/src/test/depot/categories.test.ts`

**Interfaces:**
- Consumes: `Tableau`, `lireFichier` (Task 2) ; `Correspondance`, `convertir` (Task 3).
- Produces:
  - `estQuantalys(entetes: string[]): boolean`. True if `Code ISIN`, `Nom du fonds` and `Catégorie Quantalys` are present.
  - `correspondanceQuantalys(entetes: string[]): Correspondance` (`origine: "quantalys"`). Mapping decisions:
    - `Perf cumulée glissante 1/3/5 ans` go to `performance_1y/3y/5y`, source fraction, `forme: "cumulee"` ;
    - `Risque 1 an fin de mois` and `Risque 3 ans fin de mois` go to `volatility_1y/3y`, fraction ;
    - `Sharpe 1 an/3 ans fin de mois` go to `sharpe_1y/3y`, entier/nombre without unit ;
    - `Perte max 1 an/3 ans fin de mois` go to `max_drawdown_1y/3y`, fraction ;
    - `Frais PRIIPS` goes to `ongoing_charges` **and** `ter`, fraction ;
    - `Frais souscription` goes to `entry_fee_max` and `Frais rachat` to `exit_fee_max`, fraction ;
    - `SRI` goes to `sri` and `srri` ; `PEA` to `pea_eligible` ; `PEA PME` to `pea_pme_eligible` ;
    - `Article SFDR` goes to `sfdr_article` ; `Noms des Labels` to `labels` ;
    - `Actif (€)` goes to `aum_eur` ; `Minimum d'investissement` to `min_subscription_eur` ;
    - `Indice de référence` goes to `benchmark_index` ; `Société de gestion` to `management_company` ; `Devise` to `currency` ;
    - `Catégorie Quantalys` goes to `category` ; `Type de produit` to `product_type` ;
    - `dateDonnees` comes from `Date de calcul fin de mois`.
    A column absent from `entetes` is simply left out.
  - `classerParRegles(categorie: string): { asset_class_broad?: string; region_normalized?: string; category_normalized?: string }`. Keyword rules over Quantalys categories, e.g. « Act. », « Oblig. », « Monétaire », « Diversifié », « Immobilier ». **The output vocabulary is the one the base already uses.** The implementer first lists the values `schema.sql` compares against (for example `asset_class_broad = 'diversifie'` and `'fonds_euros'`, the RPC filters on `p_region`), writes them as constants in `categories.ts`, and uses nothing else. The fixture `fakeFunds.ts` uses English values (`equity`) that the SQL does not use: follow the SQL. An unknown category gives `{}`.
  - `deriverChamps(fonds: FondsConverti[], classement: (cat: string) => ReturnType<typeof classerParRegles>): FondsConverti[]`. It fills the derived fields from `category` without overwriting a value already present in the fund.
  - `exportQuantalysFictif(n: number): Uint8Array`. UTF-16 LE without BOM, `;`, CRLF, decimal comma, `N/A`, trailing empty line, the 171 headers of the dictionary in order, funds from `fakeIsin`.

- [ ] **Step 1: Write the failing tests:**
  - **Review Focus 1.** `lireFichier(exportQuantalysFictif(5), "Export_Complet.csv")`, then `estQuantalys`, then `convertir` with `correspondanceQuantalys` give 5 funds. A fund whose `Perf cumulée glissante 1 an` is `0,1853` has `performance_1y === 18.53`. A fund with `Frais PRIIPS` `0,0216` has `ongoing_charges === 0.0216`. `Perte max 3 ans fin de mois` `0,2249` gives `max_drawdown_3y === -22.49`. `dateDonnees` is the one from the file.
  - `estQuantalys(["ISIN","Nom"]) === false`.
  - `classerParRegles("Act. Etats-Unis Ptes/Moy Cap")` gives an equity class and a United States region (in the base vocabulary). `classerParRegles("Monétaire Euro")` gives the money-market class. `classerParRegles("Inconnu xyz")` gives `{}`.
  - `deriverChamps` does not overwrite an `asset_class_broad` already provided.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement it.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `Dépôt : format Quantalys reconnu sans IA, classement des catégories`.

### Task 5: Correspondance et classement par l'IA

**Files:**
- Create: `app/src/lib/depot/ia.ts`
- Test: `app/src/test/depot/ia.test.ts`

**Interfaces:**
- Consumes: `CHAMPS_CIBLES`, `validerCorrespondance` (Task 3) ; `clientIa` (Task 1) ; `EXTRACTION_MODEL` (`@/lib/claude`).
- Produces:
  - `type ClientMessages = { messages: { create(p: unknown): Promise<{ content: Array<{ type: string; text?: string; input?: unknown }> }> } }`. This is the minimal interface the tests can simulate.
  - `proposerCorrespondance(t: Tableau, client: ClientMessages): Promise<Correspondance>`. It sends **the headers and the first 10 rows only**, plus the target fields (`champ`, `libelle`, type, expected unit) and the closed list of `source` values. It asks for a structured output through a forced tool (`tool_choice`), then passes it through `validerCorrespondance`. It uses `max_tokens` 4000 and a 60 s timeout through an `AbortSignal`. In the prompt, it states that performances and volatilities may be expressed as fractions or as percentages, and that the model must decide by looking at the sample values.
  - `classerCategories(categories: string[], client: ClientMessages): Promise<Record<string, { asset_class_broad?: string; region_normalized?: string; category_normalized?: string }>>`. One request over the distinct categories, with the output vocabulary of `categories.ts` (Task 4) given as an enum. Any value outside the enum is dropped.
  - `ErreurIa` (with `code: "sans_cle" | "delai" | "reponse_invalide" | "refus_api"`).

- [ ] **Step 1: Write the failing tests** with a simulated client that records the call:
  - On an invented format (`Code`, `Libellé`, `Perf 1Y %`, `Frais`), the simulated client returns a valid correspondence and the function returns it. The recorded call carries at most 11 rows (header plus 10) out of a 50-row table.
  - A response naming a column that does not exist gives `ErreurIa("reponse_invalide")`.
  - A client that never answers, under fake timers at 60 s, gives `ErreurIa("delai")`.
  - In `classerCategories`, an enum value is kept and a value outside the enum is dropped.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement it.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `Dépôt : correspondance des colonnes et classement des catégories par l'IA`.

### Task 6: Écriture en base, état et réinitialisation

**Files:**
- Create: `app/src/lib/depot/ecriture.ts`
- Test: `app/src/test/db/depotEcriture.test.ts`

**Interfaces:**
- Consumes: `FondsConverti` (Task 3) ; `lireParametre`/`ecrireParametre` (Task 1) ; `refreshDerived` (`@/lib/db/engine`).
- Produces:
  - `ecrireFonds(pg: PGlite, fonds: FondsConverti[], meta: { source: "quantalys" | "import"; nomFichier: string; dateDonnees: string | null }): Promise<{ ajoutes: number; misAJour: number }>`.
    - It runs in a single transaction. A fund that exists is updated **only on the keys present** in its object.
    - It sets `data_source = meta.source` and `updated_at = now()`.
    - For each field written, it merges `field_sources[champ] = { source, date }`.
    - `labels` is stored as jsonb.
    - It calls `refreshDerived` afterwards and records the parameter `dernier_depot = { nomFichier, le, dateDonnees, ajoutes, misAJour }`.
  - `etatBase(pg: PGlite): Promise<{ nbFonds: number; dernierDepot: { nomFichier: string; le: string; dateDonnees: string | null } | null; aRafraichir: boolean }>`. `aRafraichir` is true when `dateDonnees` (otherwise `le`) is more than 45 days old.
  - `reinitialiserFonds(pg: PGlite): Promise<number>`. It deletes all rows of `investissement_funds` and the tables that depend on them (the implementer lists them from the foreign keys in `schema.sql`), deletes `dernier_depot`, calls `refreshDerived`, and returns the number of funds deleted. Reference data and `cle_ia` are kept.

- [ ] **Step 1: Write the failing tests** (PGlite in memory, `applySchema(pg, { seed: false })`):
  - Writing 3 funds gives `{ ajoutes: 3, misAJour: 0 }`. `etatBase` gives `nbFonds === 3` and `dernierDepot.nomFichier` is correct.
  - **Review Focus 4.** A fund is written with `ongoing_charges: 0.015`, then written again with `{ isin, name, performance_1y: 5 }` and no `ongoing_charges`. `ongoing_charges` is still `0.015`, `performance_1y` is `5`, and the result is `misAJour === 1`.
  - Atomicity: a batch whose second fund violates a constraint (`ongoing_charges: 0.9`, forced past conversion) throws, and **no** fund from the batch is present.
  - `aRafraichir` is true when `dateDonnees` is 46 days before now, and false at 44 days (use `vi.setSystemTime`).
  - `reinitialiserFonds` returns 3 and leaves `nbFonds === 0`. `lireParametre("cle_ia")` is unchanged.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement it.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `Dépôt : écriture des fonds sans écraser l'existant, état et réinitialisation`.

### Task 7: Routes `/api/reglages`

**Files:**
- Create: `app/src/lib/depot/session.ts` (temporary in-memory storage between preview and validation)
- Create: `app/src/lib/origineLocale.ts`
- Create: `app/src/app/api/reglages/depot/route.ts`, `app/src/app/api/reglages/depot/valider/route.ts`, `app/src/app/api/reglages/cle-ia/route.ts`, `app/src/app/api/reglages/base/route.ts`
- Test: `app/src/test/reglagesRoutes.test.ts`

**Interfaces:**
- Consumes: Tasks 1 to 6.
- Produces (JSON, errors in the form `{ code, message }` with the French `message` shown as is):
  - `POST /api/reglages/depot` (multipart, field `fichier`).
    - Steps: `lireFichier`, then the correspondence (Quantalys, otherwise IA, otherwise a 422 `format_inconnu` reading « Ce format n'est pas reconnu. Ajoutez une clé IA plus bas pour qu'il soit lu automatiquement. »), then `convertir`.
    - Returns `200 { jeton, origine, correspondance, colonnesIgnorees: string[], exemples: FondsConverti[2], bilan: { lus, nouveaux, dejaEnBase, ecartes: Record<motif, number> }, alertes, entetes }`.
    - The table is kept in `session.ts` for 30 minutes under `jeton` (`crypto.randomUUID()`), at most 3 sessions (the oldest is dropped).
  - `POST /api/reglages/depot/valider` `{ jeton, correspondance }`.
    - It re-validates the possibly corrected correspondence, reconverts, and derives the fields: classification by IA if a key is present and the origin is IA, rules otherwise, and rules too if the IA fails.
    - Then `ecrireFonds`, and the session is consumed.
    - Returns `200 { ajoutes, misAJour, ecartes }`. **Review Focus 5:** an unknown or consumed `jeton` gives `410 { code: "depot_expire", message: "Ce dépôt a expiré. Déposez le fichier à nouveau." }`, with nothing written.
  - `GET /api/reglages/cle-ia` returns `{ presente: boolean, masquee: string | null, source: "reglages" | "environnement" | null }`.
    - `PUT { cle }` checks the key with a minimal call (`client.models.list()` or a 1-token message), then `ecrireParametre` and `invaliderClientIa`. A refused key gives `400 cle_refusee` with « Cette clé est refusée par Anthropic. Vérifiez-la et recommencez. » and nothing is saved.
    - `DELETE` removes the key.
  - `GET /api/reglages/base` returns `etatBase`. `DELETE` returns `{ supprimes }`.
  - `estOrigineLocale(req: Request): boolean`. Accepts host `127.0.0.1`, `localhost` or `[::1]`, and an `Origin` header that is absent or local. Every `PUT`, `POST` and `DELETE` route of `/api/reglages` answers 403 otherwise.
  - Every route declares `export const runtime = "nodejs"` and `dynamic = "force-dynamic"`.

- [ ] **Step 1: Write the failing tests.** Call the handlers directly with a `Request` and a PGlite database in memory, injected the way the existing route tests do (read `src/test/fundsRoute.test.ts`). IA and Anthropic are simulated.
  - A Quantalys file of 4 funds plus 1 row without an ISIN gives `bilan.lus === 4` and `ecartes.isin_absent === 1`. Validation then gives `ajoutes === 4`.
  - An unknown format with no key gives a 422 `format_inconnu`.
  - Validating the same `jeton` twice gives a 410 on the second call, and the base holds 4 funds.
  - A `PUT cle-ia` whose simulated check fails gives a 400, and `GET` still reports `presente: false`.
  - A `POST` with `Origin: https://exemple.com` gives a 403.
- [ ] **Step 2:** Run `npx vitest run src/test/reglagesRoutes.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement it.
- [ ] **Step 4:** Run the test. Expected: PASS.
- [ ] **Step 5:** Commit `Réglages : routes de dépôt, de clé IA et d'état de la base`.

### Task 8: Écran `/reglages`, rail et états vides

**Files:**
- Create: `app/src/app/(app)/reglages/page.tsx` and its components under `app/src/components/reglages/` (`DepotFonds.tsx`, `ApercuDepot.tsx`, `CleIa.tsx`, `EtatBase.tsx`)
- Modify: `app/src/components/chrome/Rail.tsx` (desktop and mobile entry), `app/src/lib/baseVide.ts` and the screens that display `BASE_VIDE_*` (search, portfolio) so they show a link to `/reglages`
- Modify: `app/src/lib/pageGuide.ts` / `pagesSeo.ts` if every page must be declared there (follow what the existing pages do)
- Test: `app/src/test/Reglages.component.test.tsx`

**Interfaces:**
- Consumes: the routes of Task 7.
- Exact copy (spec §5 to §7, design.md):
  - Sections: « Mes fonds », « Intelligence artificielle », « Ma base ».
  - Drop zone: button « Déposer un fichier », text « CSV ou Excel exporté de Quantalys ou d'un autre outil. »
  - Guide (an `Afficher / Masquer` disclosure, folded by default): title « Obtenir l'export dans Quantalys ». Steps: « Recherchez les fonds à reprendre (par exemple les supports d'un contrat). », « Sélectionnez-les tous. », « Exportez au format CSV Complet. »
  - Preview: one row per recognised field (label, source column, converted values for the two example funds through `@/lib/format`), a column dropdown and « Retirer ». An « Unité douteuse » badge appears when an alert is raised, with a button « Lire en fraction » or « Lire en pourcentage ». Then the summary: « N fonds lus, X nouveaux, Y déjà dans votre base. » plus the rejected rows by reason. Buttons « Valider » and « Annuler ».
  - Result: « X fonds ajoutés, Y mis à jour. »
  - State: « N fonds. Données du JJ/MM/AAAA. Dernier dépôt le JJ/MM/AAAA (nom du fichier). » When stale: « Données du JJ/MM/AAAA. Déposez un export récent. »
  - AI: a key field, button « Vérifier et enregistrer », then the display « Clé enregistrée ••••1234 » with « Supprimer ». Text: « Facultatif. Sans clé, tout fonctionne sauf la lecture automatique des fichiers dans un autre format que Quantalys, la lecture des DICI et des relevés, et la recherche en langage libre. » Align that list with what the code really does once Task 1 has located the uses.
  - Base: button « Réinitialiser », confirmation « Supprimer les N fonds ? Les données de référence et vos réglages sont conservés. »
  - Rail: entry « Réglages » at the **foot** of the rail (`Settings` icon from `lucide-react`), outside the guided tour, and in the mobile tab bar under the `short` rule of design.md.
  - Empty states: « Aucun fonds dans votre base. » followed by a link « Déposer vos fonds » to `/reglages`.

- [ ] **Step 1: Write the failing tests** (Testing Library, `fetch` simulated):
  - The page shows its three titles. The guide is folded.
  - Dropping a file shows the preview with the summary « 4 fonds lus ». « Valider » calls `/api/reglages/depot/valider` and shows « 4 fonds ajoutés, 0 mis à jour. »
  - An alert shows « Unité douteuse ».
  - The search empty state contains a link to `/reglages`.
  - The rail contains a link « Réglages » to `/reglages`.
- [ ] **Step 2:** Run the test. Expected: FAIL.
- [ ] **Step 3:** Implement it using the primitives listed in `design.md` §4. Read `node_modules/next/dist/docs/` for anything Next-specific.
- [ ] **Step 4:** Run `npx tsc --noEmit && npm test`. Expected: PASS, with `cadratinUi.test.ts` included.
- [ ] **Step 5:** Commit `Réglages : écran de dépôt des fonds, clé IA et état de la base`.

### Task 9: README and end-to-end check on the real exports

**Files:**
- Modify: `README.md` (sections « Installation » and « Données »: after `npm run dev`, open Réglages and drop the export; the AI key is entered in Réglages; `.env.local` is optional)

- [ ] **Step 1:** Update the README. No mention of real data, no cadratin.
- [ ] **Step 2:** Run `cd app && npx tsc --noEmit && npm test`. Expected: everything green.
- [ ] **Step 3: Manual check (local only, nothing committed).**
  - Start `npm run dev` with an empty `DATA_DIR` in the scratchpad.
  - Use the `/api/reglages` routes to drop the three files `~/Desktop/Charlie-Saint-Loup.nosync/data/private/Export_2026-10-19_Complet_*.csv` one after another, then validate.
  - Expected: no error, about 3,000 funds or more, and `etatBase` consistent.
  - Then check four things:
    - the search with fees under 1 % and SRI 4 returns funds whose values look plausible (fees between 0.1 and 1 %, volatility between 5 and 25 %) ;
    - one fund sheet opens ;
    - one portfolio can be built ;
    - the `/reglages` screen renders with no console error (headless Playwright, as the CRM checks did).
- [ ] **Step 4:** Commit `README : installation par l'onglet Réglages`.
