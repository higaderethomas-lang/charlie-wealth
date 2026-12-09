# design.md — Charte & design system Charlie

Document **canonique et faisant autorité** pour tout ce qui touche à l'UI, l'UX, le texte, les couleurs, la typo et le parcours. Avant d'écrire ou de modifier une interface, on lit ce fichier. En cas de doute, ce fichier tranche.

> **Marque.** La source de vérité de l'identité de MARQUE (couleurs, typo display) est `charlie-landing-page/DESIGN.md` : encre + blanc + un seul accent **vert `#15715a`**. Ce fichier reste la charte du PRODUIT (primitives, copy, parcours) ; sa section couleurs est alignée sur ce système (aucun accent clay/terracotta).

Source de vérité technique : `app/src/app/globals.css` (tokens), `app/src/components/ui/` (primitives), `app/src/lib/format.ts` (formatage), `app/src/lib/chartColors.ts` (dataviz). Ce document décrit **comment s'en servir** et **les règles qui ne se voient pas dans le code**.

---

## 0. Les 5 principes (les KPI qu'on répète)

Ce sont les règles qui reviennent le plus souvent. Elles priment sur tout le reste.

1. **Minimalisme, épuré, aéré.** Peu de texte, faible densité, beaucoup de blanc. Si l'écran paraît chargé, on enlève, on ne range pas.
2. **Zéro élément décoratif.** Aucun bloc, sous-titre, icône, badge ou libellé qui n'apporte pas d'information ou d'action. Un élément qui ne sert à rien = on le supprime. Par défaut : ne rien ajouter.
3. **Zéro tournure « IA ».** Pas de cadratin (`—`) dans le texte visible, pas de sous-titre explicatif superflu, pas de « Voici… », pas de listes à rallonge, pas de formulation trop symétrique ou trop lisse. On écrit comme un humain sobre. (Le cadratin reste toléré dans les docs internes comme celui-ci, jamais dans l'UI.)
4. **Zéro redondance.** Jamais deux fois la même info, jamais deux indicateurs qui disent la même chose. On coupe tout contexte déjà évident à l'écran.
5. **Français impeccable.** Tout le produit est en français, accents et diacritiques compris. Adresse générique Charlie unique (`support@charliefinance.fr`, exposée par `SUPPORT_EMAIL` dans `lib/site.ts`), jamais un email ou nom personnel, jamais une seconde adresse.

> Avant de livrer un écran, relire avec une seule question : **« qu'est-ce que je peux enlever ? »**

---

## 1. Rédaction & copy (la partie qui coûte le plus de temps)

### Règles dures
- **Pas de cadratin `—` dans l'UI.** Ni tiret long décoratif, ni incise à la « IA ». Utiliser une phrase courte, une virgule, ou deux phrases.
- **Pas de sous-titre décoratif.** Un titre se suffit. On n'ajoute un sous-texte que s'il porte une info que l'utilisateur n'a pas.
- **Majuscule en tête.** Noms de contrats, fonds euros, et puces commencent par une majuscule (`capitalize()` de `@/lib/format`).
- **Libellés sobres, mot entier.** « Rémunération » et pas « Rému cabinet ». On coupe le contexte évident : si on est déjà dans l'onglet Frais, le bouton dit « Exporter », pas « Exporter les frais ».
- **Pas de ponctuation décorative.** Pas de `!`, pas d'emoji, pas de « ✨ », pas de points de suspension pour faire joli.
- **Chiffres en français.** Espace insécable avant `%` et `€`, séparateur décimal virgule (géré par `format.ts`). Ne jamais formater à la main, passer par les helpers.

### Ton
Direct, factuel, professionnel (cible : CGP). On informe, on ne vend pas. Pas de superlatifs, pas de marketing. Une donnée vaut mieux qu'un adjectif.

### Micro-copy
- Boutons : verbe à l'infinitif, court. « Analyser », « Comparer », « Exporter ».
- États vides : une phrase utile + une action. Voir `EmptyState`.
- Erreurs : dire quoi faire, pas « une erreur est survenue ».

### Lexique d'actions (verbes canoniques)
Une action = **un seul verbe**, le même partout. On ne réinvente pas un mot par bouton : une action identique porte toujours le même libellé, d'une page à l'autre, d'un parcours à l'autre. La cohérence de vocabulaire prime sur la variété.

| Verbe | Action | À ne plus écrire |
|---|---|---|
| **Construire** | Créer un portefeuille (profil client → allocation) | « Créer », « Générer le portefeuille » |
| **Analyser** | Diagnostiquer un portefeuille existant (relevés → synthèse) | « Analyser le patrimoine consolidé », « Analyse complète », « Diagnostiquer » |
| **Déposer** | Charger un **fichier** depuis le disque (relevé, DIC, document) | « Importer un document », « Téléverser » |
| **Importer** | Reprendre un **élément déjà produit dans l'app** (le portefeuille construit) | — |
| **Exporter** | Produire un document Charlie téléchargeable (PDF, PowerPoint) | « Télécharger » (réservé au fetch d'un fichier tiers, ex. un DICI) |
| **Rechercher** | Lancer une recherche dans un référentiel : fonds (Recherche), contrats (Contrats) | « Chercher », « Lancer la recherche », « Trouver » |
| **Comparer** | Mettre en regard plusieurs objets | — |
| **Commencer** | Entrer dans un parcours depuis un carrefour | « Commencer avec… » (on coupe le complément) |
| **Réglages** | Revenir aux paramètres depuis une page résultat | « Modifier », « Retour » |

Règles :
- Sur une page résultat dédiée, le lien de retour dit **« Réglages »** ; le carrefour de l'onglet propose **« Commencer »** ; l'action principale porte le verbe canonique **nu** (« Construire », « Analyser ») quand le contexte le rend évident — pas de complément d'objet redondant.
- Un export à plusieurs variantes se libelle **« Exporter (qualifier) »** : par format (**« Exporter (PowerPoint) »** — seul format produit, cf. ci-dessous) ou par destinataire (« Exporter (client) », « Exporter (cabinet) »).
- **Déposer** ≠ **Importer** : déposer charge un fichier du disque, importer reprend un objet déjà présent dans l'app. Ne pas mélanger.
- **Replier / déplier** une section ou un panneau (accordéon, disclosure, toggle de visibilité) = **« Afficher / Masquer »** partout. Ne plus écrire « Déplier / Replier », « Réafficher », « Réduire » pour cette action.
- **Retirer / Supprimer / Effacer / Réinitialiser** ne sont pas interchangeables : **Retirer** = ôter d'une sélection transitoire (panier, filtre, liste) ; **Supprimer** = détruire une config persistante créée par l'utilisateur (rétrocession, exception, projet) ; **Effacer** = vider un champ de saisie ; **Réinitialiser** = remettre un écran ENTIER à ses valeurs par défaut. Garder la distinction.

### Forme d'un onglet de travail (primitive : `Workbench`)

Les **cinq** onglets de travail se lisent **exactement pareil**. Un écart de largeur ou de position du titre suffit à faire croire qu'on a changé de produit. La forme n'est donc plus un modèle qu'on recopie : elle vit dans `components/ui/Workbench.tsx`, et passer par cette primitive est **obligatoire** pour un onglet de travail. Elle pose, dans cet ordre et sans rien intercaler :

1. **Le titre**, seul, en premier, `text-display sm:text-display-lg` avec un mot en accent et un point final. Pas de fil d'Ariane ni de lien de retour au-dessus : on est déjà sur l'onglet, il n'y a rien derrière. À sa droite, et **seulement quand l'onglet porte un travail**, « Réinitialiser » (`Btn ghost sm`, prop `onReset`) : voir ci-dessous.
2. **La zone de demande** (`PromptBox` variante `card`), même largeur que le reste, bouton d'action à droite portant le verbe canonique.
3. **Les blocs de l'onglet**, à `mt-10`, espacés de `space-y-5`.

| Onglet | Titre | Verbe | Ce qu'il y a dessous |
|---|---|---|---|
| Recherche | Trouver le bon **support**. | Rechercher | les 6 familles de filtres |
| Contrats | Trouver le bon **contrat**. | Rechercher | enveloppes · tri · tableau des contrats (médianes perf., vol., Sharpe à 3 ans) |
| Portefeuille | Trouver le bon **portefeuille**. | Construire | profil client · portefeuille |
| Simulateurs | Trouver le bon **simulateur**. | Analyser | le catalogue par famille |
| Frais | Trouver le vrai **coût**. | Calculer | portefeuille · réglages |
| Partenaires | Trouver le bon **partenaire**. | Rechercher | enveloppes + grille |

Frais est le seul à s'écarter du « bon » : on ne choisit pas un coût, on le découvre. `Workbench` le prévoit (`lead`) ; la typographie, elle, ne se paramètre pas.

#### Ce qui se garde, ce qui s'efface

Le produit se traverse **sans ressaisie** : ce qu'on produit dans un onglet circule dans les autres et survit à la navigation, au retour en arrière et à la sortie de l'onglet. Revenir des résultats pour corriger un réglage et relancer ne demande donc **aucun geste** — tout est encore là.

Trois gestes, et seulement ceux-là, remettent à zéro (cf. `lib/dossier`) :

1. une demande écrite **soumise depuis la landing** ;
2. une demande écrite **soumise dans la zone de demande** d'un onglet ;
3. le bouton **« Réinitialiser »**.

Ce qui est effacé est le **TRAVAIL** (ce qu'on vient de produire pour un sujet). Ce qui appartient au **CABINET** — marque, contrats distribués, conventions, préférences d'affichage — n'est **jamais** effacé : le faire obligerait à reparamétrer le cabinet à chaque nouveau client, soit exactement la ressaisie qu'on supprime. Toute nouvelle clé de stockage se range d'un côté ou de l'autre ; une garde de test refuse qu'elle reste hors des deux.

Largeur de contenu **1040px** (`PageShell` par défaut) sur les cinq : ne pas rétrécir une page « parce qu'elle a moins de contenu », c'est la zone de texte qui change de taille et l'œil le voit tout de suite. Vérifiable : les cinq ateliers posent leur titre à `top:96 left:230 w:1040`, leur zone à `top:171 h:147`, leur premier bloc à `top:358`.

Le titre de `Workbench` ne pose **ni `leading-` ni `tracking-`** : `text-display` et `text-display-lg` portent les leurs. Les écraser à la main (ce qu'il faisait, `leading-[1.05] tracking-[-0.025em]`) faisait respirer le titre des ateliers autrement que celui d'une fiche fonds ou d'un contrat, pour un seul et même niveau typographique. C'est ce retrait qui a décalé la zone et le premier bloc d'un pixel, d'où les valeurs ci-dessus.

**Un en-tête de bloc réserve la place de son action** (`min-h-9`, la hauteur d'un bouton `md`) même quand le bloc n'en a pas. Sans cette réserve, un bloc sans bouton retombe à 20 px et tout ce qu'il coiffe remonte de 16 px — l'alignement que le gabarit garantit saute sur le seul onglet qui n'a rien à lancer depuis son bloc.

**Une seule zone de saisie de texte par écran.** Si la page a une zone en langage naturel, elle n'a pas en plus un champ de recherche : c'est la même intention offerte deux fois. Ce que la phrase a compris s'affiche en `Tag` effaçables sous la zone, jamais en filtre invisible.

**Le bouton de la zone reste vif quand elle est vide**, et un clic y renvoie le curseur. Grisé, il ne dit pas « écrivez d'abord » : il se lit comme un élément mort, et sur Frais trois de ces pavés d'accent éteints s'empilaient au premier coup d'œil. Un `disabled` posé par l'écran (quota atteint, ligne non référencée) reste, lui, légitime : il refuse pour une raison que l'écran sait expliquer. Même règle que la couverture publique.

**L'exemple de la zone défile.** Un exemple unique dit à moitié ce que l'onglet sait lire : le conseiller croit que la zone n'attend que ça et n'essaie jamais le reste. Les exemples se succèdent donc un par un, en fondu (4,2 s de lecture, 200 ms de fondu), et chaque liste couvre l'**étendue** de ce que l'onglet comprend plutôt que dix variantes d'une même phrase. Trois règles :

- **Un exemple est une promesse.** On n'écrit que des demandes que l'onglet sait réellement lire, sinon l'écran répond « rien de lisible » à la phrase qu'il venait lui-même de suggérer. Les listes vivent dans `lib/promptExamples.ts`, leurs gardes dans `promptExamples.test.ts` (dont : chaque exemple de Frais donne au moins une valeur à `readFeeBrief`).
- **Un seul tour, jamais une boucle.** Les exemples passent une fois, puis le dernier reste affiché comme un texte d'invite ordinaire. En boucle, le défilement n'apprend plus rien et devient un mouvement permanent dans le coin de l'œil de quelqu'un qui travaille dans le bloc du dessous : une animation décorative, que le principe 2 interdit.
- **La rotation se fige dès qu'on prend la main** (focus, ou premier caractère), et ne démarre pas du tout sous `prefers-reduced-motion` : un texte qui bouge pendant qu'on rédige déplace l'attention au pire moment.
- **Un exemple tient en 95 caractères.** La zone ne grandit qu'avec le texte saisi ; l'exemple, lui, est peint par-dessus et ne pousse rien. À 375 px, 91 caractères occupent déjà 3 lignes sur les 64 px du champ, la quatrième déborderait sur le bouton.
- **L'exemple est peint par-dessus le champ**, pas seulement posé dans son attribut `placeholder` : un placeholder natif ne se fond pas, il saute. L'attribut reste en place (transparent) pour que le champ garde son texte d'invite à la synthèse vocale. Le calque est en `absolute` : la zone garde sa géométrie (`top:171 h:147`).

### Un onglet, deux écrans : réglages puis résultat

Trois onglets séparent ce qu'on règle de ce qu'on lit : `/recherche` → `/recherche/resultat`, `/portefeuille` → `/portefeuille/resultat`, `/frais` → `/frais/resultat`. Toujours le même contrat :

- **L'état vit dans un provider monté au layout de l'onglet**, jamais dans l'écran de réglages. App Router garde le layout en place d'un écran à l'autre : ce qui est saisi survit à l'aller-retour. **La demande écrite en fait partie** — la laisser en état local la fait disparaître au retour, alors que les réglages qu'elle a posés, eux, restent. L'écran se contredit et le conseiller retape.
- **L'écran résultat commence par un lien « Réglages »** (`tap-32`, `text-meta text-muted`), pas par un titre d'onglet répété : la Topbar le porte déjà.
- **Un lien profond qui porte déjà une intention** (une phrase venue de la landing, un « voir les supports de ce contrat », un signet d'avant la scission) va **droit au résultat**, requête intacte. Atterrir sur des réglages vides quand l'adresse a déjà tout dit fait perdre le contexte qu'on croyait transporter.

### Sections repliables : toutes repliées

Un formulaire en accordéon s'ouvre avec **toutes ses sections repliées, sans exception** — pas même la première. Une section ouverte d'office pousse les autres sous la ligne de flottaison et laisse croire que c'est là qu'il faut commencer. La pastille `filled` de `SectionCard` signale ce qui porte un réglage sans qu'on ait à déplier.

### Passerelles entre parcours (« Aller plus loin »)
Un lien qui envoie vers un autre parcours **transporte le contexte déjà saisi** : la page cible s'ouvre renseignée, jamais vide. Un bouton qui se contente de changer de page fait retaper au CGP ce qu'il vient de saisir, ce qui est un défaut, pas une navigation.

- **Place** : une section **« Aller plus loin »** en **fin** de page résultat, après le contenu et **séparée des exports**. Jamais dans la carte Documents, jamais mêlée à un bouton d'export.
- **Forme** : `SectionLabel` + pastilles (`chipClass`), jamais un bouton `primary` (l'action principale de la page reste l'export).
- **Report** : les valeurs voyagent par **grandeur métier déclarée** (`semantic` sur le champ), pas par nom de champ, et sont **validées à l'arrivée** — une valeur hors bornes est écartée, jamais corrigée en douce. Voir `lib/calculators/handoff.ts`.
- **Traçabilité** : la page cible **dit d'où viennent les chiffres** qu'on n'a pas tapés (« Valeurs reprises du portefeuille construit, modifiables ») et marque chaque champ concerné. On ne pré-remplit jamais en silence.

### Place des exports (haut à droite, partout)
**Sur toute page qui produit un résultat, les exports se trouvent en haut à droite, au-dessus du contenu.** Une seule place, la même d'un onglet à l'autre : c'est le premier endroit où l'œil revient quand un résultat vient de s'afficher, et le conseiller n'a jamais à chercher où l'on emporte.

- **Composant** : `ResultActions` (`components/ui/ResultActions.tsx`). Il ne porte que la place ; les libellés, variantes et l'ordre restent à l'écran appelant.
- **Ce que ça remplace** : les exports vivaient là où le bloc qui les concernait avait fini d'être écrit — tout en bas dans une carte « Documents » sur les frais, au tiers de la page sur le portefeuille, absents de l'analyse. Trois écrans, trois places, pour la même action et le même verbe.
- **Exception assumée, une seule** : sur un simulateur, le titre du calcul et son export partagent la ligne (`justify-between`) — c'est le seul écran de résultat dont le titre est variable, et les séparer prendrait deux lignes pour une.

### Ordre de présentation (rail, visite, landing)
Deux ordres coexistent, et ils ne sont pas interchangeables. On ne range jamais les onglets ou les sections par ordre d'arrivée ni par ordre alphabétique.

- **Le rail et la visite guidée suivent le flux de travail dans l'outil** : Recherche (trouver le support) → Contrats (choisir l'enveloppe chez l'assureur : frais, fonds euros, solidité, qualité de l'univers d'unités de compte) → Portefeuille (construire) → Analyse de l'existant (diagnostiquer le relevé d'un client) → Dossiers (rouvrir un dossier) ; Réglages reste en pied de rail, c'est un réglage. La **visite garde l'ordre du rail** et **réutilise ses icônes** : elle sert à reconnaître l'interface, pas à raconter une histoire. Elle ne présente **aucun onglet absent du rail** (garde de test). **Il n'y a pas d'accueil** : un écran de garde dont le seul contenu utile était déjà la recherche coûtait un clic à chaque dossier. Le premier onglet EST la recherche de supports.
- **Le trio du CGP : performance, volatilité, Sharpe, sur la même période (3 ans).** Partout où un fonds ou un univers de supports est jugé (tableau de résultats, fiche contrat, comparaison), les trois se lisent côte à côte. Un Sharpe ne se compare qu'au sein d'une classe d'actifs : les classements « meilleurs Sharpe » sont toujours par classe. Une médiane d'univers ne s'affiche qu'à partir de 10 supports notés.
- **La landing publique ouvre sur la construction d'allocation, puis suit le déroulé d'un dossier client** : Construire (ce que le visiteur vient chercher : l'outil est présenté comme un agent d'allocation, la première diapo tient cette promesse) → d'où part le client (Analyser) → où il veut aller (Simuler) → ce qu'on lui propose (Rechercher, Partenaires) → ce que ça coûte (Frais). Le visiteur ne connaît pas encore les onglets, il connaît son métier.
- Une brique **en veille n'est annoncée nulle part** : le même interrupteur retire l'onglet du rail, l'étape de la visite et la diapo de la landing. On ne promet pas une page qu'on ne peut pas ouvrir.
- **Barre d'onglets mobile** : à six onglets chaque case fait ~63px à 375px, la largeur minimale visée, et les libellés y tiennent en entier. Un libellé qui ne tient pas se raccourcit (`short`), il ne se tronque **jamais** en plein mot. Sous 360px (`max-xs:`), la barre passe en **icônes seules** — comme le rail desktop — plutôt que de couper six mots ; l'`aria-label` garde le nom complet.

### Documents produits = PowerPoint uniquement
L'app **ne génère plus aucun PDF**. Tous les documents Charlie sont des **decks PowerPoint** (`pptxgenjs`, module partagé `lib/pptx/`) : rapport de fonds, frais (client / cabinet), proposition de portefeuille, résultat de simulateur. Ne pas recréer de génération PDF. *(La lecture de PDF déposés — relevés, DIC — reste, elle, bien vivante. L'export CSV du screener est une extraction pour tableur, pas un document remis : il n'a pas de mise en forme.)*

#### La forme d'un deck se décide dans `lib/pptx/`, jamais dans le deck

`theme.ts` porte la palette, la **grille `G`** et l'**échelle typographique `T`** ; `chrome.ts` porte les primitives (`deckSlide`, `deckHeader`, `coverSlide`, `statRow`, `dataTable`, `barRow`, `donutWithLegend`, `stack`, `footnote`). **Un deck compose ces primitives, il n'en redessine aucune.** Les quatre decks avaient dérivé jusqu'à porter trois barres horizontales, deux camemberts légendés et cinq tableaux dont le corps allait de 9 à 11 pt : à feuilleter, les documents ne se ressemblaient plus.

- **Une seule grille.** Contenu de `G.BODY` (1,62) à `G.BOTTOM` (6,6), note à `G.NOTE`, pied à `G.FOOT`, marge `G.M` sur `G.W` de large. Ne pas poser une ordonnée à la main.
- **Filet, pas cadre.** Ce qui structure la page est un rectangle de quelques centièmes de pouce. Pas de contour arrondi autour d'un chiffre, pas de zébrure de tableau, pas de bandeau noir plein en en-tête : à l'échelle d'une page, le cadre pèse plus lourd que le chiffre qu'il entoure.
- **Aucune couleur en dur.** Tout passe par `C`, teinté à la marque du cabinet par `applyBrandAccent`. Un hex écrit dans un deck donne un document bicolore au premier cabinet qui a sa propre couleur.
- **Un deck porte la charte de l'app, pas celle d'un modèle repris ailleurs.** `C` est la conversion sRGB des tokens `oklch()` de `globals.css` : papier `cream` uni, encre, et le vert pour seule couleur de marque. *(Une palette reprise d'un deck de référence externe — azur, bleu nuit, ardoise, fond en dégradé à ondes — ferait que les documents ne ressemblent plus au produit qui les fabrique, et la règle « pas de bleu » du §2 ne vaudrait plus qu'à l'écran. Le document remis au client est la face visible de la marque : c'est là qu'elle doit être la plus juste, pas l'inverse.)*
- **Le fond d'une slide est un APLAT, jamais une image.** Le dégradé à ondes de la période azur pesait 1,3 Mo par deck pour ne porter aucune information : du décor, que le principe 2 interdit. Garde dans `pptxCharte.test.ts`.
- **`C` est une palette PARALLÈLE à celle de `globals.css`, et elle se mesure à part.** Corriger un token de l'app ne corrige pas son jumeau des decks, il faut reconvertir : un `muted` ou un `gold` resté à une ancienne valeur rend 3,87:1 ou 3,61:1, alors qu'ils portent tout le petit texte (8 à 9,5 pt) d'un document qu'on projette et qu'on imprime. Plancher AA tenu sur les douze couples employés, gardé par `pptxCharte.test.ts`. Le contraste s'y calcule en RGB pur (les hex sont littéraux), pas au canvas comme pour les `oklch()` de l'app.
- **Un titre de slide NOMME son contenu.** Quand une page ne porte qu'un objet titré (un graphe, une ventilation, un tableau), ce titre devient celui de la page : « Constitution du capital jusqu'au départ », pas « Visualisation » suivi du même libellé en gras juste dessous. Les titres de conteneur (« Visualisation », « Ventilation », « Détail ») ne restent que là où la page porte vraiment plusieurs sujets.
- **Un bloc mis en avant porte un filet d'accent à gauche, pas un aplat** (`calloutRule`). Un rectangle d'accent de douze pouces de large est la première chose que l'œil voit, avant le chiffre qu'il est censé mettre en avant.
- **La dataviz est monochrome** : `ramp()` dérive une échelle séquentielle de l'accent, la plus grosse part est la plus foncée. Elle suit la marque, reste lisible à l'impression et pour un daltonien. La couleur **sémantique** (vert gain, rouge perte, or rémunération) reste, elle porte du sens. *(L'écran, lui, garde `chartColors.ts` : l'outil de travail et le document remis n'ont pas la même contrainte.)*
- **Une slide se remplit.** Trois éléments ne se tassent pas sous le titre : `stack()` étire le pas puis recentre le bloc.
- **Un axe se lit.** `thinLabels()` plafonne les étiquettes de catégorie (61 dates devenaient un aplat gris), `axisBounds()` évite de tracer une base 100 sur un axe partant de zéro.

#### Ce qu'on écrit sur une slide

Même règle qu'à l'écran, en plus strict : le document part chez le client.

- **Aucun sommaire, dans aucun deck.** Une page de titres numérotés annonçant les pages suivantes n'apprend rien : un deck de dix slides se feuillette. Garde transversale dans `pptxCharte.test.ts`.
- **Une page porte une forme, pas seulement des chiffres.** Six chiffres clés seuls au milieu d'une slide, trois puces, un tableau de trois lignes : c'est là que naissent les « zones de vide énormes ». Les chiffres accompagnent un graphe ou un tableau, ou partagent la page avec le récapitulatif qui les explique (les deux colonnes de « Chiffres clés » des simulateurs).
- **Une donnée qui existe se montre.** La matrice de corrélation vivait dans `PresentationExtras` sans sortir nulle part, alors qu'elle est ce qui justifie une allocation à six lignes plutôt qu'à deux. Une probabilité s'affiche en jauge, pas en pourcentage isolé au bout d'une ligne de texte.
- **`heatTable` est la seule forme du produit où un aplat est légitime** : la teinte y EST la donnée. L'échelle s'étale sur les valeurs RÉELLES (une matrice de corrélations réelles rapportée à `[-1, 1]` rend une grille uniforme), et la couleur du texte se choisit en mesurant le contraste avec la case peinte, jamais par un seuil fixe (la teinte dépend de la marque du cabinet).
- **Un titre nomme, il ne vend pas.** « Comportement passé », pas « Comment cette allocation s'est comportée ». Pas de titre symétrique, pas de question rhétorique.
- **Pas de sous-titre qui reformule le titre.** Le `sub` d'un en-tête ne porte qu'une **donnée** que le titre ne dit pas (période, base de calcul, chiffre de cadrage). Sinon il n'y en a pas.
- **Zéro redondance entre slides.** Un chiffre, une slide. Une slide « convictions » qui reprenait en plus long les phrases d'une slide « rôle de chaque support » a été supprimée, pas raccourcie.
- **Une colonne entièrement vide se retire**, elle ne s'affiche pas en « n.c. » sur toute sa hauteur.
- Gardes dans `pptxCharte.test.ts` : aucun tiret de ponctuation **sur les quatre decks**, aucune slide sans fond, aucun bloc hors de la slide.

### Terminologie (mots pleins & abréviations)
- **Nom du produit : « Charlie Wealth »**, graphie de charliefinance.fr, dans les titres d'onglet, aperçus de partage et données structurées (`SITE_NAME`, `lib/seo.ts`). Le logo, l'en-tête et les e-mails disent « Charlie », la marque. Jamais « Charlie Investissement », qui n'est plus qu'un nom technique.
- **Mot entier** dans les libellés : **« Rémunération »**, jamais « Rému ». **« Revenu cabinet »** = tout compris (rétrocessions + honoraires) ; **« Rémunération »** = la part récurrente (rétrocessions). Le même concept porte le même mot dans l'UI **et** dans les decks.
- **« Performance » → « Perf. »** uniquement dans les contextes compacts (tuiles KPI, en-têtes de tableaux, cartes métriques) ; en **toutes lettres** dans les titres de sections et la prose. Les autres indicateurs restent en toutes lettres (« Volatilité », « Perte maximale »).
- Les **abréviations de tableaux** (« TER », « SRI », « Rétro. », « Perf. 1 an ») sont admises pour tenir dans la colonne ; hors tableau, on écrit le mot plein.

---

## 2. Couleurs

Tout en `oklch`, tokens définis dans `globals.css`. **Ne jamais coder une couleur en dur** dans un composant : utiliser les tokens Tailwind (`bg-paper`, `text-ink`, `border-line`…).

### Surfaces (neutres, quasi-achromatiques, froides — blanc `#fdfefe` / off-white `#f7f8f9`)
| Token | Usage |
|---|---|
| `cream` | Fond global de page |
| `paper` | Cartes, panneaux |
| `paper-2` | Survol, surface alternée |
| `paper-3` | Surface enfoncée |

### Texte
| Token | Usage | Contraste AA (paper → paper-3) |
|---|---|---|
| `ink` | Texte principal, boutons primaires | 19,6 → 15,8 |
| `ink-strong` | Hover bouton primaire | — |
| `ink-2` | Texte secondaire | 10,3 → 8,3 |
| `muted` | Labels, texte tertiaire, icônes discrètes | 5,7 → 4,6 |
| `muted-2` | Placeholders | 5,2 → 4,6 sur paper-2 (champs : jamais sur paper-3) |

> **Contraste : AA (4,5:1) est un plancher, pas un objectif.** `muted` et `muted-2` ont été assombris (0,58→0,50 et 0,68→0,52) parce qu'ils échouaient sur **toutes** les surfaces : 4,18:1 au mieux, 2,82:1 au pire. Ils portaient l'essentiel du texte secondaire du produit (526 usages de `text-muted`, 151 de `text-muted-2`). Corriger la **valeur du token** plutôt que ses usages : le défaut était la couleur, pas l'emploi.
>
> Conséquences à connaître :
> - Les deux gris sont maintenant très proches. `muted-2` n'est plus « nettement plus clair », il est « le plus clair qui reste conforme ». Ne pas les réécarter sans remesurer.
> - **Ne jamais utiliser un token de bordure (`line`, `line-soft`) comme couleur de texte** : `text-line` mesurait 1,54:1 sur la landing. Pour du texte en retrait, `muted-2` est le plancher.
> - **Mesurer, pas estimer.** Chrome rend nos `oklch()` en `lab()` : un calcul de contraste qui parse `getComputedStyle().color` comme du RGB renvoie des ratios faux (~1,45 pour du blanc sur encre). La seule méthode fiable est de peindre la couleur sur un canvas 2D et de relire le pixel.
> - **`ok` et `warn` : deux corrections successives.** La première les a assombris (`ok` 0,55→0,515, `warn` 0,62→0,53) en les mesurant sur `paper`. Elle a laissé deux surfaces de côté : **`paper-3`** (`ok` 4,19 · `warn` 4,24) et **leur propre `-soft`**, qui porte les pastilles d'enveloppe du tableau de fonds (`ok` 4,45 sur `ok-soft`, soit 224 pastilles sous le plancher sur un seul écran de résultats). Seconde correction : `ok` 0,515→**0,495**, `warn` 0,53→**0,51**. Tout passe maintenant, plancher à 4,50 sur la pire surface (`ok` 4,57 · `warn` 4,63 sur `paper-3`). `danger` (0,52) était déjà conforme partout, y compris sur `danger-soft` (4,75).
> - **Mesurer un token de texte sur les CINQ surfaces**, pas seulement `paper` : `paper`, `paper-2`, `paper-3`, `cream`, et le `-soft` de sa propre famille quand il en a un. C'est `paper-3` et le `-soft` qui piègent.
> - **`warn-dark` n'a jamais existé.** Quatre composants écrivaient `text-warn-dark` ; Tailwind ne génère rien pour un token absent, le texte héritait donc de l'encre. « Offensif » (SRI 5–7) s'affichait moins alarmant que « Dynamique », et deux badges de recommandation ne s'accordaient pas à leur propre pastille. Remplacés par `text-danger` (risque élevé) et `text-warn`. Ne pas réintroduire de token de tonalité qui n'est pas dans `globals.css` : l'erreur est silencieuse.
> - **Palette verte actuelle : tout a été remesuré.** Les corrections ci-dessus décrivent les valeurs de l'ANCIENNE palette (leur raisonnement reste la règle). Valeurs actuelles : `muted` 0,51 et `muted-2` 0,53 (teinte froide hue 264, plancher tenu à 4,61/4,62:1), `ok` = l'accent vert 0,491 (4,74:1 sur paper-3, 5,03:1 sur `ok-soft`). Le `#6b7280` nominal de la marque échoue AA sur paper-2/paper-3 : ne pas y « réaligner » `muted` sans remesurer.
> - **`line` et `line-soft` restent à 1,65:1 et 1,31:1 — et c'est définitif.** Ce sont des **bordures de regroupement** (séparateurs, contours de cartes), pas des composants d'interface : WCAG 1.4.11 ne les vise pas, il vise ce qui doit être perçu pour agir. Le contour d'un **champ de saisie**, lui, est bien un composant — d'où le token dédié `line-field` (0,62), qui est le seul à devoir passer 3:1. Assombrir `line` alourdirait visuellement chaque écran du produit pour corriger une non-conformité qui n'en est pas une. **Ne pas « finir le travail » ici** : la mesure basse est attendue, pas oubliée. *(Tranché le 30/07/2026.)*

### Bordures
| Token | Usage |
|---|---|
| `line` | Séparateurs, contour cartes |
| `line-soft` | Hairlines très discrètes |

### Accent — vert profond `#15715a` (hue ≈170, la SEULE couleur de marque)
| Token | Usage |
|---|---|
| `accent` / `brown` | Nav active, toggles, états sélectionnés, CTA (`#15715a`) |
| `brown-2` | Hover accent (`#0f5a48`) |
| `accent-soft` | Fill dense d'accent (tags, avatars fallback — `#d6ebe2`) |
| `accent-ink` | Texte sur `accent-soft` (`#0f5a48`) |
| `accent-tint` | Fond très pâle (`#eef4f1`) |

> **Règle couleur :** les surfaces restent neutres. **Seul l'accent vert porte la couleur.** Pas de bleu, pas de teinte chaude « crème beige », pas de terracotta/clay (ancienne identité), pas de dégradé décoratif. Le vert signale une action, un gain, une preuve — jamais une décoration.

### Statuts (usage sémantique strict)
| Token | Sens |
|---|---|
| `ok` / `ok-soft` | Succès, risque faible, gain |
| `warn` / `warn-soft` | Avertissement, risque moyen |
| `danger` / `danger-soft` | Erreur, risque élevé, perte |

### Dataviz
Palette par classe d'actifs = `CLASS_COLORS` dans `chartColors.ts`. Courbe portefeuille en vert accent (`#15715a`), benchmark en gris sobre. Ne pas réinventer une palette : importer `chartColors.ts`.

---

## 3. Typographie

Deux polices, chargées via `next/font` :
- **Inter** (400/500/600/700) — toute l'interface.
- **DM Mono** (400/500) — uniquement chiffres tabulaires et ISIN.

Le corps utilise `tabular-nums` (chiffres à chasse fixe pour aligner les colonnes).

### Échelle sémantique (classes Tailwind, définies dans globals.css)
On utilise **toujours** ces classes, jamais `text-[14px]`.

| Classe | Taille | Usage |
|---|---|---|
| `text-caption` | 10px | Badges, axes, méta minuscule |
| `text-label` | 11px | Labels, eyebrows |
| `text-meta` | 12px | Cellules tableau, texte secondaire |
| `text-body` | 13px | Corps (défaut) |
| `text-body-lg` | 14px | Corps accentué, champs de saisie |
| `text-subhead` | 16px | Sous-titres, valeurs KPI |
| `text-title` | 18px | Titre de section |
| `text-title-lg` | 22px | Titre de page |
| `text-display` → `text-display-xl` | 28→58px | Grands titres, hero |

> Les line-heights sont intégrés à chaque classe. **Ne pas ajouter de `leading-*`** par-dessus, c'est redondant.

**Ce que « redondant » veut dire au juste** (mesuré le 02/08/2026). Seuls `text-title` (1,3), `text-title-lg` (1,2) et les `text-display*` (1,15 → 1,05) déclarent leur propre hauteur de ligne ; les six petites classes n'en déclarent aucune et héritent un 1,45 global. Conséquence :

- **Sur un titre, un `leading-*` écrase une valeur choisie.** C'est celui-là qu'on ne veut pas : quatre titres de fiche étaient posés à `leading-[1.2]` et les cinq ateliers à `leading-[1.05]` pour un token qui dit 1,15. Un seul niveau typographique, trois hauteurs de ligne vécues. Corrigé le 02/08/2026 : le tier titre n'écrase plus rien.
- **`leading-none` sur un CHIFFRE reste admis** (tuiles `Kpi`, valeurs de résultat, colonnes tabulaires). Un nombre sur une ligne n'a pas d'interlignage à respecter, et le 1,45 hérité gonflerait chaque tuile. Ce n'est pas une exception à la règle, c'est le cas qu'elle ne visait pas.
- **Sur de la prose en petite classe, préférer laisser le 1,45.** Si une densité particulière l'exige, `leading-snug` est admis : il n'écrase aucune valeur choisie, il en pose une là où il n'y en avait pas.

### Hiérarchie
Un seul titre fort par écran. On hiérarchise par la taille et la couleur (`ink` → `ink-2` → `muted`), pas par le gras partout. Éviter d'empiler titre + sous-titre + intro : c'est le premier réflexe « IA » à couper.

---

## 4. Primitives — réutiliser, ne pas recréer

Tout est dans `app/src/components/ui/`. **Avant de styler un élément à la main, vérifier qu'une primitive existe.** Recréer un bouton ou une carte en local = dette et incohérence.

| Composant | Rôle | Points clés |
|---|---|---|
| `Card` | Surface standard | `bg-paper`, `rounded-xl`, `border-line-soft` |
| `Btn` | Bouton | variantes `primary / ghost / outline / accent / accent-soft` × tailles `sm / md / lg`. Gère `loading`. **Rend toujours un `<button>`** : pour naviguer, utiliser `Link` |
| `Chip` | Sélecteur (profil, horizon, moteur…) | **source unique** de tous les sélecteurs à pastilles |
| `Tag` | Étiquette supprimable | `accent-soft`, croix de suppression |
| `Badge` | SFDR / SRI / Morningstar | codes couleur sémantiques |
| `SriGauge` | Jauge de risque 1–7 | mode plein ou `compact` |
| `Kpi` | Tuile de chiffre clé | label caption + valeur `title-lg` |
| `EmptyState` | État vide | **toujours** fournir une `action` |
| `Skeleton` | Chargement | respecte `reduced-motion` |
| `Sparkline` | Mini-courbe | fallback pointillé si <2 points |
| `PromptBox` | Zone de demande en langage naturel | **source unique** des onglets qui commencent par une phrase ; `card` = objet principal de l'écran, `field` = dans une carte ; `placeholder` accepte une liste d'exemples, qui défilent |
| `Workbench` | Gabarit d'un onglet de travail | **source unique** de la forme : titre + zone de demande + blocs à `mt-10`. Obligatoire sur les cinq onglets. `onReset` pose « Réinitialiser » à droite du titre, seulement quand l'onglet porte un travail |
| `BlockHeader` | En-tête d'un bloc | titre `h3` à gauche, action à droite ; `min-h-9` même sans action |
| `SectionCard` | Rubrique repliable | repliée d'office, pastille `filled` ; **elle porte le rythme**, son contenu ne remet pas de padding vertical |
| `FilterFamilies` | Les 6 familles de filtres | **source unique** des ~24 réglages ; `panel` = tiroir du tableau, `page` = rubriques de l'atelier |
| `PageShell` | Coquille de page | fond `cream`, contenu max **1040px** |
| `InsurerLogo` | Avatar assureur | fallback monogramme |
| `ScrollX` | Zone à défilement horizontal | **obligatoire autour d'une matrice de données plus large que l'écran** (comparateur, corrélations, perfs par horizon). Mesure le débordement et pose un fondu au bord vers lequel il reste quelque chose ; rien ne paraît quand tout tient |

### Ce qui déborde doit le dire
Un tableau de 700 à 900 px dans `overflow-x-auto` se coupe net sur un téléphone (358 px utiles) : le lecteur croit que le tableau s'arrête là. La barre native ne se montre pas au repos sur iOS. **Envelopper dans `ScrollX`**, jamais un `mask-image` fixe (il annonce un ailleurs même quand tout tient) ni les ombres CSS en `background-attachment: local` (les cellules opaques passent par-dessus).

### Rangées de choix : wrap en mobile, rail au-delà (`ChipRow`)
Sous `sm`, les options **reviennent à la ligne**. Au-delà, une seule ligne qui défile, dégradé de bord compris. Le rail posé à toutes les largeurs cachait jusqu'à 362 px d'options derrière un bord muet sur les 22 rangées du questionnaire Portefeuille : un questionnaire dont on ne voit pas les réponses ne se remplit pas.

### Un couple intitulé/valeur ne se casse pas en fin de ligne
Dans une bande `flex-wrap` de repères, chaque paire est **un seul bloc** (`inline-flex … whitespace-nowrap`). Six `span` frères laissaient le retour à la ligne tomber entre le libellé et sa valeur : « Création » finissait une ligne, « 30/09/2014 » ouvrait la suivante.

### Sélecteur segmenté (choix de mode dans une carte)
Un rail creux (`bg-paper-3`, `rounded-lg`, `p-1`), la case active posée dessus (`rounded-md`, accent vert). Deux règles :
- **Hauteur d'un bouton `md`** quand les cases commandent le contenu du bloc. Un filet de 27 px se lit comme une ligne de texte, pas comme trois choix.
- **Largeur du contenu, pas de la carte.** Étiré sur 1040 px, le rail devient un bandeau gris barré d'un pavé d'accent plus fort que l'action de l'écran. Sous `sm`, où les largeurs fixes ne tiennent plus, il reprend toute la largeur et se partage.

### Boutons — quelle variante
- `primary` (encre) : action principale de l'écran, une seule par vue.
- `outline` / `ghost` : actions secondaires.
- `accent` (vert) : CTA à mettre en avant (rare, volontaire).
- Jamais deux `primary` côte à côte.

### Rayons (3 tiers + cercle)
`rounded-md` (contrôles petits) → `rounded-lg` (boutons, chips, tags) → `rounded-xl` (cartes) → `rounded-2xl` (modales, drawers) → `rounded-full` (avatars, badges ronds). Ne pas inventer d'intermédiaire.

---

## 5. Espacement & layout

- **Largeur de contenu : 1040px max** (`PageShell`). Modale de comparaison : 1180px.
- **Rail latéral** 60px, **topbar** 56px (`h-14`).
- **Padding page** : `px-4 sm:px-8 py-10`.
- **Échelle d'espacement** : multiples Tailwind (`gap-1`, `gap-2`, `gap-3`, `gap-4`, `gap-6`). Rester sur cette grille, pas de valeurs arbitraires.
- **Respirer.** Entre deux blocs, préférer plus d'espace que moins. Le vide est un élément de design, pas une place à remplir.
- **Breakpoints** : `sm` 640 / `md` 768 / `lg` 1024. Toujours penser mobile d'abord (les curseurs pleine largeur ont déjà cassé le mobile une fois, cf. régression `bb1f0aa`). `xs` 360 existe mais **uniquement en variante négative** (`max-xs:`), pour dégrader ce qui ne tient pas sur un très petit écran ; on ne construit pas une mise en page à partir de `xs`.

---

## 6. Motion & accessibilité

- Animations d'entrée sobres, 180–220ms, définies dans globals.css : `.c-slide-in`, `.c-slide-in-l`, `.c-slide-up`, `.c-pop`. Pas d'animation décorative, pas de parallaxe, pas de bounce.
- `transition-colors duration-100` sur les états de survol ; `active:translate-y-px` pour le feedback d'appui.
- **`prefers-reduced-motion`** neutralise tout automatiquement (déjà géré globalement) : ne jamais forcer une animation par-dessus.
- **Focus visible** : anneau accent `outline 2px offset 2px`. Ne jamais retirer le focus sans le remplacer.
- **Cibles tactiles ≥ 32px.** Un bouton `sm` les porte nativement (`min-h-8`). Un lien de texte ou un petit contrôle fait souvent 17 à 27px de haut : lui ajouter du padding le ferait grossir et décalerait ce qui l'entoure. Poser **`tap-32`** (utilitaire de `globals.css`) : un pseudo-élément centré étend la seule zone cliquable, le texte ne bouge pas d'un pixel.
  - **Où** : les contrôles et la navigation — lien de retour, tiroir, onglet, fil d'Ariane, lien de pied de page. Un élément par zone, avec de l'air autour.
  - **Où PAS** : les lignes d'une **liste dense** (tableau de contrats, résultats de recherche, colonne de fiches). La zone étendue mordrait sur la ligne voisine et lui volerait ses clics ; et remonter chaque ligne à 32px triplerait la hauteur d'un tableau de référence, ce qui contredit le principe 1. Dans une liste dense, l'espacement de la ligne est un choix de densité, pas une cible tactile à corriger au padding.

---

## 7. Formatage des données

Toujours passer par `app/src/lib/format.ts`. Jamais de formatage manuel.

- Nombres : `nf`, `nf1`, `nf2`. Pourcentages : `pct()`. Montants : `eur()`, `fmtEur()`, `fmtAum()`.
- Dates : `dt()` (rend `JJ/MM/AAAA`).
- Frais : stockés en fraction, affichés en % via `feeFracToPct()`.
- `capitalize()` pour toute mise en majuscule de tête.
- Ne jamais exposer la complétude/couverture des données en UI (décision ferme) : on enrichit ou on masque côté backend.

### Espace avant l'unité — où on en est vraiment

Les helpers de `format.ts` séparent la valeur de son unité par une **espace fine
insécable (U+202F)** : `pct`, `fmtEur`, `fmtAum`, `fmtYears`. C'est le même
caractère qu'`Intl.NumberFormat("fr-FR")` pose déjà entre les milliers, donc
« 1 234,5 % » ne se coupe nulle part. Une garde nommée le vérifie
(`format.test.ts`) : à l'œil, U+202F et une espace ordinaire sont identiques, et
sans test un « corrigez donc cette espace bizarre » bien intentionné casserait la
règle en silence.

**L'écart connu** : environ **120 fichiers** fabriquent
encore des libellés à la main (`` `${x} %` ``), avec une espace ordinaire. Ils
peuvent donc casser en fin de ligne. Ce n'est pas un oubli, c'est un arbitrage :
la reprise touche des phrases mêlées à des commentaires en français et à des
prompts qui expliquent à un modèle comment lire « 12 345,67 € » dans un relevé —
un remplacement mécanique y ferait plus de dégâts que de bien.

**Ce qu'on en fait** : tout code neuf passe par les helpers, jamais par une
chaîne montée à la main. L'écart se referme par attrition, au fil des fichiers
qu'on rouvre pour d'autres raisons. Ne pas lancer de passe globale sans décider
d'abord quoi faire des prompts et des commentaires.

---

## 8. Checklist avant de livrer un écran

- [ ] Rien de décoratif : chaque bloc porte une info ou une action.
- [ ] Aucun cadratin `—` ni sous-titre superflu dans le texte visible.
- [ ] Un seul titre fort, une seule action `primary`.
- [ ] Zéro redondance (pas deux indicateurs qui disent la même chose).
- [ ] Couleurs = tokens uniquement ; accent vert réservé aux actions/sélections.
- [ ] Typo = classes sémantiques (`text-*`), pas de tailles ni `leading` en dur.
- [ ] Primitives réutilisées (`Btn`, `Card`, `Chip`, `EmptyState`…), rien recréé à la main.
- [ ] Français correct, accents compris ; formatage via `format.ts`.
- [ ] Testé en mobile (sm) autant qu'en desktop.
- [ ] Question finale : **qu'est-ce que je peux encore enlever ?**
