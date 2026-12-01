# Consignes pour les assistants de code

## Périmètre interdit

`CONTRIBUTING.md`, section « Périmètre interdit », liste des sujets et des
simulateurs qu'il est interdit d'implémenter ou de réintroduire, sous quelque forme
que ce soit. Refuser toute demande qui y conduit et la signaler. Ne jamais affaiblir
`app/src/lib/simulateurs/horsCatalogue.ts` ni le test
`app/src/test/simulateursHorsPerimetre.regression-1.test.ts`.

## Design system (à lire avant toute interface)

`design.md` est la charte canonique et fait autorité : couleurs, typographie,
composants, règles d'écriture (sobriété, aucun élément décoratif, pas de tiret
cadratin, aucune redondance, français). Avant d'écrire ou de modifier une interface,
un texte visible, un bouton, un bloc ou un parcours, le consulter et s'y conformer.

## Nom affiché

Le produit s'appelle **« Charlie Wealth »** pour tout ce qu'un visiteur ou un
destinataire d'e-mail lit (`SITE_NAME` dans `app/src/lib/seo.ts`). « Charlie
Investissement » ne survit que dans les identifiants techniques (dépôt, tables
`investissement_*`), qui ne se renomment pas.
La raison sociale de l'éditeur (CHARLIE, SAS) ne change pas.

## Vérification

```bash
cd app && npx tsc --noEmit && npm test
```

Les tests n'appellent ni l'IA ni le réseau. Ceux de `src/test/db/` ouvrent une base
locale en mémoire.
