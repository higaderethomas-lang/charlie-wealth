# Minimum investissable par enveloppe — runbook

Besoin : afficher, sur la fiche fonds, le **minimum de souscription par contrat**
(ex. Eurazeo Private Value Europe 3 = 1 000 € sur Linxea Spirit 2, 100 € sur Avenir 2,
5 000 € sur Zen / Cardif). Le minimum dépend du couple **(support × contrat)**.

## Modèle

- Table `investissement_av_fund_envelope_terms(isin, key='Compagnie::Contrat',
  min_investment_eur, source_url, as_of, confidence)` — sidecar auditable façon
  `av_contract_terms` (migration `20260723130000`).
- `get_fund_insurers(p_isin)` renvoie, par compagnie, un champ `minimums = {contrat: €}`
  matché sur l'**ISIN exact** (les parts A/C ne se mélangent pas).
- La fiche fonds (`ReferencementCard`) affiche « <contrat> · dès X € » quand connu, et
  dégrade proprement sinon.

## Séquence

1. **Migrations** (déjà appliquées en production), dans l'ordre :
   - `20260723120000_pe_share_classes_searchable.sql` — rend le PE trouvable par la
     recherche texte (indépendant des minimums).
   - `20260723130000_av_fund_envelope_minimums.sql` — crée la table + étend `get_fund_insurers`.
   - `20260723130100_seed_fund_envelope_minimums_anchor.sql` — seed CURÉ des cas
     confirmés (EPVE3 parts A/C). Ces supports étant déjà référencés sur ces contrats,
     la fiche de `FR0013301553` (Eurazeo PVE3 C) montre
     « Linxea Spirit 2 · dès 1 000 € », « Linxea Avenir 2 · dès 100 € », « Linxea Zen ·
     dès 5 000 € », et `FR0013301546` (part A) « Cardif Edition Premium · dès 5 000 € »,
     sans autre alimentation.
2. **Peupler en masse** (optionnel, pour élargir au-delà des ancres) : relève de la
   chaîne d'alimentation des données (hors de ce dépôt). Elle écrit les **minimums**
   (toutes les parts matchées) et les **liens d'éligibilité** pour les seuls titres
   résolus SANS ambiguïté, puis rafraîchit `investissement_fund_insurers_mv`.

## Périmètre : PRIVATE EQUITY uniquement (décision produit)

Le minimum par enveloppe ne concerne QUE le private equity (fcpr/fcpi/fip/fpci), où
le montant minimum est une caractéristique DURABLE du support (ticket d'entrée fixé
par le contrat). Les SCPI/OPCI ont été volontairement ÉCARTÉS : leur « minimum » y
est le prix d'une part, qui fluctue chaque trimestre → maintenance déterministe
lourde et sans valeur (on ne montre pas non plus le prix de part des OPCVM). Idem
SCI/SC. On ne mappe donc pas de minimum pour l'immobilier.

## Limites connues (couverture partielle, itératif)

- **Résolution titre→ISIN** : Linxea nomme le fonds sans préciser la part ; un titre
  ambigu (plusieurs share-classes) reçoit le minimum sur toutes les parts (inoffensif —
  n'affiche que là où le fonds est référencé) mais **aucun lien d'éligibilité** (évite
  un faux référencement). Ces cas relèvent de la **curation** (le seed).
- **Couverture** : seuls 3 contrats Linxea sont couverts en PE (Spirit 2, Zen, Vie).
- **Autres distributeurs / assureurs** : Cardif et Apicil publient aussi des minimums
  par support ; non encore couverts, à ajouter au coup par coup (curation).
- Le minimum **fund-level** `investissement_funds.min_subscription_eur` (0 % rempli)
  reste un concept DIFFÉRENT (ticket en direct/CTO, souvent bien plus élevé) — ne pas
  le confondre avec le minimum par enveloppe.
