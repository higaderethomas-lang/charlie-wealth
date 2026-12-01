# Moteur d'allocation optimisée (max-Sharpe par contrat)

> Outil : proposer, parmi les fonds **disponibles dans un contrat**, une allocation
> de **4 à 7 supports** offrant le meilleur compromis risque/performance
> (ratio de Sharpe maximal), avec une **répartition cible par classe d'actifs**
> (ex. 60 % actions / 30 % obligations / 10 % crypto), puis **générer une
> présentation** prête à montrer au client. 100 % déterministe — **aucune API
> payante / aucun LLM** dans la chaîne.

## Chaîne de traitement

```
contrat  ──▶ investissement_funds_cgp_ref (fonds du contrat, share-class primaire)
         ──▶ toFundInputs()        mappe classe d'actifs + annualise perfs → fractions
         ──▶ shortlist()           borne les candidats (coût corrélation O(n²))
         ──▶ inv_fund_correlation  RPC SQL dédiée : corrélation hebdo LOCF (fund_prices)
         ──▶ optimizeAllocation()  sélection 4–7 + poids max-Sharpe sous contraintes
         ──▶ buildPresentation()   restitution (objectifs, rôles, justif. par fonds…)
```

API : `GET /api/portfolio/optimize`
- `contract` (requis) : clé « Assureur::Contrat » (cf. `get_contracts_list`).
- `targets` : `actions:60,obligations:30,crypto:10` (répartition cible ; sinon libre).
- `min` / `max` : bornes de cardinalité (défaut 4 / 7).
- `maxSri` / `minSri` : bande de SRI moyen pondéré (plafond et plancher — le
  plancher est clampé au plafond côté moteur, jamais de bande vide) ;
  `rf` : taux sans risque en % (défaut 2) ;
  `years` : fenêtre de corrélation (défaut 3) ; `must` : ISIN à inclure d'office ;
  `advisor`, `asOf` : en-tête de la restitution.

Réponse : `{ allocation, presentation, meta }`.

## Modèle : moyenne-variance / max-Sharpe

Choisi car c'est le modèle classique **exploitant le plus de paramètres** demandés :
performances (rendement attendu), volatilité, **corrélation** (covariance), SRI,
diversification.

- **Rendement attendu** μ : perf annualisée (3 A prioritaire, repli 5 A puis 1 A),
  puis **SHRINKAGE vers l'hypothèse de rendement de la classe**
  (`lib/portfolioQuality.plannedReturn`, poids du prior modulé par la longueur
  d'historique) — corrige le biais momentum et l'« error maximization » de
  Markowitz (le max-Sharpe surpondère les μ surestimés).
- **Risque** : Σ = D·C·D où D = diag(volatilités), C = matrice de corrélation
  (`inv_fund_correlation` / `app/src/lib/correlation.ts`, coefficients identiques).
  Deux robustifications : σ **plausibilisé par classe**
  (`portfolioQuality.plausibleVolatility` — non-coté aux valorisations lissées
  planchérisé, fonds euros plafonné) ; ρ observé **shrinké vers le prior de sa
  paire de classes** (`lib/estimators.shrinkCorrelation`, poids observation 0,7,
  à la Ledoit-Wolf) — les paires sans historique gardent le prior plein, et le
  reporting (`averageCorrelation`) restitue l'OBSERVÉ.
- **Queues de distribution** : perte max historique 3 A en pénalité DOUCE du
  score de sélection au-delà de 10 % (`lib/estimators.drawdownPenalty`, pente
  0,5) — un fonds à −40 % perd ~0,15 point (l'ordre du bonus frais) : il perd
  les départages serrés sans être disqualifié si son Sharpe l'emporte nettement.
  Inconnu → 0 (pas de pénalité sur trou de données). Automatique, aucun réglage
  demandé au client — complète la tolérance DÉCLARÉE (`drawdownMax`,
  contrainte optionnelle de portfolioQuality).
- **Préférence flagship** (décision produit 25/07) : bonus d'encours LOG et
  plafonné au score de sélection (`lib/estimators.aumBonus` : 100 M€ → 0, 1 Md€
  → +0,075, ≥ 10 Md€ → +0,15) — à qualité proche, le fonds connu prime sur le
  confidentiel (risque de véhicule, crédibilité en rendez-vous). Le plancher DUR
  reste `MIN_AUM_EUR` = 50 M€ (portfolioQuality). Et le plafond de l'univers
  (600/contrat…) est trié complétude PUIS encours : il garde les plus gros parmi
  les mieux renseignés (fini l'ordre physique de la table en cas d'égalité).
- **Objectif** : max `S(w) = (μᵀw − rᶠ) / √(wᵀΣw)` (Sharpe), montée de gradient
  projetée, départ déterministe, meilleur point réalisable conservé.
- **Contraintes** : `w ≥ 0`, plafond par fonds, et **somme par classe = cible**
  (répartition imposée). Cardinalité 4–7 gérée à la sélection.
- **Diversification** : nombre effectif de lignes (Herfindahl inverse) +
  corrélation moyenne des paires, remontés dans le résultat.

Garde-fous : classe cible sans fonds → poids redistribué ; plafond par fonds
relevé si une classe a trop peu de supports pour atteindre sa cible ;
dépassement du SRI plafond **et** passage sous le SRI plancher signalés
(notes non bloquantes, avec le geste qui débloque).

**Bande de SRI, pas seulement un plafond.** Le formulaire annonce une bande par
profil ; seul le plafond était contraint, et l'optimiseur Sharpe atterrit
naturellement vers SRI 4 (la plupart des fonds actions classiques y sont) — un
dossier offensif sortait à 4,2 sous une bande qui promettait 5.
`minWeightedSri` est donc une contrainte DURE symétrique du plafond, projetée à
chaque pas (demi-espace `Σ(min − sriᵢ)·wᵢ ≤ 0`, alterné avec les groupes façon
Dykstra). Le plancher d'appétence (`profileToConstraints` : prudent 1 … offensif
4,5) est TOUJOURS clampé au plafond effectif : perte maximale déclarée et
horizon court referment la bande par le haut, la **capacité** prime
sur l'appétence.

## Fichiers

| Fichier | Rôle | Tests |
|---|---|---|
| `app/src/lib/correlation.ts` | Corrélation/covariance (fonction dédiée) | `src/test/correlation.test.ts` |
| `app/src/lib/optimizer.ts` | Sélection + max-Sharpe sous contraintes | `src/test/optimizer.test.ts` |
| `app/src/lib/allocationInput.ts` | Ligne DB → `FundInput` (unités, classes) | `src/test/allocationInput.test.ts` |
| `app/src/lib/allocationRationale.ts` | Restitution (objectifs, justif., SRI/SFDR) | `src/test/allocationRationale.test.ts` |
| `app/src/lib/allocationService.ts` | Chaîne DB→optim→restitution partagée (JSON+PDF) | `src/test/allocationService.test.ts` |
| `app/src/lib/AllocationReportPDF.tsx` | Export PDF « présentation client » (react-pdf) | `src/test/allocationReportPdf.test.ts` |
| `app/src/components/portfolio/AllocationReport.tsx` | Restitution à l'écran | `src/test/AllocationReport.component.test.tsx` |
| `app/src/app/api/portfolio/optimize/route.ts` | Route API JSON | — |
| `app/src/app/api/portfolio/optimize/pdf/route.ts` | Route API export PDF | — |
| `supabase/migrations/20260710130000_inv_fund_correlation.sql` | RPC corrélation | — |

Tests : `cd app && npm test` (91 tests dédiés ; 446 au total, verts).
Aperçu du PDF : `PDF_DUMP=1 npx vitest run src/test/allocationReportPdf.test.ts` → `/tmp/allocation-charlie.pdf`.

## Restitution (calquée sur le modèle Métagram / Cardif ELITE)

`buildPresentation()` renvoie une structure directement rendable :
contexte & objectifs · répartition par classe (poids + rôle) · tableau détaillé
(# / fonds / ISIN / catégorie / poids / SRI / SFDR / TER) · **justification par
support** (pourquoi retenu, rôle, justification du poids) · profil de risque
(histogramme SRI pondéré + répartition SFDR) · convictions (piliers) ·
avertissements MIF II.

## Restitution

Deux sorties, un seul chemin de vérité (`allocationService`) :
- **À l'écran** : `<AllocationReport presentation={…} pdfHref={…} />` — en-tête + KPI,
  objectifs, répartition par classe, tableau détaillé, profil SRI/SFDR, justification
  par support, convictions, avertissements.
- **PDF** : `GET /api/portfolio/optimize/pdf?contract=…&targets=…` — document 3 pages
  au format « proposition client » (design system PDF partagé).

## Plateforme (saisie profil client → génération auto)

Onglet **Allocation** (`/allocation`) : le conseiller saisit le profil (risque MIF,
montant, horizon, objectif, plafond par fonds, nb de supports) → l'allocation et sa
présentation sont générées automatiquement, avec projection chiffrée et export PDF.

- `profileToConstraints.ts` : profil client → cibles de classe + bande de SRI (plancher et plafond, testé).
  🛑 **La bande AFFICHÉE au client est dérivée d'ici** (`sriBandLabel`), jamais
  réécrite dans le formulaire : les deux tables ont divergé une fois, jusqu'à
  promettre « Offensif 5-7 » pour un portefeuille qui sort à 4,5. Bandes servies
  après recalibrage du 10/08/2026 — prudent 1–3, modéré 2–4, équilibré 3–4,
  dynamique 4–5, offensif 4–6 — pour un SRI réellement produit de 2,25 / 2,85 /
  3,50 / 4,15 / 4,55. Deux gardes tiennent l'invariant (le produit tombe dans la
  bande ; aucune bande écrite à la main).
- `sampleUniverse.ts` : univers de fonds d'exemple pour la **démo sans base**.
- `AllocationStudio.tsx` : formulaire + génération **côté navigateur** (aucun secret,
  aucune base) → `<AllocationReport>` + PDF client. Testé bout-en-bout (jsdom).

**Démo interactive** : `cd app && npm run dev` puis ouvrir `/allocation`. Fonctionne
sans secrets (univers d'exemple). En production, brancher la génération sur
`/api/portfolio/optimize` (mêmes types) pour les fonds réels du contrat.

## Reste à faire (hors périmètre)

- **Brancher les vraies données** : remplacer, dans `AllocationStudio`, la génération
  locale (univers d'exemple) par un fetch de `/api/portfolio/optimize?contract=…`
  (sélecteur de contrat alimenté par `/api/screener/contracts`). Nécessite les
  secrets Supabase + la migration `inv_fund_correlation` appliquée.
- **Export PPTX/DOCX** natif au format Métagram (le PDF couvre déjà le besoin).
