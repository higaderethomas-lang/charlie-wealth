# Gamme produit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** L'onglet « Contrats » devient « Gamme produit » : le CGP compose sa gamme (assureurs, contrats), dépose la liste d'UC de l'assureur qui remplace celle du catalogue public, et la Recherche filtre sur sa gamme.

**Architecture:** Deux tables (`gamme_contrats`, `gamme_supports`) et une vue `investissement_eligibilite_effective` (liste déposée si elle existe, sinon catalogue). Tout ce qui lisait `investissement_av_lux_eligibility` lit cette vue ; le catalogue n'est jamais modifié. Un référentiel de 1 197 contrats (`gamme_referentiel_contrats`) alimente le choix « Ajouter un contrat ».

**Tech Stack:** Next 16 App Router, TypeScript, PGlite, vitest, testing-library, `xlsx`.

**Spec:** `docs/superpowers/specs/2026-12-20-gamme-produit-design.md` (lire en entier avant toute tâche).

## Global Constraints

- Lire `app/AGENTS.md` avant d'écrire du code Next (Next 16 diffère de ce que vous connaissez).
- Toutes les commandes se lancent dans `app/`, préfixées `env -u NODE_OPTIONS` (un NODE_OPTIONS hérité casse node sur ce poste).
- Textes visibles en français, sans tiret cadratin (—), sans point d'exclamation.
- Routes qui écrivent : `estOrigineLocale(req)` sinon `403` avec `REPONSE_ORIGINE_REFUSEE` (`@/lib/origineLocale`), comme `app/src/app/api/reglages/depot/route.ts`.
- Clé de contrat : `"Assureur::Contrat"`, la même que partout (`contracts[]`, `cheminContrat`).
- Après toute écriture dans la gamme : `refreshDerived(pg)` (`@/lib/db/engine`).
- Le catalogue `investissement_av_lux_eligibility` n'est jamais écrit ni effacé par ce code.
- Aucune donnée de fonds réelle dans le dépôt ni dans les tests (fixtures `fakeIsin`, `insertFunds` de `src/test/fixtures/fakeFunds.ts`).
- Commits : message en français, terminé par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Fin de chaque tâche : `env -u NODE_OPTIONS npx tsc --noEmit` propre et les tests touchés verts.

## Review Focus

1. Liste d'assureur aux ISIN « sales » (minuscules, espaces, doublons, lignes vides, cellule « FR0010135103 EUR ») : on normalise (trim, majuscules, premier ISIN valide de la cellule) et on dédoublonne ; le compte « lus » est celui des ISIN uniques valides. Test en tâche 3.
2. La gamme survit à « Réinitialiser les fonds » (`reinitialiserFonds`) et à un réimport ; un ISIN « non trouvé » devient trouvé après import du fonds, sans rien redéposer. Test en tâche 1.
3. Nom de contrat avec apostrophe, `/`, `%` ou accents : la clé fait l'aller-retour URL (`cheminContrat` / `decodeURIComponent`) et la fiche s'ouvre. Test en tâche 6.
4. Gamme vide : la Recherche, la liste des contrats et le relevé se comportent exactement comme avant (pas de raccourci « Ma gamme », vue « Catalogue » par défaut). Tests en tâches 5 et 7.
5. Fichier sans colonne ISIN reconnaissable et sans clé IA : message clair (« Aucune colonne d'ISIN trouvée dans ce fichier. »), rien n'est écrit. Test en tâche 4.

---

### Task 1: Migrations 005 et 006, éligibilité effective

**Files:**
- Create: `app/db/migrations/005_gamme_produit.sql`
- Create: `app/db/migrations/006_gamme_referentiel_contrats.tsv.gz` (généré)
- Create: `app/scripts/convertirReferentielContrats.mjs`
- Modify: `app/src/app/api/releve/route.ts:324-327`
- Test: `app/src/test/db/gamme.test.ts`

**Interfaces:**
- Produces (SQL) : tables `gamme_contrats (cle PK, assureur, contrat, origine CHECK IN ('catalogue','referentiel','manuel'), liste_fichier, liste_le, ajoute_le)`, `gamme_supports (cle FK ON DELETE CASCADE, isin, PK(cle,isin))`, `gamme_referentiel_contrats (contrat, assureur, confiance, source, note)` ; vue `investissement_eligibilite_effective (isin, company_name, contract_name)`. Schéma exact : section « Modèle de données » du spec.

- [ ] **Step 1: Tests qui échouent** dans `gamme.test.ts` (modèle : `src/test/db/contrats.test.ts`, `applySchema(pg, { seed: false })`, deux fonds `fakeIsin`, catalogue « Assureur Test::Contrat Vie » = {F1, F2}) :
  - `la liste déposée remplace le catalogue` : insérer `gamme_contrats` (cle « Assureur Test::Contrat Vie », origine 'catalogue', liste_fichier 'liste.xlsx') + `gamme_supports` {F2, ISIN inconnu}, `refreshDerived` ; `contracts` de F1 dans `investissement_funds_cgp_ref` ne contient plus la clé, celui de F2 la contient.
  - `sans liste déposée, le catalogue fait foi` : même contrat avec `liste_fichier` NULL et sans supports → F1 et F2 portent la clé.
  - `retirer la liste fait revenir le catalogue` : DELETE de `gamme_contrats` puis refresh → F1 porte de nouveau la clé.
  - `le catalogue n'est jamais touché` : `count(*)` du catalogue identique avant/après.
  - `la gamme survit à reinitialiserFonds` et `un ISIN non trouvé est rapproché après import` : après `reinitialiserFonds` les lignes `gamme_*` restent ; après `insertFunds` de l'ISIN inconnu puis refresh, il porte la clé.
  - `investissement_fund_freshness.reference_chez_un_assureur` et `inv_refresh_per_refute()` lisent la vue effective (un ISIN présent seulement dans une liste déposée est « référencé »).
  - `le référentiel est chargé` (avec `applySchema(pg)` complet, ou en appliquant seulement les migrations) : 1 197 lignes, 284 « sûr », 397 « probable ».
- [ ] **Step 2:** `env -u NODE_OPTIONS npx vitest run src/test/db/gamme.test.ts` → FAIL (tables absentes).
- [ ] **Step 3: Écrire `005_gamme_produit.sql`.** Tables et vue d'après le spec. `investissement_eligibilite_effective` = lignes du catalogue dont `company_name||'::'||contract_name` n'est pas une `cle` de `gamme_contrats` avec `liste_fichier IS NOT NULL`, UNION ALL `gamme_supports` joint à `gamme_contrats` (`liste_fichier IS NOT NULL`). Recréer en lisant la vue : `investissement_fund_insurers_mv` et toutes les vues qui en dépendent, `investissement_fund_freshness`, `inv_refresh_per_refute()`. Méthode imposée pour ne pas recopier à la main des définitions qui ont pu bouger (migration 002) : dans un bloc `DO`, lire via `pg_depend`/`pg_rewrite` les vues et vues matérialisées dépendantes (ordre par oid), mémoriser `pg_get_viewdef`, leurs index (`pg_indexes.indexdef`) et commentaires, `DROP ... CASCADE`, recréer `investissement_fund_insurers_mv` (définition de `db/schema.sql:2592` avec `investissement_eligibilite_effective` à la place du catalogue), puis les dépendants (`WITH NO DATA` pour les vues matérialisées) et leurs index. `applySchema` termine par `refreshDerived(pg, { onlyUnpopulated: true })`, qui les remplit.
- [ ] **Step 4: Générer `006_...tsv.gz`** avec `scripts/convertirReferentielContrats.mjs <chemin.xlsx>` : lit la feuille unique avec `xlsx`, écrit `contrat\tassureur\tconfiance\tsource\tnote` puis une ligne par contrat (1 197), cellules vides → `\N`, échappe `\\`, `\t`, `\n`, `\r` (format texte COPY), gzip. Source : `~/Desktop/contrats-_2026-12-20.xlsx` (accord de publication donné par l'utilisateur).
- [ ] **Step 5:** `api/releve/route.ts` : `.from("investissement_eligibilite_effective")` au lieu du catalogue.
- [ ] **Step 6:** Lancer `gamme.test.ts`, `src/test/db/` et `src/test/db/migrationsAChaud.test.ts` → PASS.
- [ ] **Step 7: Commit** `feat(gamme): tables de la gamme, éligibilité effective et référentiel de contrats`.

### Task 2: Bibliothèque de la gamme

**Files:**
- Create: `app/src/lib/gamme/donnees.ts`, `app/src/lib/gamme/noms.ts`
- Test: `app/src/test/gamme/donnees.test.ts`, `app/src/test/gamme/noms.test.ts`

**Interfaces:**
- Consumes: tables de la tâche 1.
- Produces:
  - `normaliserNom(s: string): string` : sans accents, minuscules, sans espaces ni ponctuation.
  - `type OrigineGamme = "catalogue" | "referentiel" | "manuel"`
  - `type ContratGamme = { cle: string; assureur: string; contrat: string; origine: OrigineGamme; listeFichier: string | null; listeLe: string | null; ucListe: number; ucTrouvees: number; nonTrouvees: string[] }` (`ucListe`/`ucTrouvees`/`nonTrouvees` ne concernent que les listes déposées ; 0/0/[] sinon. « Trouvée » = ISIN présent dans `investissement_funds`.)
  - `listerGamme(pg): Promise<ContratGamme[]>` (tri assureur puis contrat)
  - `lireContratGamme(pg, cle): Promise<ContratGamme | null>`
  - `type Proposition = { assureur: string; contrat: string; cle: string; source: "catalogue" | "referentiel"; aConfirmer: boolean }`
  - `listerPropositions(pg): Promise<Proposition[]>` : catalogue (clés distinctes) ∪ référentiel (`confiance IN ('sûr','probable')`, assureur non vide), dédoublonné par `normaliserNom(assureur)+normaliserNom(contrat)` (le catalogue l'emporte) ; un assureur du référentiel qui correspond à un assureur du catalogue par `normaliserNom` reprend le nom du catalogue ; `aConfirmer` = confiance « probable ».
  - `ajouterContrat(pg, { assureur, contrat, origine }): Promise<{ cle: string } | { existe: Proposition }>` : origine `manuel` dont la clé normalisée correspond à une proposition → `{ existe }` sans écrire ; sinon insère (assureur rapproché des noms connus), `refreshDerived`.
  - `retirerContrat(pg, cle): Promise<void>`, `revenirAuCatalogue(pg, cle): Promise<void>` (supprime les supports, `liste_fichier`/`liste_le` à NULL), `enregistrerListe(pg, cle, isins: string[], nomFichier: string): Promise<void>` (remplace les supports en une transaction, date = now) ; chacune finit par `refreshDerived`.
- [ ] **Step 1: Tests** : `normaliserNom("Swiss Life ")===normaliserNom("swisslife")` ; `normaliserNom("Générali")===normaliserNom("GENERALI")` ; propositions sans doublon quand catalogue et référentiel ont le même contrat à la casse près ; contrat « probable » → `aConfirmer: true` ; confiance « inconnu » absente ; `ajouterContrat` manuel d'un contrat du catalogue → `{ existe }` et rien d'écrit ; `enregistrerListe` puis `lireContratGamme` → `ucListe`, `ucTrouvees`, `nonTrouvees` exacts ; `revenirAuCatalogue` remet 0/0/[] et `listeFichier` null ; `retirerContrat` supprime aussi les supports.
- [ ] **Step 2:** lancer → FAIL. **Step 3:** implémenter. **Step 4:** lancer → PASS.
- [ ] **Step 5: Commit** `feat(gamme): lecture et écriture de la gamme`.

### Task 3: Lecture d'une liste d'UC

**Files:**
- Create: `app/src/lib/gamme/listeIsin.ts`
- Modify: `app/src/lib/depot/ia.ts` (ajout d'une fonction)
- Test: `app/src/test/gamme/listeIsin.test.ts`

**Interfaces:**
- Consumes: `Tableau` et `lireFichier` (`@/lib/depot/lecture`), `isValidIsin` (`@/lib/releve`), `ClientMessages` (`@/lib/depot/ia`).
- Produces:
  - `isinDeCellule(v: string): string | null` : premier ISIN valide trouvé dans la cellule après trim et passage en majuscules.
  - `detecterColonneIsin(t: Tableau): number | null` : la colonne dont au moins 60 % des cellules non vides donnent un ISIN valide (la plus haute si plusieurs) ; null sinon.
  - `extraireIsins(t: Tableau, colonne: number): { isins: string[]; ignorees: number }` (uniques, ordre de première apparition ; `ignorees` = cellules non vides sans ISIN valide).
  - dans `ia.ts` : `designerColonneIsin(t: Tableau, client: ClientMessages): Promise<number | null>` : n'envoie que les en-têtes et les 5 premières lignes ; réponse JSON `{ "colonne": <index> | null }` ; réponse invalide → `ErreurIa("reponse_invalide")`.
- [ ] **Step 1: Tests** : cellule `" fr0010135103 "` → l'ISIN en majuscules ; `"FR0010135103 EUR"` → l'ISIN ; clé de contrôle fausse → null ; colonne détectée avec en-tête quelconque (« Code ») ; 50 % d'ISIN → null ; doublons et lignes vides → dédoublonné, `ignorees` exact ; `designerColonneIsin` avec un client factice (modèle : `src/test/depot/ia.test.ts`) qui vérifie qu'au plus 5 lignes sont envoyées.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(gamme): lecture de la colonne ISIN d'une liste d'assureur`.

### Task 4: Routes API de la gamme

**Files:**
- Create: `app/src/app/api/gamme/route.ts` (GET liste, POST ajout, DELETE retrait `?cle=`)
- Create: `app/src/app/api/gamme/propositions/route.ts` (GET)
- Create: `app/src/app/api/gamme/liste/route.ts` (POST dépôt → aperçu, DELETE `?cle=` revenir au catalogue)
- Create: `app/src/app/api/gamme/liste/valider/route.ts` (POST `{ jeton }`)
- Modify: `app/src/lib/depot/session.ts` (session générique)
- Test: `app/src/test/gammeRoutes.test.ts`

**Interfaces:**
- Consumes: tâches 2 et 3 ; `creerSession`/`lireSession`/`consommerSession`.
- Produces (JSON) :
  - `GET /api/gamme` → `{ data: ContratGamme[] }` ; `GET /api/gamme/propositions` → `{ data: Proposition[] }`.
  - `POST /api/gamme` body `{ assureur, contrat, origine }` → `200 { cle }` | `409 { code: "existe", proposition }` | `400` si nom vide.
  - `POST /api/gamme/liste` form-data `fichier`, `cle` → `200 { jeton, lus, trouves, nonTrouves: string[], ignorees, nomFichier }` | `404` contrat absent de la gamme | `422 { code: "sans_isin", message: "Aucune colonne d'ISIN trouvée dans ce fichier." }` | erreurs `ErreurDepot` comme Réglages (`413` trop volumineux).
  - Colonne : `detecterColonneIsin`, sinon `designerColonneIsin` si une clé IA existe, sinon `422 sans_isin`.
  - `POST /api/gamme/liste/valider` `{ jeton }` → `200 { cle }` (appelle `enregistrerListe`) | `410` jeton expiré.
  - Toutes les routes qui écrivent : contrôle d'origine locale.
  - `SessionDepot` devient générique : `creerSession<T>(s: T)`, `lireSession<T>(jeton)`. Réglages et gamme partagent le stockage et la limite `SESSIONS_MAX` ; les appels de Réglages ne changent pas de comportement.
- [ ] **Step 1: Tests** (modèle : `src/test/reglagesRoutes.test.ts`, mock de `getPg`) : origine non locale → 403 sur POST/DELETE ; POST contrat manuel déjà au catalogue → 409 ; dépôt xlsx construit en mémoire avec `xlsx` (colonne « Code » de `fakeIsin`) → aperçu exact ; validation → `GET /api/gamme` montre `listeFichier` ; fichier sans ISIN et sans clé → 422 avec le message exact, rien d'écrit ; jeton inconnu → 410 ; DELETE liste → retour au catalogue.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** PASS, plus `src/test/reglagesRoutes.test.ts` toujours vert.
- [ ] **Step 5: Commit** `feat(gamme): routes de la gamme et dépôt de liste`.

### Task 5: Écran « Gamme produit » (liste)

**Files:**
- Modify: `app/src/components/chrome/Rail.tsx:16`, `app/src/components/chrome/Topbar.tsx:24`, `app/src/lib/tour.ts:26`, `app/src/lib/pagesSeo.ts` (titre), guide de page (`guideForPath`)
- Modify: `app/src/app/(app)/contrats/page.tsx`, `app/src/components/contrats/ContratsAtelier.tsx`
- Create: `app/src/components/gamme/PastillesAssureurs.tsx`, `app/src/components/gamme/AjouterContrat.tsx`, `app/src/components/gamme/MaGamme.tsx`
- Test: `app/src/test/gamme.component.test.tsx` ; mettre à jour `src/test/contrats.component.test.tsx` et `src/test/pageGuide.test.ts` (titre « Gamme produit »)

**Interfaces:**
- Consumes: `listerGamme`, `listerPropositions` (lus côté serveur dans `page.tsx`, passés en props), `POST/DELETE /api/gamme`.
- Produces:
  - `ContratsAtelier({ lignes, gamme, propositions }: { lignes: ContratLigne[]; gamme: ContratGamme[]; propositions: Proposition[] })`.
  - Adresse : `vue=gamme|catalogue` (défaut : `gamme` si `gamme.length > 0`, sinon `catalogue`), `assureurs=` (liste séparée par `,`).
  - `PastillesAssureurs({ assureurs: string[]; choisis: string[]; onChange(next: string[]): void })` : une pastille par assureur de la vue courante, multi-sélection, lien « Tout effacer » quand au moins une est choisie.
  - `MaGamme({ gamme, lignes })` : groupé par assureur ; par contrat, « N UC · liste assureur du JJ/MM/AAAA » ou « N UC · catalogue public » (N = `supports` de la `ContratLigne` de même clé) ou « En attente de la liste de l'assureur » si ni liste ni ligne ; lien vers `cheminContrat(cle)`.
  - `AjouterContrat({ propositions, gamme, onAjoute(cle: string): void })` : liste des assureurs (recherche dans la liste), puis ses contrats non déjà dans la gamme, mention « assureur à confirmer » si `aConfirmer` ; « Créer à la main » (assureur + nom) ; sur 409, propose « Ce contrat existe dans le catalogue : l'ajouter ».
  - En vue Catalogue, chaque ligne a « Ajouter à ma gamme » (origine `catalogue`), ou « Dans ma gamme » si déjà présente.
- [ ] **Step 1: Tests** : titre « Gamme produit » ; gamme vide → vue Catalogue et aucun onglet actif « Ma gamme » vide ; gamme non vide → Ma gamme par défaut, groupée par assureur ; clic sur une pastille filtre la liste (Ma gamme et Catalogue) et met `assureurs=` dans l'adresse ; « Tout effacer » vide le filtre ; ajout depuis le catalogue appelle `POST /api/gamme` avec `origine: "catalogue"` ; proposition « probable » affiche « assureur à confirmer » ; contrat sans liste ni support → « En attente de la liste de l'assureur ».
- [ ] **Step 2:** FAIL. **Step 3:** implémenter (après ajout ou retrait : `router.refresh()`). **Step 4:** PASS (tous les tests de composants contrats).
- [ ] **Step 5: Commit** `feat(gamme): onglet Gamme produit, pastilles d'assureurs et ajout de contrats`.

### Task 6: Fiche contrat : liste des UC

**Files:**
- Modify: `app/src/app/(app)/contrats/[key]/page.tsx`, `app/src/components/contrats/FicheContratVue.tsx`
- Create: `app/src/components/gamme/BlocListeUc.tsx`, `app/src/components/gamme/FicheEnAttente.tsx`
- Test: `app/src/test/gammeFiche.component.test.tsx`

**Interfaces:**
- Consumes: `lireContrat`, `lireContratGamme`, routes de la tâche 4.
- Produces:
  - `page.tsx` : `lireContrat` null et `lireContratGamme` non null → `<FicheEnAttente g={...} />` (titre, assureur, « En attente de la liste de l'assureur », `BlocListeUc`) ; les deux null → `notFound()`.
  - `FicheContratVue({ c, gamme }: { c: FicheContrat; gamme: ContratGamme | null })` : `BlocListeUc` en tête quand `gamme` non null ; sinon bouton « Ajouter à ma gamme ».
  - `BlocListeUc({ g }: { g: ContratGamme })` : source (« Liste assureur du JJ/MM/AAAA, nomFichier » ou « Catalogue public »), « N UC, dont M trouvées dans vos données » et, si `nonTrouvees.length`, « K UC non trouvées dans vos données » dépliable ; actions « Déposer la liste de l'assureur » (aperçu lus/trouvés/non trouvés, Valider / Annuler), « Revenir au catalogue » (si liste déposée), « Retirer de ma gamme ».
- [ ] **Step 1: Tests** : aperçu affiche les trois nombres puis Valider appelle `/api/gamme/liste/valider` ; « Revenir au catalogue » absent sans liste déposée ; non trouvées repliées puis dépliées ; clé « Assureur::Contrat l'Épargne / 2 % » : `cheminContrat` puis décodage de `page.tsx` retrouvent la clé (Review Focus 3) ; contrat de gamme sans support → `FicheEnAttente`, pas de 404.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(gamme): dépôt de la liste d'UC sur la fiche contrat`.

### Task 7: Recherche : ma gamme d'abord

**Files:**
- Modify: `app/src/components/screener/FilterFamilies.tsx:280-330`
- Test: `app/src/test/gammeRecherche.component.test.tsx`

**Interfaces:**
- Consumes: `GET /api/gamme` (chargé comme `/api/screener/contracts`).
- Produces: sous chaque assureur, les contrats de la gamme en tête (pastille « Ma gamme » sur chacun) ; au-dessus des assureurs, un raccourci « Ma gamme » qui remplace `contracts` par toutes les clés de la gamme qui ont au moins un fonds (re-clic : retire ces clés). Raccourci absent si la gamme est vide.
- [ ] **Step 1: Tests** : gamme vide → aucun raccourci ; gamme de 2 contrats → clic met exactement ces 2 clés dans `contracts` ; contrats de la gamme listés avant les autres de leur assureur.
- [ ] **Step 2:** FAIL. **Step 3:** implémenter. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(gamme): la recherche propose la gamme du cabinet`.

### Task 8: Vérification d'ensemble et documentation

**Files:**
- Modify: `README.md` (paragraphe « Gamme produit » : composer sa gamme, déposer les listes, la gamme reste sur le poste), `INSTALLATION.md` si l'écran y est cité sous le nom « Contrats »

- [ ] **Step 1:** `env -u NODE_OPTIONS npx tsc --noEmit` → aucune erreur.
- [ ] **Step 2:** `env -u NODE_OPTIONS npm test` → tout vert (les dépassements de délai connus des tests `db/*` et PortfolioStudio sous charge se relancent seuls avant d'être jugés).
- [ ] **Step 3:** Base réelle : démarrer `npm run dev -- -p 3001` sur une base existante, vérifier que la migration s'applique au démarrage, que « Gamme produit » s'ouvre, qu'un ajout + dépôt d'une liste xlsx de test fonctionne et que la Recherche filtre dessus.
- [ ] **Step 4:** Mettre à jour la documentation, commit `docs(gamme): gamme produit dans le README`.

### Task 9: Retirer toute référence à CHARLIE (demande de l'utilisateur, 2026-12-20)

**Files:** tous les fichiers suivis où `git grep -i charlie` répond, les seeds compressés, la migration 006.

- [ ] **Step 1:** Renommer : `lib/depot/formatCharlie.ts` → `lib/depot/formatCharlie.ts` (`estFormatCharlie`, `correspondanceCharlie`), `test/depot/formatCharlie.test.ts` → `formatCharlie.test.ts`, `test/fixtures/exportCharlie.ts` → `exportCharlie.ts` (`exportCharlieFictif`, `ENTETES_CHARLIE`), `docs/formats/charlie-csv-complet.md` → `docs/formats/charlie-csv-complet.md`. Valeur stockée `"charlie"` → `"charlie"` (origine de correspondance, `data_source`, `field_sources`), libellé « CHARLIE, données au JJ/MM/AAAA ». Textes, commentaires et docs : « CHARLIE » → « CHARLIE ».
- [ ] **Step 2:** Le vrai fichier d'export garde sa colonne de catégorie au nom du fournisseur : la colonne de catégorie est reconnue par motif (en-tête qui commence par « Catégorie » suivi d'un seul mot), pas par son nom exact. Test : l'export fictif (en-tête « Catégorie CHARLIE ») et un en-tête « Catégorie Xyz » sont tous deux reconnus.
- [ ] **Step 3:** Migration `007_source_charlie.sql` : `data_source` et `field_sources` des bases déjà installées passent de l'ancienne valeur à `charlie` (motif `quant%`, sans écrire le nom).
- [ ] **Step 4:** Seeds : dans `002_investissement_av_lux_eligibility.tsv.gz`, `source_url` contenant le nom → `CHARLIE` ; dans `001_reference.sql.gz`, le nom dans les textes → `CHARLIE`. Le référentiel 006 suit la même règle (feuille, Source, Note).
- [ ] **Step 5:** `git grep -i charlie` ne répond plus rien, et aucun `.gz` suivi ne contient le mot (`zgrep -ic`). Suite complète verte. Commit `chore: remplacer les références à CHARLIE par CHARLIE`.
