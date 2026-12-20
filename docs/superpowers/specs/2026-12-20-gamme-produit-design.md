# Gamme produit : les assureurs, contrats et listes d'UC du cabinet

Date : 2026-12-20. Branche : `feat/gamme-produit` (partie de `main`, e7dfc56).

## Intention

Aujourd'hui l'onglet « Contrats » montre un catalogue du marché : environ 805 000 lignes
« ISIN × assureur × contrat » relevées sur les sites publics des assureurs
(`investissement_av_lux_eligibility`, fournie dans `db/seed/002_*`). Le CGP n'y voit pas
SA gamme : les contrats qu'il distribue vraiment, avec la liste d'UC que l'assureur lui a
remise.

L'onglet devient « Gamme produit ». Le CGP y choisit ses assureurs, crée ses contrats chez
chacun et dépose la liste des UC fournie par l'assureur (Excel, CSV). Charlie rapproche
chaque ISIN des données financières importées (Réglages → Mes fonds). Dans la Recherche,
on choisit un contrat et on ne voit que les fonds qu'on peut réellement y souscrire.

Pourquoi : chercher des fonds par contrat n'a de sens que si la liste du contrat est la
bonne. La liste de l'assureur fait foi ; le catalogue public n'est qu'un point de départ.

## Objectifs

1. Renommer l'onglet « Contrats » en « Gamme produit » (navigation, titres, guide `tour.ts`,
   `pageGuide`). Les adresses `/contrats/...` restent valides.
2. Dans la Gamme produit, deux vues de la même liste :
   - **Ma gamme** (par défaut dès qu'elle n'est pas vide) : les contrats ajoutés par le CGP,
     groupés par assureur.
   - **Catalogue** : le catalogue public actuel, avec un bouton « Ajouter à ma gamme » par
     contrat.
3. **Filtre par assureur** en haut de la liste : des pastilles cliquables (une par assureur
   présent dans la vue courante), multi-sélection, sans rien taper. La zone de saisie en
   haut reste disponible mais n'est plus nécessaire pour filtrer par assureur. Le filtre
   vit dans l'adresse comme les autres (`assureurs=`).
4. **Ajouter un contrat à sa gamme** de deux façons :
   - depuis le catalogue : le contrat arrive avec la liste d'UC du catalogue ;
   - à la main : choisir un assureur (liste des assureurs connus, ou saisie d'un nouveau
     nom) puis nommer le contrat. Il arrive vide, en attente d'une liste.
5. **Déposer la liste d'UC de l'assureur** sur la fiche d'un contrat de la gamme :
   - formats acceptés : ceux de Réglages (`lireFichier` : xlsx, xls, csv, UTF-8/UTF-16) ;
   - la colonne ISIN est trouvée sans IA quand une colonne contient majoritairement des
     ISIN valides (12 caractères, clé de contrôle) ; sinon l'IA déjà branchée
     (`clientOuErreur`, clé de Réglages) désigne la colonne ISIN ;
   - aperçu avant validation : nombre d'ISIN lus, nombre rapprochés des données, liste des
     ISIN non trouvés ; le CGP valide ou annule ;
   - une fois validée, la liste **remplace** celle du catalogue pour ce contrat. On garde le
     nom du fichier et la date du dépôt, affichés sur la fiche (« Liste assureur du
     12/11/2026 » ou « Catalogue public »).
   - redéposer remplace la liste précédente ; « Revenir au catalogue » supprime la liste
     déposée (le catalogue reprend la main) ; « Retirer de ma gamme » supprime le contrat de
     la gamme et sa liste.
6. **ISIN non trouvés** : signalés sur la fiche (« 12 UC non trouvées dans vos données »,
   liste dépliable), conservés dans la table, et rapprochés automatiquement si un import de
   fonds ultérieur les apporte. Jamais ignorés en silence.
7. **Recherche** : le filtre par contrat existant (`contracts`, `FilterFamilies`) propose en
   tête les contrats de la gamme, et un raccourci « Ma gamme » qui sélectionne tous les
   contrats de la gamme. Les résultats d'un contrat de la gamme suivent sa liste
   déposée.
8. Les statistiques des contrats (nombre de supports, médianes de Sharpe, perf, vol) et la
   fiche contrat suivent la liste effective.

9. **Référentiel de contrats.** Le fichier fourni par l'utilisateur
   (`contrats-_2026-12-20.xlsx`, 1 197 contrats, colonnes Contrat, Assureur, Confiance
   [sûr, probable, inconnu], Source, Note) est livré dans le dépôt, accord donné par
   l'utilisateur le 2026-12-20. Il ne contient aucun ISIN. Il nourrit le choix « Ajouter un
   contrat » :
   - on choisit un assureur, puis un contrat de cet assureur, dans des listes (avec
     recherche dans la liste), sans saisie libre obligatoire ;
   - la liste proposée réunit les contrats du catalogue public et ceux du référentiel
     (confiance « sûr » ou « probable »), sans doublon (comparaison sans casse, accents ni
     espaces) ; un contrat « probable » porte la mention « assureur à confirmer » ;
   - les 514 contrats sans assureur ne sont pas proposés ; la saisie à la main reste
     possible ;
   - un contrat du référentiel absent du catalogue arrive dans la gamme « En attente de la
     liste de l'assureur » (origine `referentiel`).

## Non-objectifs

- Les conventions de rétrocession par contrat (`lib/cabinet.ts`, stockage navigateur) : pas
  dans ce chantier. On pourra les brancher plus tard sur la fiche d'un contrat de la gamme.
- Le dépôt de documents par UC (DICI, prospectus). Le « document de l'assureur » ici est la
  liste des UC du contrat.
- Les conditions du contrat (frais, fonds euros) pour un contrat créé à la main : la fiche
  montre ce qu'on connaît, rien n'est saisi.
- Partager une gamme entre postes ou cabinets.

## Anti-objectifs

- Modifier ou effacer le catalogue public (`investissement_av_lux_eligibility`). Il reste
  intact ; la gamme vit à côté.
- « Réinitialiser les fonds » de Réglages qui efface la gamme. La gamme est le travail du
  CGP ; elle survit à un réimport et à une réinitialisation des fonds.
- Envoyer la liste d'UC complète à l'IA quand une colonne ISIN est détectable sans elle.
  Quand l'IA sert, on ne lui envoie que les en-têtes et quelques lignes (comme Réglages).
- Une gamme vide qui casse quoi que ce soit : sans gamme, tout se comporte comme
  aujourd'hui.

## Contraintes

- Next 16 App Router : lire `app/AGENTS.md` avant d'écrire du code Next.
- Base locale PGlite. Les changements de schéma passent par une migration
  `db/migrations/005_gamme_produit.sql`, appliquée une fois (`schema_version`).
- Routes qui écrivent : origine locale obligatoire (`origineLocale.ts`), comme
  `/api/reglages/*`.
- Textes en français, sans tiret cadratin, sans point d'exclamation (design.md).
- Après toute écriture dans la gamme : `refreshDerived(pg)` pour recalculer les vues
  matérialisées. Un recalcul complet prend quelques secondes ; l'écran l'indique.
- Tests vitest verts, `tsc --noEmit` propre.
- Les données de la gamme ne partent jamais dans le dépôt git.

## Approches envisagées

1. **Tables « gamme » à part + liste effective (retenue).** Les contrats et listes du CGP
   vont dans leurs tables. Une vue « éligibilité effective » prend la liste déposée pour les
   contrats qui en ont une, le catalogue pour les autres. Les vues matérialisées qui lisent
   aujourd'hui le catalogue lisent cette vue. Le catalogue reste intact, retirer une liste
   fait revenir le catalogue, et on sait toujours d'où vient une liste.
2. **Écrire dans la table du catalogue.** Moins de code, mais on perd la liste d'origine,
   on ne distingue plus assureur et site public, et la réinitialisation effacerait le
   travail du CGP. Écartée.
3. **Gamme en stockage navigateur (comme `cabinet.ts`).** La Recherche filtre côté base :
   une liste de centaines d'ISIN par contrat stockée côté navigateur ne s'y branche pas.
   Écartée.

Choix de l'utilisateur : approche 1, et le catalogue public reste disponible (variante B :
on ajoute un contrat depuis le catalogue ou à la main, la liste de l'assureur remplace
ensuite celle du catalogue).

## Modèle de données (migration 005)

```sql
CREATE TABLE gamme_contrats (
  cle          text PRIMARY KEY,          -- « Assureur::Contrat », même clé que partout
  assureur     text NOT NULL,
  contrat      text NOT NULL,
  origine      text NOT NULL CHECK (origine IN ('catalogue','referentiel','manuel')),
  liste_fichier text,                     -- nom du fichier déposé, null = liste du catalogue
  liste_le     timestamptz,               -- date du dépôt
  ajoute_le    timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE gamme_supports (
  cle   text NOT NULL REFERENCES gamme_contrats(cle) ON DELETE CASCADE,
  isin  text NOT NULL,
  PRIMARY KEY (cle, isin)
);
```

Référentiel : table `gamme_referentiel_contrats (contrat text, assureur text,
confiance text, source text, note text)` créée par la migration 005 et remplie par
`db/migrations/006_gamme_referentiel_contrats.tsv.gz` (conversion fidèle du fichier xlsx,
les 1 197 lignes, première ligne = noms de colonnes). Ce fichier est une MIGRATION et non un
seed : `applySchema` joue les seeds avant les migrations, la table n'existerait pas
encore. Les bases déjà installées le reçoivent au prochain démarrage.

Vue `investissement_eligibilite_effective (isin, company_name, contract_name)` :
- lignes de `investissement_av_lux_eligibility` dont la clé n'a PAS de liste déposée ;
- plus les lignes de `gamme_supports` des contrats qui ont une liste déposée
  (`liste_fichier IS NOT NULL`), avec assureur et contrat de `gamme_contrats`.

La migration recrée `investissement_fund_insurers_mv` (et ses dépendants, dans l'ordre) et
`investissement_fund_freshness` en lisant `investissement_eligibilite_effective` au lieu du catalogue. Le
reste (`contract_groups_mv`, `contract_metrics_mv`, la Recherche) suit sans changement
puisqu'il lit `contracts` depuis ces vues.

Un contrat créé à la main sans liste n'a aucun support : il apparaît dans « Ma gamme »
depuis `gamme_contrats` (0 support, « En attente de la liste de l'assureur »), pas depuis
les vues de statistiques.

Le rapprochement ISIN se fait par la jointure existante sur `investissement_funds_cgp` :
un ISIN de la liste absent des données n'apparaît pas dans les vues mais reste dans
`gamme_supports`, ce qui permet de compter et lister les « non trouvés ».

## Écrans (esquisse)

```
Gamme produit                                  [ Ma gamme | Catalogue ]
[ Décrivez le contrat recherché...                                   ]
Assureurs : (Generali) (Spirica) (Swiss Life) (Cardif) ...  [tout effacer]

Generali
  Espace Invest 5     312 UC · liste assureur du 12/11/2026     Sharpe 0,8
  Himalia             En attente de la liste de l'assureur   [Déposer la liste]
Spirica
  Linxea Spirit 2     654 UC · catalogue public                 Sharpe 0,7
                                                      [+ Ajouter un contrat]
```

Fiche d'un contrat de la gamme : bloc « Liste des UC » avec la source, la date, le nombre
d'UC, le nombre non trouvées, et les actions Déposer / Revenir au catalogue / Retirer.

## Décisions prises après relecture (appels du concepteur, à corriger si besoin)

1. **« Ma gamme » n'utilise pas le regroupement du catalogue.** `contract_groups_mv` fusionne
   les contrats d'un assureur à liste identique et filtre les fonds peu renseignés. « Ma
   gamme » liste chaque ligne de `gamme_contrats` telle quelle. Le chiffre affiché est le
   nombre d'UC de la liste (« 312 UC, dont 300 trouvées dans vos données ») ; les
   statistiques (médianes) se calculent sur les fonds trouvés, avec le même prédicat que la
   fiche contrat actuelle.
2. **Pas de doublon de clé.** Créer à la main un contrat dont la clé existe déjà dans le
   catalogue propose « Ce contrat existe dans le catalogue : l'ajouter ». Le nom d'assureur
   saisi est rapproché des assureurs connus sans tenir compte de la casse, des accents ni
   des espaces ; s'il correspond, on reprend le nom connu.
3. **Pas de colonne `actif`.** Un contrat est dans la gamme ou n'y est pas.
4. **Tous les lecteurs du catalogue passent par `investissement_eligibilite_effective`** : les vues
   matérialisées, `investissement_fund_freshness`, la route `api/releve` (recherche du
   contrat qui couvre les fonds du client) et la fonction SQL de
   `per_refute_par_referencement`. Relevé, Recherche et fiches donnent la même couverture.
5. **Un contrat ajouté depuis le catalogue suit le catalogue** tant qu'aucune liste n'est
   déposée (pas de copie figée). Les « non trouvées » ne concernent que les listes déposées.
6. **« Non trouvée »** = ISIN de la liste absent de `investissement_funds` (toutes parts
   confondues). Un ISIN présent mais écarté des statistiques (part non principale, CSSF)
   compte comme trouvé.
7. **Migration** : la recréation des vues dépendantes est suivie d'un `refreshDerived`
   au démarrage (les vues recréées sont `WITH NO DATA`, déjà couvert par
   `onlyUnpopulated`).

## Laissé au constructeur

- Le découpage des routes API (`/api/gamme/...`) et des composants.
- La détection de la colonne ISIN (seuil de « majoritairement »), en réutilisant `lecture.ts`.
- Le texte exact des messages, dans le ton de Réglages.
- Comment la Recherche lit la gamme (route dédiée ou extension de `/api/screener/contracts`).
