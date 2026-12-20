# Charlie Wealth

Outil de recherche de fonds et de construction de portefeuille pour les conseillers
en gestion de patrimoine (CGP). Chaque cabinet l'installe sur sa machine, avec sa
propre base : aucun compte, aucun serveur partagé.

## Installer avec Claude Code

Ouvrez Claude Code (ou un autre assistant de code) et collez ce texte :

```text
Installe Charlie Wealth sur mon ordinateur. Commence par lire les instructions
d'installation : https://raw.githubusercontent.com/higaderethomas-lang/charlie-wealth/main/INSTALLATION.md
puis suis-les exactement, étape par étape. Je suis conseiller en gestion de
patrimoine, pas développeur : explique-moi simplement ce que tu fais, en français,
et demande-moi avant d'installer quoi que ce soit.
```

L'assistant vérifie Node.js, récupère l'outil dans le dossier `charlie-wealth` de
votre dossier personnel, le prépare (trois à six minutes la première fois), le
démarre et peut poser un raccourci « Charlie Wealth » sur le Bureau. Ensuite, un
double clic sur ce raccourci suffit : l'outil se met à jour et s'ouvre dans le
navigateur. Le détail des étapes est dans [`INSTALLATION.md`](INSTALLATION.md).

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
  naturel, fiche détaillée de chaque fonds. Chaque fonds porte sa performance, sa
  volatilité et son ratio de Sharpe à 3 ans, triables d'un clic.
- **Composer sa gamme produit** : l'onglet « Gamme produit » rassemble les
  assureurs et les contrats que vous distribuez. Ajoutez un contrat depuis le
  catalogue ou la liste des contrats connus, puis déposez la liste d'UC remise par
  l'assureur (Excel ou CSV) : elle remplace celle du catalogue pour ce contrat, et
  les UC absentes de vos données sont signalées. Des pastilles filtrent par
  assureur, et la Recherche propose « Ma gamme » pour ne voir que les fonds de vos
  contrats. La gamme reste sur votre ordinateur.
- **Construire dans un contrat** : le Portefeuille commence par le choix du
  contrat (ou « Construire un portefeuille dans ce contrat » depuis sa fiche).
  L'allocation ne prend que les UC du contrat, et son fonds euros, repris de ses
  conditions (nom et taux servi). Le rapport nomme le contrat et l'assureur.
- **Choisir le bon contrat** : les contrats d'assurance vie, de capitalisation et
  PER du catalogue, comparés sur leurs frais, leur fonds euros, la solidité de
  l'assureur (Solvabilité II, notation) et la qualité de leur univers d'unités de
  compte (médianes de performance, de volatilité et de Sharpe à 3 ans). Chaque
  contrat a sa fiche, avec la carte risque et rendement de ses supports et les
  meilleurs Sharpe par classe d'actifs ; deux ou trois contrats se comparent côte
  à côte.
- **Trouver le bon portefeuille** : construction et analyse d'allocation,
  exposition agrégée, rapports PowerPoint.

## Installation

Le plus simple est de passer par Claude Code (section ci-dessus). Sans assistant :

### En deux étapes, sans terminal

1. **Installer Node.js** (version LTS) depuis <https://nodejs.org/fr/download>, une
   seule fois. Installer aussi git (<https://git-scm.com/downloads>) permet de
   recevoir les mises à jour ; sans git, téléchargez le projet en ZIP depuis GitHub.
2. **Récupérer le projet**, puis double-cliquer sur **« Lancer Charlie.command »**
   (Mac) ou **« Lancer Charlie.bat »** (Windows).

Le lanceur récupère la dernière version, installe les composants la première fois
(quelques minutes), prépare l'outil (une à deux minutes, la première fois et après
chaque mise à jour), le démarre et ouvre le navigateur. Gardez la fenêtre
ouverte : la fermer arrête l'outil. Sur Mac, au premier lancement, si le système
refuse d'ouvrir le fichier : clic droit, « Ouvrir », puis confirmer.

Pour récupérer le projet avec git :

```bash
git clone https://github.com/higaderethomas-lang/charlie-wealth.git
```

### Avec un terminal

Prérequis : Node.js 22 (celui des tests du dépôt, 20 minimum) et git.

```bash
cd charlie-wealth/app
npm ci
npm run build
npm start
```

`npm run dev` démarre le mode développement, plus lent, qui recharge le code à
chaque modification.

### Premiers pas

Tout se règle dans <http://127.0.0.1:3000/reglages>, sans toucher à un fichier.

1. **Essayer avec des fonds de démonstration (facultatif).** Sur une base vide, la
   zone « Ma base » charge 48 fonds fictifs pour voir l'outil fonctionner. Ils se
   retirent en un clic, sans toucher aux fonds déposés ensuite.
2. **Déposer les données fonds.** Déposez le fichier fourni par CHARLIE (ou un
   export CSV ou Excel de votre propre outil de données fonds) dans la zone « Mes
   fonds », vérifiez l'aperçu et validez. Le fichier CHARLIE est reconnu directement. Un fichier d'un
   autre format est lu par l'IA si une clé est renseignée, sinon d'après les noms
   de ses colonnes : l'aperçu permet alors de corriger chaque correspondance,
   l'unité des pourcentages, et d'ajouter les champs manquants.
3. **Renseigner une clé IA (facultatif).** Anthropic, OpenAI ou Mistral : elle se
   saisit dans la zone « Intelligence artificielle » de Réglages, qui reconnaît le
   fournisseur à la forme de la clé. Sans clé, tout fonctionne sauf la
   lecture des documents du client et les demandes en langage libre (recherche et
   portefeuille).
4. **Actualiser les fonds.** Au-delà de 45 jours, les données sont à renouveler (la
   barre du haut le rappelle) : le plus simple est de redéposer un export récent,
   qui met à jour les fonds déjà présents et ajoute les nouveaux.
5. **Sauvegarder.** La zone « Sauvegarde » enregistre dans un fichier les fonds
   déposés, les réglages, les informations du cabinet et les dossiers clients (sans
   la clé IA). Gardez-le hors de l'ordinateur ; il se restaure depuis la même zone,
   y compris sur un autre poste. La barre du haut rappelle de sauvegarder au-delà
   de 30 jours.
6. **Garder le travail d'un client.** Sur le résultat d'un portefeuille,
   « Enregistrer le dossier » le range sous le nom du client, dans la base de
   l'ordinateur. L'onglet « Dossiers » les liste et les rouvre.

### Mises à jour et problèmes

La zone « Version » de Réglages indique si une mise à jour est publiée et
l'installe (installation par git) ; fermez puis relancez ensuite l'outil pour
l'appliquer. Le lanceur fait de même à chaque démarrage.
« Signaler un problème » ouvre une fiche sur GitHub, déjà remplie de la version.
N'y mettez aucune donnée client : les fiches sont publiques.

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
l'ordinateur. Seules les lectures par l'IA, si une clé est renseignée, envoient au
fournisseur de la clé (Anthropic, OpenAI ou Mistral) l'extrait nécessaire : un échantillon du fichier déposé quand son format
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
