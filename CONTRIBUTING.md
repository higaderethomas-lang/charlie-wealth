# Contribuer

## Avant toute modification

- **Interface et textes visibles** : `design.md` fait autorité (couleurs, typographie,
  composants, règles d'écriture). Le relire avant de toucher un écran, un bouton ou
  une phrase affichée.
- **Données** : `docs/data-standards-v3.md` pour les conventions.
- **Base** : toute évolution de schéma passe par un nouveau fichier dans
  `app/db/migrations/` (appliqué une fois, au lancement suivant). Un fichier déjà
  appliqué ne se modifie jamais.

## Périmètre interdit

Les sujets et simulateurs ci-dessous sont **hors périmètre**. Il est interdit de les
implémenter, de les réintroduire ou d'en reconstruire une variante, sous quelque nom
que ce soit : simulateur, calcul intermédiaire, indicateur dans un simulateur
existant, barème, texte d'interface, exemple de requête, page ou métadonnée SEO.

Cette règle n'appelle ni discussion ni exception au niveau d'une contribution. Toute
demande qui semble l'exiger doit être remontée avant d'écrire du code.

**Sujets interdits**

- Impôt sur la fortune (IFI, ISF), sous toutes ses formes.
- Droits de donation et de succession, droits de mutation à titre gratuit,
  transmission du patrimoine.
- Démembrement de propriété et quasi-usufruit, en tant que montage de transmission.
- Régimes matrimoniaux, clauses de dernier vivant, préciput.
- Pacte Dutreil, mécénat, dispositifs des articles 669, 757 B, 774 bis, 790 G et
  990 I du CGI.

**Simulateurs interdits**

`assurance-vie-succession` · `av-vs-capitalisation` · `comparaison-sas-sarl` ·
`compare-regimes-matrimoniaux` · `demembrement` · `dernier-vivant` ·
`differe-paiement` · `donation-cession` · `donation-gfa` · `donation-nette` ·
`donation-partage-soulte` · `dpt-reinco` · `droits-cession` ·
`droits-donation-succession` · `droits-partage` · `exo-partage` ·
`graduelle-residuelle` · `holding-animatrice-evaluation` · `ifi` ·
`ifi-placements-coefficient` · `masse-successorale` · `mecenat` ·
`paiement-fractionne` · `penalites-succession` · `preciput` · `quasi-usufruit` ·
`rachat-capitalisation` · `reversion-usufruit` · `territorialite-dmtg` ·
`transmission-capitalisation`

**Garde-fous en place** (à ne pas affaiblir) :

- `app/src/lib/simulateurs/horsCatalogue.ts` écarte toute demande portant sur ces
  sujets : aucun simulateur ouvert, aucun appel au modèle.
- `app/src/test/simulateursHorsPerimetre.regression-1.test.ts` échoue si l'un de ces
  sujets réapparaît dans le catalogue, dans un texte ou dans un résultat.

Retirer un mot de `horsCatalogue.ts` ou assouplir ce test est soumis à la même
interdiction.

## Méthode de travail

- Une branche par sujet, nommée `prenom/sujet-court`, partie de `main` à jour.
- Toute modification arrive par une pull request. `main` est protégée : pas de push
  direct, pas de force-push, une validation obligatoire avant la fusion.
- Une pull request décrit ce qui change et comment le vérifier, et passe les
  vérifications ci-dessous.
- Aucun accès à la production, à la base ni aux secrets n'est nécessaire pour
  contribuer : les tests tournent hors ligne.

## Vérifications avant de pousser

```bash
cd app && npx tsc --noEmit && npm test
```

Ces vérifications tournent aussi dans GitHub Actions à chaque push.

## Secrets

Aucun secret dans le code, les tests, les commentaires ou les messages de commit.
Les valeurs vivent dans les variables d'environnement (`.env.local` non
versionné, GitHub Actions). `.env.example` liste les noms.

## Chemins sensibles

`.github/CODEOWNERS` liste les fichiers dont la modification exige une revue :
garde SSRF, workflows et schéma de la base.
