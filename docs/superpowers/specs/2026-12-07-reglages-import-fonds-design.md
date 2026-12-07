# Onglet Réglages : dépôt des fonds par IA, clé IA, état de la base — design

Chantiers 3 et 4 de la spec `2026-11-30-base-locale-pglite-design.md`, réunis :
(3) paramètres et clé IA, (4) import de données. Le chantier 5 (collecte sur le net)
reste hors champ.

## Intention

Le dépôt est distribué aux CGP du Charlie Club, qui l'installent chacun sur leur
machine. Aujourd'hui la base locale ne contient aucun fonds et aucun écran ne permet
d'en ajouter : l'outil est inutilisable après installation. L'onglet Réglages réunit
tout ce qu'un CGP doit faire pour que l'outil marche, sans toucher à un fichier ni à
une ligne de commande. Critère de l'utilisateur : « simple d'utilisation ».

Source des fonds retenue : **l'export du CGP lui-même** (son abonnement Quantalys ou un
autre outil). Les fonds de Charlie ne partent jamais dans le dépôt (anti-objectif de la
spec du 30/11, maintenu).

Demande explicite : **une IA lit le fichier**, pour ne pas figer l'outil sur un format.

## Objectifs

- Un CGP dépose le fichier exporté de son outil (CSV ou Excel) et retrouve ses fonds
  dans « Trouver le bon support » et « Trouver le bon portefeuille ».
- Le format n'est pas figé : avec une clé IA, l'outil comprend un export dont il n'a
  jamais vu les colonnes (Morningstar, liste maison, plateforme assureur).
- L'export Quantalys « CSV Complet » passe **sans clé IA** (correspondance intégrée).
- Avant d'écrire en base, le CGP voit ce qui a été compris et valide.
- La clé IA se saisit dans l'onglet, est vérifiée, puis sert à toute l'application
  sans redémarrage.
- Le CGP voit l'état de sa base (nombre de fonds, date des données, date du dépôt) et
  peut repartir de zéro.
- Les états vides (« Importez vos données ») mènent à l'onglet.

## Non-objectifs

- Connexion automatique au compte Quantalys du CGP (identifiants, fragilité,
  conditions d'utilisation).
- Collecte sur le net (chantier 5), enrichissement GECO des fonds absents.
- Écrans de saisie de l'identité du cabinet (logo, couleur) et des conventions de
  rétrocession : le code existe (`lib/cabinet.ts`, `lib/branding.ts`), l'écran viendra
  plus tard dans ce même onglet.
- Historique des imports, annulation d'un import.
- Multi-utilisateur.

## Anti-objectifs

- Envoyer le fichier entier à l'IA (coût, lenteur, résultat non reproductible).
- Qu'un chiffre arrive en base dans la mauvaise unité (performance en fraction au lieu
  de %, frais en % au lieu de fraction) : c'est l'erreur la plus grave possible ici,
  une recherche « frais < 1 % » rendrait n'importe quoi en silence.
- Qu'un dépôt raté laisse la base à moitié écrite.
- Qu'un fonds déjà présent perde une donnée parce que le nouveau fichier n'a pas la
  colonne correspondante.
- Qu'un CGP doive éditer `.env.local` ou relancer l'application.

## Contraintes

- Next.js 16 (lire `app/AGENTS.md`), Node 26, TypeScript strict, vitest. PGlite
  (`lib/db`), écriture via `db.from(...).upsert` / `db.transaction`, puis
  `refreshDerived()` après écriture en masse.
- Toute évolution de schéma passe par `app/db/migrations/NNN_*.sql`.
- `design.md` fait autorité : verbe **« Déposer »** pour charger un fichier, onglet de
  réglage **en pied de rail** (comme « Mon cabinet » autrefois), français sobre, pas de
  cadratin, chiffres via `lib/format`.
- Unités de la base (`docs/data-standards-v3.md`) : `performance_*`, `volatility_*` en
  **% absolu** (12.5 = 12,5 %) ; `max_drawdown_*` en **% négatif** (-19.07) ;
  `ter`, `ongoing_charges`, `entry_fee_max`, `exit_fee_max` en **fraction** (0.012),
  bornées à [0, 0.5] par contrainte en base.
- Les tests n'appellent ni l'IA ni le réseau (IA simulée).
- `CLAUDE.md` : ne jamais toucher `lib/simulateurs/horsCatalogue.ts` ni son test.
- Fournisseur IA : Anthropic (SDK déjà présent, `ANTHROPIC_API_KEY`).

## Approches considérées

| | Pour | Contre |
|---|---|---|
| **A. IA qui déduit la correspondance des colonnes, conversion par le code** (retenue) | Rapide, quelques centimes, reproductible, validable par le CGP, tout format | Une étape de validation de plus |
| B. IA qui lit toutes les lignes | Aucun code de conversion | Coût et durée proportionnels au fichier (3 000 lignes, 171 colonnes), erreurs d'unité ligne à ligne invérifiables |
| C. Format Quantalys figé, sans IA | Zéro coût | Refusé par l'utilisateur : figé sur un format |

Choix de l'utilisateur : dépôt de l'export du CGP (option A de la conversation),
lu par une IA (approche A ci-dessus), Quantalys reconnu sans clé en secours.

## Conception

### 1. Parcours du dépôt (trois temps)

1. **Lecture** : le CGP dépose un fichier (glisser ou choisir). Formats : `.csv`
   (UTF-8, UTF-16 LE/BE avec ou sans BOM, séparateur `;` `,` ou tabulation détecté),
   `.xlsx`, `.xls` (première feuille). Le serveur lit le tableau (en-tête + lignes).
2. **Compréhension** : le serveur établit une **correspondance** : pour chaque champ de
   la base, la colonne source et sa transformation (voir §3). Source de la
   correspondance, dans l'ordre :
   - en-têtes reconnus comme l'export Quantalys « CSV Complet » (dictionnaire intégré,
     voir §4) : correspondance intégrée, sans IA ;
   - sinon, si une clé IA est posée : l'IA reçoit **les en-têtes et 10 lignes
     d'exemple** et rend la correspondance (sortie JSON validée par schéma) ;
   - sinon : message « Ce format n'est pas reconnu. Ajoutez une clé IA plus bas pour
     qu'il soit lu automatiquement. »
3. **Aperçu et validation** : l'écran montre, pour chaque champ reconnu, la colonne
   source et la valeur convertie sur deux fonds d'exemple, ainsi que les colonnes
   ignorées. Il annonce aussi le bilan prévu : N fonds lus, dont X nouveaux et Y déjà
   en base, Z lignes écartées avec leur motif. Le CGP peut changer la colonne d'un
   champ (liste déroulante) ou retirer un champ. Bouton « Valider ». L'écriture se fait
   alors en une transaction, suivie de `refreshDerived()`, et le bilan réel s'affiche.

### 2. Champs cibles

Le builder établit la liste des colonnes de `investissement_funds` que les écrans et
les fonctions de recherche ou de portefeuille lisent réellement, et ne cible que
celles-là (plus `isin` et `name`, obligatoires). Au minimum : identité (isin, nom,
société de gestion, devise, type de produit, catégorie), risque (SRI, volatilité 1 et
3 ans, perte maximale 1 et 3 ans, Sharpe 1 et 3 ans), performances (1, 3, 5 ans),
frais (frais courants, entrée, sortie), éligibilités (PEA, PEA-PME), durabilité
(article SFDR, labels), encours, minimum de souscription, indice de référence.

**Champs dérivés** dont dépendent les filtres (classe d'actifs large, région,
catégorie normalisée, et ce que le builder trouvera d'autre) : calculés depuis la
catégorie source.
- Avec clé IA : une seule requête par dépôt classe la liste **des catégories
  distinctes** (pas des fonds) dans le vocabulaire existant de la base.
- Sans clé : règles par mots-clés sur les catégories Quantalys (« Act. », « Oblig. »,
  « Monétaire », « Diversifié », etc.).
- Une catégorie non classée laisse le champ vide. On n'invente rien.

### 3. Correspondance et conversion

Une correspondance = liste de `{ champ, colonne, transformation }`. Les
transformations sont un ensemble **fermé** que le code applique. L'IA les choisit et
n'en invente aucune :

- texte, entier, booléen (Oui/Non, Yes/No, 1/0, X, vide) ;
- nombre en **fraction** ou en **pourcentage** (déclaré par la correspondance) :
  virgule ou point décimal, `%` final, espaces, `N/A` / `-` / vide = absent ;
- article SFDR depuis « Article 8 », « 8 », « Art. 8 » ;
- date (AAAA-MM-JJ, JJ/MM/AAAA, numéro de série Excel).

Le code convertit ensuite vers l'unité de la base (§ Contraintes). La perte maximale
est stockée négative quelle que soit sa forme source.

**Gardes-fous d'unité**, appliqués après conversion, sur l'ensemble du fichier :
- médiane des frais courants hors [0,1 % ; 4 %] ou médiane de la volatilité 3 ans hors
  [1 % ; 60 %] : l'aperçu signale « Unité douteuse » sur le champ et propose l'autre
  unité. La validation reste possible.
- une valeur isolée hors bornes (frais > 50 %, contrainte de la base) : la valeur est
  écartée (champ laissé tel quel pour ce fonds) et comptée dans le bilan.

**Performances** : un champ « performance N ans » de la base est une performance
**cumulée** ou **annualisée** ; le builder vérifie la convention dans le code et la
doc. La correspondance le déclare, et le code convertit (`(1+a)^N − 1`) si la source
est dans l'autre forme. Pour Quantalys, les colonnes « Perf cumulée glissante N ans »
et « Perf annualisée N ans fin de mois » existent toutes deux.

**Lignes écartées** : ISIN absent ou invalide (contrôle de clé), nom absent, doublon
d'ISIN dans le fichier (la dernière occurrence gagne, comptée en bilan), type de
produit hors périmètre (actions et obligations en direct, si une colonne le dit).

**Écriture** : upsert par ISIN, en une transaction. Un fonds présent n'est mis à jour
que sur les champs **présents et non vides** dans le fichier : une colonne absente ou
une cellule vide ne remplace jamais une valeur existante. `data_source` = libellé de la
source (« quantalys » ou « import »), `updated_at` = maintenant. `field_sources`
garde, par champ, la source et la date des données.

### 4. Correspondance Quantalys intégrée

Fondée sur le dictionnaire de l'export réel « CSV Complet » (171 colonnes, UTF-16 LE,
`;`, virgule décimale, `N/A`, performances et frais en fraction). Reconnaissance : au
moins « Code ISIN », « Nom du fonds » et « Catégorie Quantalys » présents. Les
correspondances (par exemple « Risque 3 ans fin de mois » vers volatilité 3 ans,
« Perte max » vers perte maximale, « Frais PRIIPS » vers frais courants) sont écrites
par le builder depuis ce dictionnaire, recopié dans le dépôt en
`docs/formats/quantalys-csv-complet.md` (en-têtes, types, exemple : aucune donnée
réelle). Des fixtures de test fictives reproduisent le format exact (encodage
compris).

### 5. Clé IA

- Saisie dans l'onglet, vérifiée par un appel minimal à l'API avant enregistrement
  (clé refusée : message clair, rien n'est enregistré).
- Stockée dans la base locale (nouvelle table de paramètres, migration). Toute
  l'application lit la clé par un seul accesseur : base d'abord, `ANTHROPIC_API_KEY`
  de l'environnement en repli. Les `new Anthropic({ apiKey: process.env... })`
  existants passent par cet accesseur.
- Affichée masquée (4 derniers caractères). Bouton « Supprimer ».
- Le texte dit ce que la clé active (lecture des fichiers déposés dans un format
  inconnu, lecture des DICI et relevés, recherche en langage libre, ce que le builder
  trouve d'autre dans le code) et que sans elle le reste fonctionne.
- L'appli tourne sur `127.0.0.1` : la route qui enregistre la clé refuse toute requête
  dont l'origine n'est pas locale.

### 6. État de la base

Nombre de fonds ; date des données (la plus récente date de calcul lue dans les
fichiers, à défaut la date du dépôt) ; date du dernier dépôt et nom du fichier. Si les
données ont plus de 45 jours : « Données du JJ/MM/AAAA. Déposez un export récent. »
Bouton « Réinitialiser la base » : supprime les fonds déposés après confirmation
(« Supprimer les N fonds ? Les données de référence et vos réglages sont conservés. »).

### 7. Onglet et navigation

- Route `/reglages`, entrée « Réglages » en **pied de rail** (icône réglages) et dans
  la barre d'onglets mobile selon les règles de `design.md`. Hors visite guidée.
- Trois sections : « Mes fonds » (dépôt, guide, état), « Intelligence artificielle »,
  « Ma base » (réinitialisation).
- Guide repliable « Obtenir l'export dans Quantalys » : les étapes du site (recherche,
  sélection, export « CSV Complet ») en texte. Les captures de Saint-Loup ne sont pas
  reprises.
- Les états vides de la recherche et du portefeuille deviennent un lien vers
  `/reglages`.
- Premier lancement, base vide : la recherche affiche l'état vide avec ce lien (pas de
  redirection forcée).

### 8. Limites

Fichier ≤ 30 Mo et ≤ 50 000 lignes (au-delà, message clair). L'appel IA de
correspondance est borné en temps (60 s) ; un échec renvoie au message du format
inconnu avec la raison. Les fichiers déposés ne sont pas conservés.

## Laissé au builder

- La liste exacte des champs cibles et dérivés (§2), après lecture du code.
- La forme de l'API (routes, découpage lecture / aperçu / écriture), en gardant le
  fichier côté serveur entre l'aperçu et la validation (jeton temporaire en mémoire)
  ou en le renvoyant : au choix.
- Le modèle Anthropic utilisé (le plus économique qui tient la sortie structurée).
- Les composants (réutiliser les primitives de `design.md`).

## Vérification attendue

- `cd app && npx tsc --noEmit && npm test` vert, tests existants compris.
- Tests : décodage (UTF-16 LE sans BOM, UTF-8 BOM, `;` et `,`, xlsx), chaque
  transformation, gardes-fous d'unité, correspondance Quantalys sur fixture fictive au
  format exact, correspondance IA simulée sur un format inventé, upsert qui n'écrase pas
  une valeur par du vide, transaction annulée en cas d'erreur, accesseur de clé (base
  puis environnement).
- Manuel, hors dépôt : les trois vrais exports Quantalys du 19/10/2026 présents sur la
  machine de développement se déposent sans erreur. Puis une recherche « frais < 1 % »
  et « SRI 4 » rend des fonds cohérents, une fiche fonds s'affiche, un portefeuille se
  construit.
