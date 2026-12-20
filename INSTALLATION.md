# Installer Charlie Wealth avec un assistant de code

Ce fichier s'adresse à l'assistant (Claude Code ou équivalent) à qui un conseiller
en gestion de patrimoine a demandé d'installer Charlie Wealth sur son ordinateur.
Le conseiller n'est pas développeur : parlez-lui en français, simplement, sans
jargon, et dites-lui à chaque étape ce que vous faites et combien de temps cela
prend.

Charlie Wealth tourne entièrement sur l'ordinateur du cabinet : aucun compte à
créer, aucun serveur, aucune donnée envoyée tant que le conseiller ne renseigne pas
lui-même une clé IA dans l'outil.

## Règles

- Ne lancez **jamais** `sudo`, et ne tapez aucun mot de passe : si une étape demande
  les droits d'administrateur, c'est le conseiller qui la fait, vous lui dites quoi
  cliquer.
- Demandez son accord avant d'installer un logiciel (Node.js, git).
- N'écrivez rien hors du dossier d'installation, sauf le raccourci du Bureau s'il
  l'accepte.
- Si une étape échoue deux fois, arrêtez-vous, montrez le message d'erreur et
  expliquez-le en une phrase.

## 1. Vérifier Node.js (version 20 ou plus récente) et git

```bash
node --version
git --version
```

**Node.js absent ou plus ancien que 20.**

- Mac avec Homebrew (`brew --version` répond) : proposez `brew install node@22`.
- Windows : proposez `winget install OpenJS.NodeJS.LTS`.
- Sinon : demandez au conseiller d'installer la version LTS depuis
  <https://nodejs.org/fr/download> (ouvrez la page pour lui), puis de fermer et
  rouvrir le terminal et de vous relancer. Reprenez ensuite à cette étape.

**git absent.** Il sert à recevoir les mises à jour : proposez de l'installer
(Mac : `xcode-select --install`, qui ouvre une fenêtre à valider ; Windows :
`winget install Git.Git`). Si le conseiller refuse, passez par le ZIP à l'étape 2.

## 2. Récupérer l'outil

Dossier d'installation : `charlie-wealth` dans le dossier personnel
(`~/charlie-wealth` sur Mac, `%USERPROFILE%\charlie-wealth` sur Windows).

**Le dossier existe déjà** : c'est une installation précédente. Ne l'écrasez pas et
ne supprimez rien (il contient la base du cabinet, `app/data/`). Passez à l'étape 3 :
la préparation récupère elle-même la dernière version.

**Avec git** (recommandé) :

```bash
git clone https://github.com/higaderethomas-lang/charlie-wealth.git ~/charlie-wealth
```

**Sans git** : téléchargez
<https://github.com/higaderethomas-lang/charlie-wealth/archive/refs/heads/main.zip>,
décompressez-le et renommez le dossier obtenu (`charlie-wealth-main`) en
`charlie-wealth`, dans le dossier personnel. Prévenez le conseiller que, sans git,
les mises à jour se feront en retéléchargeant le ZIP.

## 3. Préparer l'outil

Depuis le dossier d'installation :

```bash
node lancer.mjs --preparer
```

Comptez trois à six minutes la première fois (installation des composants, puis
préparation). Prévenez le conseiller avant de lancer, et laissez au moins
10 minutes à la commande avant de conclure à un blocage. La commande se termine
sur « Charlie Wealth est installé et prêt à démarrer. ».

## 4. Démarrer l'outil

Ne démarrez pas le serveur depuis votre propre session : il s'arrêterait avec elle.
Ouvrez le lanceur, qui démarre l'outil dans sa propre fenêtre et ouvre le
navigateur :

- Mac : `open ~/charlie-wealth/"Lancer Charlie.command"`
- Windows : `start "" "%USERPROFILE%\charlie-wealth\Lancer Charlie.bat"`

Vérifiez ensuite que l'outil répond (le premier démarrage crée la base, une
vingtaine de secondes) :

```bash
curl -s http://127.0.0.1:3000/api/health
```

Sur Mac, au tout premier lancement, le système peut refuser d'ouvrir le fichier :
le conseiller fait clic droit sur « Lancer Charlie.command », « Ouvrir », puis
confirme.

## 5. Raccourci sur le Bureau (proposez-le)

**Mac** : créez `~/Desktop/Charlie Wealth.command` contenant

```bash
#!/bin/bash
exec "$HOME/charlie-wealth/Lancer Charlie.command"
```

puis rendez-le exécutable (`chmod +x`).

**Windows** : créez `Charlie Wealth.bat` sur le Bureau (le Bureau est parfois dans
OneDrive : `[Environment]::GetFolderPath('Desktop')` en PowerShell donne le bon
dossier) contenant

```bat
@echo off
call "%USERPROFILE%\charlie-wealth\Lancer Charlie.bat"
```

## 6. Ce qu'il faut dire au conseiller pour finir

- **Lancer l'outil** : double-cliquer sur « Charlie Wealth » sur le Bureau (ou sur
  « Lancer Charlie » dans le dossier). Garder la fenêtre noire ouverte : la fermer
  arrête l'outil. Il s'ouvre à l'adresse <http://127.0.0.1:3000>.
- **Premiers pas**, dans l'onglet Réglages (icône en bas à gauche) :
  1. Déposer le fichier de données fonds fourni par CHARLIE (ou un export de son
     propre outil de données fonds), ou charger les fonds de démonstration pour
     essayer.
  2. Facultatif : renseigner une clé IA (Anthropic, OpenAI ou Mistral) pour les
     demandes en langage libre et la lecture des documents clients.
- **Onglets** : Recherche (les fonds, avec performance, volatilité et Sharpe à
  3 ans), Gamme produit (vos assureurs et vos contrats, la liste d'UC de chaque
  contrat, et le catalogue des contrats avec leurs frais, leur fonds euros et la
  qualité de leurs unités de compte), Portefeuille, Analyse de l'existant,
  Dossiers.
- **Mises à jour** : automatiques à chaque lancement (installation par git).
- **Sauvegarde** : zone « Sauvegarde » de Réglages, à garder hors de l'ordinateur.
