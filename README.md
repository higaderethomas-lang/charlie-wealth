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

Prérequis : Node.js 22 (celui des tests du dépôt, 20 minimum) et git.

```bash
git clone https://github.com/higaderethomas-lang/charlie-wealth.git
cd charlie-wealth/app
npm ci
npm run dev
```

Ouvrir ensuite <http://127.0.0.1:3000/reglages> : c'est là que se fait toute la
configuration, sans toucher à un fichier.

1. **Déposer l'export des fonds.** Dans Quantalys, recherchez les fonds à reprendre
   (par exemple les supports d'un contrat), sélectionnez-les tous, puis exportez au
   format CSV Complet. Déposez le fichier dans la zone « Mes fonds », vérifiez
   l'aperçu et validez. Un export Quantalys est reconnu directement ; un fichier d'un
   autre format est lu par l'IA si une clé est renseignée.
2. **Renseigner une clé Anthropic (facultatif).** Elle se saisit dans la zone
   « Intelligence artificielle » de Réglages. Sans clé, tout fonctionne sauf la
   lecture automatique des fichiers dans un autre format que Quantalys, la lecture
   des documents du client et les demandes en langage libre (recherche et
   portefeuille).
3. **Actualiser les fonds.** Au-delà de 45 jours, les données sont à renouveler : le
   plus simple est de redéposer un export récent, qui met à jour les fonds déjà
   présents et ajoute les nouveaux.

Le fichier `app/.env.local` reste possible mais facultatif : copier `.env.example`
et y renseigner la clé fait la même chose que l'écran Réglages.

Vérification :

```bash
npx tsc --noEmit && npm test
```

## Données

La base est un Postgres embarqué (PGlite) : rien à installer. Elle se crée au premier
lancement (une quinzaine de secondes) dans `app/data/pgdata`, ou dans le dossier
indiqué par `DATA_DIR`. Les fonds déposés, la clé et les réglages restent sur
l'ordinateur. Seules les lectures par l'IA, si une clé est renseignée, envoient à
Anthropic l'extrait nécessaire : un échantillon du fichier déposé quand son format
n'est pas reconnu, les libellés de catégories à la validation d'un dépôt, les
documents du client lus par l'IA et le texte des demandes en langage libre.

- **Livrées avec le dépôt** : les données de référence compilées par Charlie
  (conditions des contrats d'assurance-vie, taux des fonds euros, indices,
  référencement des fonds par contrat, sociétés de gestion).
- **À importer** : les fonds eux-mêmes, par l'onglet Réglages. Tant que la base n'en
  contient aucun, les écrans le disent.
- **Repartir de zéro** : le bouton « Réinitialiser » de Réglages vide les fonds
  importés et garde les données de référence et les réglages (dont la clé). Pour
  tout effacer, arrêter l'application, supprimer `app/data/`, relancer.

Les conventions des champs (unités, formats, sens) sont dans
`docs/data-standards-v3.md`. Le schéma vit dans `app/db/schema.sql` ; toute évolution
passe par un fichier de `app/db/migrations/`.

## Contribuer

Lire `CONTRIBUTING.md` avant la première modification.
