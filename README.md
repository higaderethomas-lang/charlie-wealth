# Charlie Wealth

Outil de recherche de fonds et de construction de portefeuille pour les conseillers
en gestion de patrimoine (CGP). Chaque cabinet l'installe sur sa machine, avec sa
propre base : aucun compte, aucun serveur partagé.

## Structure

```
app/          Application Next.js (pages, routes d'API, base locale)
app/db/       Schéma de la base, données de référence, migrations
.github/      Workflow de tests
docs/         Spécifications et conventions de données
design.md     Charte de design (fait autorité pour toute interface)
```

## Application (`app/`)

Fonctionnalités :

- **Trouver le bon support** : filtres multicritères, tri, recherche en langage
  naturel, fiche détaillée de chaque fonds.
- **Trouver le bon portefeuille** : construction et analyse d'allocation,
  exposition agrégée, rapports PowerPoint.

## Installation

Prérequis : Node.js 20 ou plus récent.

```bash
git clone https://github.com/higaderethomas-lang/charlie-wealth.git
cd charlie-wealth/app
npm ci
npm run dev        # puis ouvrir http://127.0.0.1:3000
```

Pour activer les fonctions d'IA, copier `.env.example` dans `app/.env.local` et
renseigner la clé. Sans clé, tout le reste fonctionne.

Vérification :

```bash
npx tsc --noEmit && npm test
```

## Données

La base est un Postgres embarqué (PGlite) : rien à installer. Elle se crée au premier
lancement (une quinzaine de secondes) dans `app/data/pgdata`, ou dans le dossier
indiqué par `DATA_DIR`.

- **Livrées avec le dépôt** : les données de référence compilées par Charlie
  (conditions des contrats d'assurance-vie, taux des fonds euros, indices,
  référencement des fonds par contrat, sociétés de gestion).
- **À importer** : les fonds eux-mêmes. Tant que la base n'en contient aucun, les
  écrans le disent.
- **Repartir de zéro** : arrêter l'application, supprimer `app/data/`, relancer.

Les conventions des champs (unités, formats, sens) sont dans
`docs/data-standards-v3.md`. Le schéma vit dans `app/db/schema.sql` ; toute évolution
passe par un fichier de `app/db/migrations/`.

## Contribuer

Lire `CONTRIBUTING.md` avant la première modification.
