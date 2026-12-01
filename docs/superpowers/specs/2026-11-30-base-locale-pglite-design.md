# Base locale (PGlite) à la place de Supabase — design

Chantier 2 sur 5 de la transformation de Charlie Wealth en outil pour le Charlie Club.
Ordre convenu : (1) retrait du tunnel commercial, fait ; (2) base locale, ce document ;
(3) Paramètres + clé Mistral ; (4) import de données (Quantalys et autres) ;
(5) collecte de données sur le net, en attente (on vérifie si la chaîne existe ailleurs).

## Intention

Le repo devient un outil que chaque membre du Charlie Club (CGP en formation-accompagnement)
installe chez lui, utilise avec ses clients et modifie à sa guise. Il ne reste que deux
onglets : « Trouver le bon support » (`/recherche`) et « Trouver le bon portefeuille »
(`/portefeuille`), plus la fiche fonds (`/fonds/[isin]`).

Chaque CGP a SA base, remplie par SES données (import, puis collecte). Supabase disparaît :
pas de compte tiers, pas de base partagée avec Charlie.

## Objectifs

- Un CGP clone le repo, lance `npm install` puis `npm run dev`, et la base se crée seule au
  premier lancement. Aucun logiciel à installer à côté (pas de Docker, pas de Postgres).
- Les deux onglets et la fiche fonds marchent sur cette base : recherche multicritère et
  floue, fonds similaires, construction et analyse de portefeuille, corrélations, exposition,
  stress, référencement assureurs.
- Base vide = état normal au premier lancement. Chaque écran affiche un état vide propre,
  jamais une erreur 500 (aujourd'hui la fiche fonds plante sans base).
- La structure de la base vit dans le repo, versionnée, lisible par un membre qui veut la
  modifier.

## Non-objectifs

- Importer des données (chantier 4) ou les collecter (chantier 5). Ce chantier livre une base
  vide mais complète, et un point d'entrée pour écrire dedans (voir « Écriture »).
- Brancher Mistral (chantier 3).
- Le déploiement serverless (Vercel). PGlite écrit sur le disque local : l'outil tourne sur
  la machine du CGP ou sur un serveur avec disque persistant.
- Le multi-utilisateur. Une installation = un cabinet.

## Anti-objectifs

- Qu'un membre doive comprendre Postgres, Supabase ou SQL pour démarrer.
- Qu'une donnée de Charlie (fonds, leads, analytics) parte dans le repo partagé.
- Réécrire la logique métier des fonctions SQL existantes (recherche, similarité,
  corrélation) : on la porte telle quelle.

## Contraintes

- Next.js 16 (voir `app/AGENTS.md` : lire `node_modules/next/dist/docs/` avant d'écrire du
  code Next), Node 26, TypeScript strict, vitest.
- `CLAUDE.md` : ne jamais affaiblir `lib/simulateurs/horsCatalogue.ts` ni
  `test/simulateursHorsPerimetre.regression-1.test.ts` ; `design.md` fait autorité pour toute
  interface et tout texte visible (français, sobre, pas de tiret cadratin).
- Les tests ne touchent ni le réseau ni l'IA. Ils peuvent désormais toucher une base PGlite
  en mémoire (rapide, sans réseau).
- La base de Charlie utilise `pg_trgm` (recherche floue) ; PGlite le fournit en extension.

## Approches considérées

| | Pour | Contre |
|---|---|---|
| **A. PGlite** (Postgres en WebAssembly, embarqué dans l'app) — **choisie** | Zéro installation ; vrai Postgres, donc les fonctions SQL existantes et `pg_trgm` se réutilisent | Outil récent ; perfs à vérifier sur ~45 000 fonds ; un seul processus à la fois sur le dossier de données |
| B. Postgres classique (Docker / Postgres.app) | Le plus robuste et standard ; même SQL | Chaque CGP installe et fait tourner Postgres : vraie marche pour un non-développeur |
| C. SQLite | Un fichier, zéro installation | Réécrire toutes les fonctions SQL en TypeScript : long, risqué |

Thomas a choisi A. Le SQL étant du Postgres standard, passer à B plus tard reste possible
sans réécriture (seul le pilote change).

## Décisions

### 1. Moteur et emplacement des données

- `@electric-sql/pglite` + son extension `pg_trgm`.
- Dossier de données : `app/data/pgdata/` par défaut, surchargeable par `DATA_DIR`. Ignoré par
  git.
- Une seule instance par processus Node (singleton paresseux, comme `getClient()` dans
  `lib/claude.ts`), ouverte au premier appel.
- Mode mémoire (`new PGlite()` sans dossier) pour les tests.

### 2. Structure de la base (schéma)

- Source : export « structure seulement » (`pg_dump --schema-only`) de la base Supabase de
  production `charlie-investissement`, restreint aux objets `investissement_*`, `inv_*`,
  `get_*` réellement utilisés par le code conservé. Aucune donnée exportée.
- Nettoyage de l'export : retirer RLS, rôles, `GRANT`, schémas `auth`/`storage`, triggers
  Supabase, tables `*_backup_*`, tables du tunnel supprimé (leads, messages, invitations,
  résultats, events, feedback, admin_auth, ai_usage, ip_allowlist).
- Résultat : `app/db/schema.sql`, un fichier lisible, appliqué à la création de la base.
- Évolutions ultérieures : `app/db/migrations/NNNN_nom.sql`, appliquées dans l'ordre au
  démarrage, suivies dans une table `schema_version`. Chantiers 3 à 5 ajoutent les leurs.
- Le dossier `supabase/` est supprimé une fois le schéma extrait.

L'export a été obtenu le 30/11/2026 (`supabase db dump --linked --schema public`, projet
« Charlie Investissement App ») : 62 tables, 55 fonctions, 15 vues matérialisées, aucune
ligne de données.

### 2 bis. Données de référence embarquées (décision de Thomas)

Les données de référence compilées par Charlie partent dans le repo, pour que les fonctions
qui en dépendent marchent dès le premier lancement : conditions des contrats
(`investissement_av_contract_terms`, `_av_fund_envelope_terms`), historique des taux des
fonds euros (`_av_fonds_euros_history`, `_fonds_euros_rates`), indices de référence
(`_index_catalog`, `_index_composites`, `_index_prices`, `_benchmark_rules`), minimums par
enveloppe, profils et solidité des assureurs (`_av_insurer_profiles`, `_av_lux_*`), sociétés
de gestion (sans `_management_company_contacts`, qui contient des personnes). Liste exacte
arrêtée par le builder en lisant ce que le code conservé lit, et revue avec Thomas avant
d'être versée.

- Fichier : `app/db/seed/reference.sql` (ou un fichier par table si c'est plus lisible),
  appliqué à la création de la base, après `schema.sql`.
- Jamais de fonds, de prix de fonds, de compositions, de leads, d'événements ni de contacts
  nominatifs dans le seed : ce sont les données du CGP (chantiers 4 et 5) ou de Charlie.

### 3. Couche d'accès (remplace le client Supabase)

- `lib/db.ts` expose un objet `db` au même contrat que le sous-ensemble du client
  `supabase-js` réellement utilisé : `from(table)` avec `select`, `eq`, `neq`, `in`, `not`,
  `or` (grammaire PostgREST, sous-ensemble utilisé), `gt/gte/lt/lte`, `ilike`, `contains`,
  `overlaps`, `order`, `range`, `limit`, `single`, `maybeSingle`, `insert`, `upsert`,
  `update`, `delete`, `match` ; et `rpc(nom, args)`. Retour `{ data, error, count }` comme
  aujourd'hui.
- Chaque appel compile en SQL paramétré (jamais de concaténation de valeur). Les noms de
  table et de colonne sont validés contre le schéma.
- Les 46 sites d'appel changent leur import (`@/lib/supabase` → `@/lib/db`) et rien d'autre,
  sauf là où un appel ne rentre pas dans le sous-ensemble : il passe alors en SQL direct via
  `db.sql\`...\``.
- `lib/supabase.ts` et la dépendance `@supabase/supabase-js` sont supprimés.

### 4. Ce qui disparaît avec Supabase

L'outil tourne en local pour un seul cabinet : les protections d'un site public n'ont plus
d'objet.

- Le bouclier anti-scraping et les limites de débit (`lib/rateLimit.ts`, `lib/agentDetect.ts`,
  `lib/botFilter`, `inv_data_rate_limit`, `inv_ai_rate_limit`, `SHIELD_*`, `BOT_*`, `DATA_*`
  et `AI_*_LIMIT` dans `.env.example`) et leurs appels dans les ~22 routes API.
- L'analytics serveur (`lib/analytics.ts`, `logEvent`, `trackVercel`, `@vercel/analytics`).
- La protection admin du `proxy.ts` (plus d'admin).
- Le cache NLP en base (`inv_nlp_cache_*`) est conservé s'il est dans le schéma : il évite de
  repayer l'IA pour une même phrase.

### 5. Données dérivées

Les vues matérialisées (`*_mv` : assureurs, contrats, fonds par assureur) se rafraîchissent
via une fonction `refreshDerived()` exposée par `lib/db.ts`, appelée après chaque écriture en
masse (le chantier 4 l'appellera après un import).

### 6. Écriture

`lib/db.ts` expose aussi l'écriture (`insert`, `upsert`) et `db.transaction(fn)`. C'est le
point d'entrée que les chantiers 4 et 5 utiliseront. Aucun écran d'écriture dans ce chantier.

### 7. Base vide

- Recherche : « Aucun fonds dans votre base » + pointeur vers l'import (lien inerte tant que
  le chantier 4 n'est pas livré, ou texte seul).
- Fiche fonds d'un ISIN absent : 404 propre (la page `not-found` existante).
- Portefeuille : la construction explique qu'il faut des fonds en base.
- Textes conformes à `design.md`.

### 8. Configuration

`.env.example` ne garde que ce qui sert encore : `NEXT_PUBLIC_SITE_URL` (avec la valeur
locale par défaut), `DATA_DIR`, et les variables IA (traitées au chantier 3). Le démarrage
marche avec un `.env.local` vide.

## Vérification attendue

- `npx tsc --noEmit && npm test` vert.
- Tests d'intégration : une base PGlite en mémoire avec `schema.sql`, quelques fonds de
  fixture (fictifs, dans `src/test/fixtures/`), et un test par RPC utilisée qui vérifie
  qu'elle s'exécute et rend la forme attendue.
- Tests unitaires du compilateur de requêtes : chaque méthode, `or()` compris, et le refus
  d'un nom de colonne inconnu.
- Manuel : base neuve → les cinq écrans s'affichent sans erreur, vides. Avec les fixtures
  chargées → une recherche, une fiche fonds, un portefeuille construit.
- Perf : charger ~45 000 lignes fictives dans `investissement_funds` et mesurer une recherche
  type (cible : sous la seconde).

### 9. Ordre de travail et vitesse (décision de Claude)

Le test de vitesse se fait en premier, avant de migrer les sites d'appel : une base PGlite
avec le schéma, ~45 000 fonds fictifs, une recherche type et une recherche floue
(`unaccent` + `pg_trgm`). Cible : sous la seconde. En cas d'échec : d'abord régler les index ;
si ça ne suffit pas, on revient vers Thomas avec l'option B (Postgres classique) avant de
continuer.

### 10. Build et SEO (décision de Claude)

`npm run build` puis `npm start` doivent marcher, pas seulement `npm run dev`. Aucune page ne
lit la base au moment du build : les pages qui la lisent sont dynamiques. `sitemap.ts` et
`robots.ts` sont supprimés (outil local, rien à référencer), et les métadonnées SEO
publiques (Open Graph, JSON-LD) avec.

## Laissé au builder

- Découpage des fichiers à l'intérieur de `lib/db/`.
- Le détail du parseur `or()` (couvrir ce que le code utilise, pas toute la grammaire
  PostgREST).
- Le nombre et le contenu des fonds de fixture.
- La forme exacte des états vides, dans le respect de `design.md`.
