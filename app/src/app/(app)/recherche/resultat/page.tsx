"use client";

import { useState, useEffect, useCallback, useRef, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { TypingPrompt } from "@/components/screener/TypingPrompt";
import { FilterPanel } from "@/components/screener/FilterPanel";
import { ParsedFilterChips } from "@/components/screener/ParsedFilterChips";
import { FundTable } from "@/components/screener/FundTable";
import { ReponseCalculee } from "@/components/screener/ReponseCalculee";
import { FundPreviewDrawer } from "@/components/screener/FundPreviewDrawer";
import { SelectionBar } from "@/components/screener/SelectionBar";
import { ComparisonModal } from "@/components/screener/ComparisonModal";
import { Btn } from "@/components/ui/Btn";
import { Select } from "@/components/ui/Select";
import { SlidersHorizontal, ArrowUpDown, ArrowLeft, ChevronRight, Search } from "@/components/ui/icons";
import { EmptyState } from "@/components/ui/EmptyState";
import type { Fund, ParsedFilters, ScreenerResponse } from "@/lib/types";
import { BaseVideEtat } from "@/components/screener/BaseVideEtat";
import { buildParams, filtersFromParams, sortFromIntent, DEFAULT_SORT, searchUrlWithReferencing, computeInitialSearchState, defaultDistributionInsurers, matchesCabinetDistribution } from "@/lib/screenerParams";
import { colonneCanonique } from "@/lib/fundCriteria";
import { handledRateLimit } from "@/lib/rateLimitClient";
import { asExactIsin } from "@/lib/search";
import { chipsFromFilters, removeChip, type SearchChip } from "@/lib/searchChips";
import { lexicalSearchFilters, restreindreAuxFondsSiDemande, texteUtile } from "@/lib/searchBriefLexical";
import { parseContractKey } from "@/lib/insurer-envelope";
import { loadStoredCabinet } from "@/lib/cabinet";
import { resetTravail } from "@/lib/dossier";
import { useCabinet } from "@/components/CabinetProvider";
import { useRecherche } from "@/components/screener/RechercheContext";

// ─── Helpers ──────────────────────────────────────────────────────────────────

// buildParams importé localement (utilisé par fetchFunds) ET réexporté pour les
// tests existants qui l'importent depuis cette page.
export { buildParams };

async function fetchFunds(
  f: ParsedFilters,
  page: number,
  sortBy: string,
  sortDir: string,
  prioritizeComplete = false,
): Promise<ScreenerResponse> {
  const params = buildParams(f, page, sortBy, sortDir);
  // Tri par intention : on relève le plancher de complétude côté API pour ne pas exposer
  // un fonds quasi vide qui ne « gagne » que sur le critère trié (cf. /api/funds).
  if (prioritizeComplete) params.set("prioritize_complete", "true");
  const url = `/api/funds?${params.toString()}`;
  // La requête screener par défaut (count exact sur ~13,8k lignes) peut échouer de
  // façon transitoire (500) ; la même requête
  // repasse en 200 au coup suivant (plan réchauffé). On retente UNE fois sur échec
  // 5xx/réseau pour absorber ce flake au chargement initial. On ne retente JAMAIS un
  // 4xx (429 rate-limit, 403 bot guard, 416 pagination) : ce sont des refus intentionnels.
  let res: Response;
  try {
    res = await fetch(url);
    if (res.status >= 500) throw new Error("API error");
  } catch {
    await new Promise((r) => setTimeout(r, 600));
    res = await fetch(url);
  }
  if (!res.ok) throw new Error("API error");
  return res.json() as Promise<ScreenerResponse>;
}

/**
 * Phrase → filtres compris. Le modèle d'abord ; à défaut, le lexique métier.
 *
 * `/api/parse` peut ne rien rendre pour des raisons qui n'ont rien à voir avec
 * la demande : quota IA du jour atteint, rafale d'une même IP, garde anti-robot,
 * panne du service, clé absente. Sans plancher, la phrase entière repartait en
 * recherche PAR NOM — et « un fonds actions européennes performant » n'est le nom
 * d'aucun fonds : l'écran affichait des approchants sans rapport. Le lexique
 * (`lexicalSearchFilters`) lit ce qui est explicitement écrit, gratuitement et
 * sans réseau ; il ne sert que lorsque le modèle n'a rien rendu, donc le chemin
 * nominal est inchangé.
 */
async function parseQuery(q: string): Promise<ParsedFilters> {
  // 🛑 `restreindreAuxFondsSiDemande` enveloppe les DEUX chemins, et pas
  // seulement le filet. Posée à l'intérieur du lexique, la règle « fonds ⇒
  // placements collectifs » ne s'appliquait qu'au repli — celui qui ne sert que
  // si le modèle n'a rien rendu. Or en production le modèle répond : pour « le
  // fonds le plus performant » il rend un tri SANS univers, et l'écran listait
  // D-Wave Quantum, Rigetti, Carvana — des actions. Le mot « fonds » doit
  // restreindre l'univers quelle que soit la couche qui a lu la phrase.
  const avecUnivers = (f: ParsedFilters) => restreindreAuxFondsSiDemande(q, f);
  const filetLexical = () => avecUnivers(lexicalSearchFilters(q));
  let res: Response;
  try {
    res = await fetch("/api/parse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: q }),
    });
  } catch {
    return filetLexical(); // réseau coupé
  }
  if (await handledRateLimit(res)) return filetLexical();
  if (!res.ok) return filetLexical();
  const parsed = (await res.json().catch(() => ({}))) as ParsedFilters;
  return Object.keys(parsed).length > 0 ? avecUnivers(parsed) : filetLexical();
}

// ─── Cache de session ──────────────────────────────────────────────────────────
// Conserve la dernière recherche (requête + filtres + résultats) pour que le
// retour depuis une fiche fonds restaure l'écran instantanément, sans re-parser
// ni recharger (sinon la page se remonte à vide puis « repart de zéro »).
// v2 : une entrée v1 porte un champ `chips` (des libellés rendus par le modèle)
// qui n'existe plus, et des filtres issus d'un mapping antérieur (cf.
// `NLP_CACHE_VERSION` v4). La clé versionnée rend ces entrées inatteignables ; le
// prix est une restauration instantanée perdue une fois, sur les seuls onglets
// déjà ouverts.
//
// ⚠️ LA VERSION DE CLÉ NE GARANTIT PAS LE COMPTAGE DES FILTRES : c'est la liste
// blanche de `screenerParams` (`countActiveFilters`) qui empêche une clé inconnue
// d'être comptée comme une contrainte fantôme. Un changement de clé ne ferait que
// mettre le symptôme hors de portée jusqu'à la prochaine clé oubliée.
const SEARCH_CACHE_KEY = "charlie_search_state_v2";

type SearchCache = {
  query: string;
  filters: ParsedFilters;
  funds: Fund[];
  total: number;
  page: number;
  totalPages: number;
  sortBy: string;
  sortDir: "asc" | "desc";
  nlpFailed: boolean;
  fuzzy: boolean;
  relaxed: string[];
  prioritizeComplete: boolean;
};

function loadSearchCache(): SearchCache | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(SEARCH_CACHE_KEY);
    return raw ? (JSON.parse(raw) as SearchCache) : null;
  } catch { return null; }
}
function saveSearchCache(c: SearchCache) {
  if (typeof window === "undefined") return;
  try { sessionStorage.setItem(SEARCH_CACHE_KEY, JSON.stringify(c)); } catch { /* quota plein : ignore */ }
}
function clearSearchCache() {
  if (typeof window === "undefined") return;
  try { sessionStorage.removeItem(SEARCH_CACHE_KEY); } catch { /* ignore */ }
}

// ─── Distribution du cabinet : opt-out de session ────────────────────────────
// La distribution du cabinet (assureurs partenaires) borne la recherche PAR
// DÉFAUT. Dès que l'utilisateur clique « Voir tout l'univers », on mémorise son
// choix pour la session : on cesse de ré-appliquer ce filtre à chaque visite,
// jusqu'à la fermeture de l'onglet (ou un nouveau réglage cabinet).
const DISTRIBUTION_OPTOUT_KEY = "charlie_distribution_optout_v1";
function isDistributionOptedOut(): boolean {
  if (typeof window === "undefined") return false;
  try { return sessionStorage.getItem(DISTRIBUTION_OPTOUT_KEY) === "1"; } catch { return false; }
}
function setDistributionOptedOut(v: boolean) {
  if (typeof window === "undefined") return;
  try {
    if (v) sessionStorage.setItem(DISTRIBUTION_OPTOUT_KEY, "1");
    else sessionStorage.removeItem(DISTRIBUTION_OPTOUT_KEY);
  } catch { /* ignore */ }
}

// ─── Inner component ──────────────────────────────────────────────────────────

function RechercheInner() {
  const router      = useRouter();
  const searchParams = useSearchParams();
  const initialQ    = searchParams.get("q") ?? "";
  // Assureurs partenaires du cabinet (réactif) : sert à étiqueter le bandeau de
  // référencement comme « Distribution du cabinet » quand le filtre actif
  // correspond exactement à la distribution du cabinet.
  const { insurers: cabinetInsurers } = useCabinet();
  // Ce qui est compris ici est versé au contexte de l'onglet : le panneau de
  // réglages, de l'autre côté du lien « Réglages », doit montrer les filtres
  // réellement à l'œuvre — il en affichait AUCUN pendant qu'on en appliquait quatre.
  const { reportFilters, setQuery: setCtxQuery } = useRecherche();

  // Filtres décidés en amont, transmis par l'URL (lien partagé, enveloppe/
  // assureur/contrat depuis l'onglet Assurances vie). La recherche est « pure » :
  // aucun profil client n'intervient ici (le profil vit dans le Portefeuille).
  const initialUrlFilters = filtersFromParams(searchParams);
  const hasUrlFilters     = Object.keys(initialUrlFilters).length > 0;
  const hasInitialFilter  = !!(initialQ || hasUrlFilters);
  // Amorçage synchrone (calculé une seule fois) : filtres + parse initiaux dérivés
  // de l'URL, pour qu'aucun fetch ne parte avec des filtres vides. Voir
  // computeInitialSearchState.
  const [initial] = useState(() => computeInitialSearchState(initialQ, initialUrlFilters, hasUrlFilters));

  const [query,          setQuery]          = useState(initialQ);
  const [filters,        setFilters]        = useState<ParsedFilters>(initial.filters);
  const [nlpFailed,      setNlpFailed]      = useState(false);
  const [fuzzy,          setFuzzy]          = useState(false);  // résultats approchants (tolérance fautes)
  const [relaxed,        setRelaxed]        = useState<string[]>([]);  // critères assouplis (relâchement gracieux)
  // Filtres qui, retirés seuls, sortiraient la liste du vide (cf. `unblock` dans
  // /api/funds) : de quoi dire ce que coûte chaque renoncement, au lieu du conseil
  // circulaire « élargissez vos filtres » devant quatre filtres dont un seul bloque.
  const [unblock,        setUnblock]        = useState<ScreenerResponse["unblock"]>(undefined);
  const [emptyBase,      setEmptyBase]      = useState(false);
  // Tri issu d'une intention NLP (« le moins cher »…) → on privilégie les fonds complets
  // (plancher de complétude relevé). Désactivé dès que l'utilisateur trie manuellement.
  const [prioritizeComplete, setPrioritizeComplete] = useState(false);
  const [parsing,        setParsing]        = useState(initial.parsing);  // analyse NLP en cours
  // Après une restauration depuis le cache, on saute le fetch automatique
  // (les résultats sont déjà là — éviter un rechargement et un nouveau flash).
  const skipNextFetch = useRef(false);
  const [showFilters,    setShowFilters]    = useState(false);
  const [showComparison, setShowComparison] = useState(false);
  const [activeFund,     setActiveFund]     = useState<string | null>(null);

  // Normalisée comme un tri d'intention : un lien partagé peut porter la colonne
  // équivalente, et le sélecteur n'a d'option que pour la canonique.
  const initialSortByBrut = searchParams.get("sort_by");
  const initialSortBy    = initialSortByBrut ? colonneCanonique(initialSortByBrut) : null;
  const [hasSearched, setHasSearched] = useState(hasInitialFilter);

  // Results
  const [funds,      setFunds]      = useState<Fund[]>([]);
  const [total,      setTotal]      = useState(0);
  const [page,       setPage]       = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading,    setLoading]    = useState(hasInitialFilter);

  // Sort
  const [sortBy,  setSortBy]  = useState(initialSortBy ?? "data_completeness");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const [initialized, setInitialized] = useState(false);

  useEffect(() => {
    if (initialized) return;
    setInitialized(true);

    // Restauration instantanée depuis le cache de session : au retour d'une
    // fiche fonds (URL /recherche/resultat sans `q`, ou `q` identique à la recherche
    // mémorisée), on réaffiche la liste précédente sans re-parser ni recharger.
    // On ne restaure PAS si l'URL porte des filtres explicites (enveloppe/
    // assureur, lien partagé) : l'intention prime sur l'historique.
    const cache = loadSearchCache();
    const canRestore =
      cache && !hasUrlFilters &&
      (!initialQ || initialQ === cache.query);
    if (canRestore && cache) {
      skipNextFetch.current = true;
      ancre.current = cache.query.trim();
      setCtxQuery(cache.query);
      setQuery(cache.query);
      setFilters(cache.filters);
      setFunds(cache.funds);
      setTotal(cache.total);
      setPage(cache.page);
      setTotalPages(cache.totalPages);
      // Normalisée comme partout ailleurs : un cache écrit avant la bascule de
      // colonne porte encore `ter`, et le sélecteur n'a d'option que pour la
      // canonique — il afficherait « Pertinence » sur une liste triée par frais.
      setSortBy(colonneCanonique(cache.sortBy));
      setSortDir(cache.sortDir);
      setNlpFailed(cache.nlpFailed);
      setFuzzy(cache.fuzzy ?? false);
      setRelaxed(cache.relaxed ?? []);
      setPrioritizeComplete(cache.prioritizeComplete ?? false);
      setHasSearched(true);
      setLoading(false);
      // L'amorçage a pu geler le fetch (`parsing` seedé vrai quand `q` === cache) :
      // la restauration reprend la main, on relâche.
      setParsing(false);
      return;
    }

    // Distribution du cabinet appliquée PAR DÉFAUT (option produit « actif par
    // défaut, visible et retirable ») : borne la recherche aux assureurs
    // partenaires quand aucun filtre de référencement n'est déjà transmis par
    // l'URL (onglet Assurances vie, lien partagé) et que l'utilisateur n'a pas
    // choisi « Voir tout l'univers » cette session. Lu ici (effet client, jamais
    // à l'hydratation) et re-semé à chaque montage : un changement dans « Mon
    // cabinet » est donc pris en compte dès la prochaine visite de la recherche.
    // On n'applique PAS la distribution à une recherche d'ISIN exact (l'utilisateur
    // veut ce fonds précis, distribué ou non).
    const distributionInsurers = defaultDistributionInsurers({
      partnerInsurers: loadStoredCabinet().insurers,
      hasUrlReferencing: !!(initialUrlFilters.insurers?.length || initialUrlFilters.contracts?.length),
      isIsinSearch: !!(initialQ && asExactIsin(initialQ)),
      optedOut: isDistributionOptedOut(),
    });
    const applyDistribution = distributionInsurers != null;
    const distributionRef: ParsedFilters = applyDistribution ? { insurers: distributionInsurers } : {};

    // Les filtres et l'état `parsing` initiaux sont déjà amorcés depuis l'URL
    // (computeInitialSearchState) : ISIN exact et filtres d'enveloppe/assureur
    // sont donc déjà à l'écran et le fetch part avec la bonne portée, sans requête
    // par défaut redondante. Reste à lancer l'analyse NLP quand une requête texte
    // non-ISIN doit être comprise : les filtres compris (superposés aux filtres
    // d'URL, qui priment, puis à la distribution du cabinet) débloquent le fetch.
    if (initialQ && !asExactIsin(initialQ)) {
      // Lien profond ou arrivée depuis les réglages : ces filtres viennent de CETTE
      // phrase, et la phrase doit vivre au contexte pour l'écran de réglages.
      ancre.current = initialQ.trim();
      setCtxQuery(initialQ);
      parseQuery(initialQ).then((parsed) => {
        const hasFilters = Object.keys(parsed).length > 0;
        // Aucun critère reconnu : la phrase cherche un NOM. On la débarrasse de
        // sa formule d'amorce, sinon « je cherche Carmignac Patrimoine » exige
        // que « je », « cherche » et « patrimoine » soient tous sous-chaînes d'un
        // même fonds — ce qu'aucun fonds ne satisfait.
        const base = hasFilters ? parsed : { free_text: texteUtile(initialQ) };
        setFilters(hasUrlFilters ? { ...base, ...initialUrlFilters, ...distributionRef } : { ...base, ...distributionRef });
        setNlpFailed(!hasFilters);
        // Tri demandé par la phrase — exactement comme une recherche tapée ici
        // (cf. `handleSearch`). Il ne l'était pas sur ce chemin : une demande
        // venue de la landing (« performant », « avec peu de frais ») arrivait
        // bien filtrée, mais rangée par complétude des données, si bien que la
        // première ligne n'était pas celle que la phrase réclamait. Un tri
        // explicite de l'URL (`sort_by`) reste prioritaire : il vient d'un
        // partage ou d'un signet, donc d'un choix déjà fait.
        const detectedSort = initialSortBy ? null : sortFromIntent(base);
        if (detectedSort) {
          setSortBy(detectedSort.sort_by);
          setSortDir(detectedSort.sort_dir);
          setPrioritizeComplete(true);
        }
        setParsing(false);
      });
      return;
    }

    // Sans requête texte (arrivée nue ou filtres de profil) : superpose la
    // distribution du cabinet et lance la recherche bornée à cette portée.
    if (applyDistribution) {
      setFilters((prev) => ({ ...prev, ...distributionRef }));
      setHasSearched(true);
    }
    // Lecture unique au montage (garde `initialized`) — les filtres d'URL sont
    // figés à l'arrivée ; pas besoin de réagir à leurs changements d'identité.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialized]);

  // Report des filtres au contexte de l'onglet, à chaque fois qu'ils bougent :
  // parse de la phrase, tiroir de filtres, retrait d'une puce, référencement ôté.
  //
  // `ancre` = la phrase DONT les filtres courants sont issus, `""` dès qu'une main
  // est passée dessus (tiroir, puce retirée) — ces filtres-là priment alors sur
  // toute relecture. Elle ne peut pas être la phrase COURANTE : le champ de
  // recherche se modifie à la frappe, et les filtres se seraient réancrés lettre
  // par lettre à une demande pas encore soumise, ce qui aurait rendu l'ancre
  // incapable de repérer une phrase réécrite — ce pour quoi elle existe.
  const ancre = useRef("");
  useEffect(() => {
    // Pas pendant l'analyse : les filtres y sont encore ceux de la requête d'avant.
    if (parsing) return;
    reportFilters(filters, ancre.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, parsing]);

  // Fetch results
  useEffect(() => {
    if (!hasSearched) {
      setLoading(false);
      return;
    }
    // Tant que l'analyse NLP tourne, on n'interroge PAS l'API : sinon un premier
    // fetch part avec les filtres encore vides (la « pseudo-liste » qui clignote
    // avant les vrais résultats). On attend que les filtres compris soient prêts.
    if (parsing) return;
    // État restauré depuis le cache : la liste est déjà à l'écran, pas de refetch.
    if (skipNextFetch.current) { skipNextFetch.current = false; return; }

    let cancelled = false;
    setLoading(true);
    fetchFunds(filters, page, sortBy, sortDir, prioritizeComplete)
      .then((data) => {
        if (!cancelled) {
          setFunds(data.data);
          setTotal(data.total);
          setTotalPages(data.total_pages);
          setFuzzy(!!data.fuzzy);
          setRelaxed(data.relaxed ?? []);
          setUnblock(data.unblock);
          setEmptyBase(!!data.empty_base);
          setLoading(false);
          saveSearchCache({
            query, filters, funds: data.data, total: data.total,
            page, totalPages: data.total_pages, sortBy, sortDir, nlpFailed,
            fuzzy: !!data.fuzzy, relaxed: data.relaxed ?? [], prioritizeComplete,
          });
        }
      })
      .catch(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // `query`/`nlpFailed` ne pilotent pas le fetch : exclus des deps à dessein
    // (ils ne servent qu'à alimenter le cache au moment du succès).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, page, sortBy, sortDir, prioritizeComplete, hasSearched, parsing]);

  // ─── Search handler ────────────────────────────────────────────────────────

  const handleSearch = useCallback(async () => {
    if (!query.trim()) return;
    setHasSearched(true);
    setParsing(true);     // affiche l'état de chargement, gèle le fetch
    setFunds([]);         // vide la liste précédente → aucun chevauchement visuel
    setFuzzy(false);      // évite une bannière « approchants » périmée pendant le chargement
    setRelaxed([]);       // idem pour la bannière « critères assouplis »
    setPrioritizeComplete(false); // ré-évalué après le parse (true seulement si tri d'intention)
    setPage(1);
    const raw = query.trim();
    // Les filtres qui vont suivre sont issus de CETTE phrase (ISIN exact compris) :
    // on les y ancre, et on porte la phrase au contexte de l'onglet.
    ancre.current = raw;
    setCtxQuery(query);
    // TABLE RASE (cf. lib/dossier) : une demande écrite ouvre un autre sujet, et
    // rien du précédent ne doit la filtrer en douce.
    //
    // Le filtre de référencement (assureur / contrat), hérité de l'onglet
    // Partenaires, survivait à chaque nouvelle recherche. C'était voulu pour le
    // parcours « voir les supports de ce contrat, puis affiner » — mais ce
    // parcours n'a pas besoin qu'on TAPE quoi que ce soit : on arrive avec le
    // filtre, on parcourt la liste, il tient. Dès qu'une phrase est soumise,
    // c'est une autre recherche, et la borner à l'assureur consulté le matin
    // rendait un catalogue amputé sans que rien ne dise pourquoi.
    //
    // La DISTRIBUTION DU CABINET, elle, reste : ce n'est pas un reliquat de
    // sujet mais un réglage du cabinet (ses partenaires), au même titre que sa
    // marque. Elle est RECALCULÉE ici plutôt que reprise des filtres courants —
    // les deux vivaient dans le même champ `insurers`, et les distinguer après
    // coup revenait à deviner lequel des deux on regardait.
    resetTravail();
    const distribution = defaultDistributionInsurers({
      partnerInsurers: loadStoredCabinet().insurers,
      hasUrlReferencing: false,
      isIsinSearch: !!asExactIsin(raw),
      optedOut: isDistributionOptedOut(),
    });
    const referencing: ParsedFilters = distribution ? { insurers: distribution } : {};
    // Un ISIN exact part directement en recherche ciblée, sans analyse NLP : le
    // LLM pourrait le déformer (p. ex. lire « FR… » comme la zone France) et c'est
    // un aller-retour inutile. L'API le traite alors par correspondance exacte.
    if (asExactIsin(raw)) {
      setFilters({ free_text: raw, ...referencing });
      setNlpFailed(false);
      setParsing(false);
      router.replace(searchUrlWithReferencing(raw, referencing), { scroll: false });
      return;
    }
    const parsed = await parseQuery(raw);
    const hasFilters = Object.keys(parsed).length > 0;
    // `...referencing` en dernier : la distribution du cabinet borne la portée et
    // n'est jamais écrasée par ce que le NLP aurait pu produire.
    setFilters(hasFilters ? { ...parsed, ...referencing } : { free_text: texteUtile(raw), ...referencing });
    setNlpFailed(!hasFilters);
    // Tri piloté par l'intention détectée (« le moins cher » → TER croissant…),
    // sinon retour au tri par défaut : chaque nouvelle requête repart proprement.
    const detectedSort = sortFromIntent(parsed);
    const intentSort = detectedSort ?? DEFAULT_SORT;
    setSortBy(intentSort.sort_by);
    setSortDir(intentSort.sort_dir);
    // Plancher de complétude relevé uniquement quand le tri vient d'une intention NLP
    // (pas en tri par défaut, déjà classé par complétude).
    setPrioritizeComplete(detectedSort != null);
    setParsing(false);    // libère le fetch, qui part avec les filtres compris
    router.replace(searchUrlWithReferencing(raw, referencing), { scroll: false });
    // Ne dépend plus des filtres courants : la portée est recalculée depuis le
    // cabinet à chaque soumission, elle n'est plus reprise de l'état.
  }, [query, router]);

  // Réglage à la main : les filtres ne valent plus par la phrase mais par eux-mêmes
  // (cf. `ancre`) — ils priment désormais sur toute relecture.
  const handleFiltersChange = useCallback((v: ParsedFilters) => {
    ancre.current = "";
    setFilters(v);
  }, []);

  const handleFiltersApply = useCallback(() => setPage(1), []);

  const handleFiltersReset = useCallback(() => {
    ancre.current = "";
    setCtxQuery("");
    setFilters({});
    setQuery("");
    setFunds([]);
    setFuzzy(false);
    setRelaxed([]);
    setPrioritizeComplete(false);
    setPage(1);
    setHasSearched(false);
    clearSearchCache();
    router.replace("/recherche/resultat", { scroll: false });
  }, [router]);

  // Retirer une puce retire le FILTRE qu'elle porte, et relance donc la recherche.
  // Elle ne retirait que le libellé : sur un écran à zéro résultat, ôter « Risque
  // faible » faisait disparaître la puce et laissait `sri_max` à l'œuvre — la liste
  // restait vide, sans plus rien à l'écran pour dire pourquoi.
  const handleRemoveChip = useCallback((chip: SearchChip) => {
    ancre.current = "";   // main passée sur les filtres : ils priment désormais
    setFilters((prev) => removeChip(prev, chip));
    setPage(1);
  }, []);

  // Retire le filtre de référencement (assureur / contrat) arrivé par l'URL
  // depuis l'onglet Assurances vie. Le fetch se redéclenche sur `filters`.
  // On nettoie aussi l'URL (sinon un reload réapplique le filtre retiré),
  // en préservant la requête texte `q=` si présente.
  const clearReferencingFilter = useCallback(() => {
    ancre.current = "";   // main passée sur les filtres : ils priment désormais
    setFilters((prev) => {
      const next = { ...prev };
      delete next.insurers;
      delete next.contracts;
      return next;
    });
    setPage(1);
    // Mémorise le choix « tout l'univers » pour la session : la distribution du
    // cabinet ne se ré-appliquera plus par défaut jusqu'à la fermeture de l'onglet.
    setDistributionOptedOut(true);
    const q = query.trim();
    router.replace(q ? `/recherche/resultat?q=${encodeURIComponent(q)}` : "/recherche/resultat", { scroll: false });
  }, [router, query]);

  // ─── Sort / pagination ─────────────────────────────────────────────────────

  // Tri manuel = choix délibéré de l'utilisateur : on lève le plancher de complétude relevé
  // (il voit alors l'univers complet trié comme demandé).
  const handleSortByChange  = useCallback((v: string) => { setSortBy(v); setPrioritizeComplete(false); setPage(1); }, []);
  const handleSortDirToggle = useCallback(() => { setSortDir((d) => d === "desc" ? "asc" : "desc"); setPage(1); }, []);
  const handleColumnSort    = useCallback((field: string) => {
    if (field === sortBy) {
      setSortDir((d) => d === "desc" ? "asc" : "desc");
    } else {
      setSortBy(field);
      setSortDir("desc");
    }
    setPrioritizeComplete(false);
    setPage(1);
  }, [sortBy]);
  const goToPrevPage = useCallback(() => setPage((p) => Math.max(1, p - 1)), []);
  const goToNextPage = useCallback(() => setPage((p) => Math.min(totalPages, p + 1)), [totalPages]);
  const handleRowClick = useCallback((f: Fund) => setActiveFund((prev) => prev === f.isin ? null : f.isin), []);

  // Bandeau de contexte « référencement » : libellé lisible quand le screener est
  // filtré sur un contrat (clé « Assureur::Contrat ») ou un assureur, depuis
  // l'onglet Assurances vie. null si aucun filtre de référencement actif.
  const refContracts = filters.contracts ?? [];
  const refInsurers  = filters.insurers ?? [];
  // Le filtre de référencement actif correspond-il EXACTEMENT à la distribution du
  // cabinet ? Si oui, on l'étiquette « Distribution du cabinet » (et le retrait
  // devient « Voir tout l'univers »), qu'il vienne du semis par défaut ou d'un
  // aller-retour d'URL. Sinon c'est un référencement ponctuel (onglet Assurances
  // vie), étiqueté et retiré comme avant.
  const isCabinetDistribution = matchesCabinetDistribution(refInsurers, refContracts, cabinetInsurers);

  // Les puces qui portent les filtres débloquants : l'API rend des CLÉS de
  // ParsedFilters, l'écran les traduit en puces déjà affichées, qui savent se
  // retirer. Une clé qui porte plusieurs puces (deux zones, deux enveloppes) est
  // écartée : ce n'est alors pas « Monde » qui bloque mais le couple, et en retirer
  // une au hasard serait un mauvais conseil. Ordre des puces, pas du gain : classer
  // par volume ferait passer pour une recommandation ce qui n'en est pas une.
  //
  // Le compte annoncé est un PLANCHER, pas une promesse exacte, dans un seul cas : une
  // puce qui porte plusieurs clés. « Risque 3 à 5 » tient `sri_min` ET `sri_max` ; le
  // serveur a sondé le retrait de `sri_max` seul, le clic ôte les deux, donc la liste
  // rendra au moins ce qui est écrit. On se trompe vers le haut, jamais vers le bas —
  // annoncer moins que ce qu'on rend ne peut pas décevoir, et il n'existe pas de puce
  // qui retire MOINS que ce que le serveur a sondé.
  const levees = (() => {
    if (!unblock?.length) return [];
    const toutes = chipsFromFilters(filters);
    return unblock
      .map(({ key, count }) => {
        const cands = toutes.filter((c) => c.keys.includes(key as keyof ParsedFilters));
        return cands.length === 1 ? { chip: cands[0], count } : null;
      })
      .filter((x): x is { chip: SearchChip; count: number } => x !== null)
      .sort((a, b) => toutes.indexOf(a.chip) - toutes.indexOf(b.chip))
      // Bornés à quatre : au-delà, la liste des sorties devient elle-même un mur.
      // Les puces du haut restent le chemin complet, toutes effaçables.
      .slice(0, 4);
  })();
  let referencingLabel: string | null = null;
  if (isCabinetDistribution) {
    referencingLabel = refInsurers.length === 1
      ? `Distribution du cabinet · ${refInsurers[0]}`
      : `Distribution du cabinet · ${refInsurers.length} partenaires`;
  } else if (refContracts.length === 1) {
    const { company, contract } = parseContractKey(refContracts[0]);
    referencingLabel = `Supports logeables dans ${contract}${company ? ` (${company})` : ""}`;
  } else if (refContracts.length > 1) {
    referencingLabel = `${refContracts.length} contrats sélectionnés`;
  } else if (refInsurers.length === 1) {
    referencingLabel = `Supports référencés chez ${refInsurers[0]}`;
  } else if (refInsurers.length > 1) {
    referencingLabel = `${refInsurers.length} partenaires sélectionnés`;
  }

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="flex h-full overflow-hidden bg-cream flex-col">

      {/* Une recherche lancée est un geste de valeur : la 3e lève le mur (cf. lib/mur).
          Signalé ICI et nulle part ailleurs, parce que cet écran est le seul point commun
          aux deux façons de chercher — le bouton de l'atelier, et un lien profond
          (`?q=…`) venu d'un signet, de la landing ou d'un message. Le signal vivait sur
          le bouton : quelqu'un qui travaille par liens profonds ne montait donc jamais ce
          compteur, alors que `design.md` prévoit expressément qu'un lien portant déjà une
          intention aille droit au résultat.

          Conditionné à une intention réelle, et cette condition porte DEUX cas :
            • le retour depuis une fiche fonds (« Tous les résultats », sans paramètres)
              restaure la dernière recherche depuis le cache. Ce n'est pas une nouvelle
              recherche, et sans la condition chaque aller-retour en aurait compté une ;
            • un clic sur « Rechercher » sans phrase ni filtre ne compte pas non plus.
              L'écran s'ouvre alors sans intention à servir, et c'est le seul cas où le
              comptage a été RETIRÉ par ce déplacement. Assumé : ce clic-là ne cherche
              rien de précis.

          Vérifié en navigateur : clic avec phrase = 1, lien profond = 1, retour depuis
          une fiche = 0. Jamais deux pour un seul geste. */}

      {/* ── Sticky header ── */}
      <div className="shrink-0 border-b border-line bg-paper px-3 md:px-5 py-3 space-y-2.5">

        {/* Le lien « Réglages » des trois autres pages résultat, à la même place
            (en tête, avant tout le reste) et sous la même forme. Il ne fait pas
            doublon avec le tiroir « Filtres » : le tiroir rouvre les six
            familles ici, l'atelier rend la phrase ET les familles à leur
            place — et depuis que l'état vit au layout de l'onglet, il les rend
            telles qu'on les a laissées. */}
        <Link
          href="/recherche"
          className="tap-32 inline-flex items-center gap-1 text-meta text-muted hover:text-ink transition-colors w-fit"
        >
          <ArrowLeft size={14} /> Réglages
        </Link>

        {/* Search bar */}
        <div className="flex items-center gap-3">
          <div className="flex-1 min-w-0 flex items-center gap-2 md:gap-3 bg-paper-2 rounded-xl border border-line-field px-3 md:px-4 py-2.5 focus-within:border-accent/50 transition-colors">
            <TypingPrompt
              value={query}
              onChange={setQuery}
              onSubmit={handleSearch}
              className="flex-1"
            />

            {/* 🛑 `accent`, comme sur l'atelier. Le même verbe portait deux
                variantes à un écran d'intervalle : accent sur
                /recherche, encre ici. Or l'encre veut dire
                « emporter » sur les deux autres écrans de résultat, où elle est
                réservée à l'export. Une action garde sa couleur d'un écran à
                l'autre, comme elle garde son verbe (design.md §1). */}
            <Btn variant="accent" size="sm" onClick={handleSearch}>
              Rechercher
            </Btn>
          </div>
        </div>

        {referencingLabel && (
          <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-accent-soft/30 border border-accent/20">
            <p className="text-label text-accent-ink min-w-0 truncate">
              <span className="font-semibold">{referencingLabel}</span>
            </p>
            <button
              onClick={clearReferencingFilter}
              className="text-label text-accent-ink/80 hover:text-accent-ink underline shrink-0"
            >
              {isCabinetDistribution ? "Voir tout l'univers" : "Retirer le filtre"}
            </button>
          </div>
        )}
        <ParsedFilterChips filters={filters} onRemoveChip={handleRemoveChip} />
        {nlpFailed && query.trim() && (
          <p className="text-label text-muted px-1">
            Filtres intelligents indisponibles, recherche par nom. Utilisez les{" "}
            <button onClick={() => setShowFilters(true)} className="underline hover:text-ink-2 transition-colors">
              filtres manuels
            </button>{" "}
            pour affiner.
          </p>
        )}
        {fuzzy && query.trim() && (
          <p className="text-label text-muted px-1">
            Aucune correspondance exacte pour «&nbsp;{query.trim()}&nbsp;» : voici les fonds
            aux noms les plus proches.
          </p>
        )}
        {relaxed.length > 0 && (
          <p className="text-label text-muted px-1">
            Aucun fonds ne correspondait à tous les critères. Critères assouplis&nbsp;:{" "}
            {relaxed.join(", ")}.
          </p>
        )}
      </div>

      {/* ── Main area ── */}
      <div className="flex-1 overflow-hidden flex gap-3 px-3 pt-3 pb-3 min-h-0">

        {showFilters && (
          <FilterPanel
            filters={filters}
            onChange={handleFiltersChange}
            onApply={handleFiltersApply}
            onReset={handleFiltersReset}
            onClose={() => setShowFilters(false)}
          />
        )}

        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">

          {!hasSearched ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center px-8">
              <div className="w-12 h-12 rounded-2xl bg-paper-2 border border-line flex items-center justify-center">
                <Search size={20} className="text-muted" strokeWidth={1.5} />
              </div>
              <p className="text-meta text-muted max-w-[34ch]">
                Décrivez le support recherché en une phrase, ou réglez les filtres.
              </p>
            </div>
          ) : (<>

          {/* Toolbar — flex-wrap : sur très petit écran (≤320px) le groupe de
              contrôles passe sous le compteur au lieu de couper « Filtres ». */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-y-2 py-2.5 text-label text-muted">
            <span className="text-meta font-medium text-ink-2">
              {parsing ? "Analyse de votre recherche…" : loading ? "Chargement…" : `${total.toLocaleString("fr-FR")} fonds`}
            </span>
            {/* flex-wrap aussi sur le groupe : à 320px, Tri/Filtres passent sous
                le sélecteur au lieu d'être rognés hors écran. */}
            <div className="flex flex-wrap items-center justify-end gap-2">
              <div className="flex items-center">
                <Select
                  aria-label="Trier les résultats"
                  value={sortBy}
                  onChange={(e) => handleSortByChange(e.target.value)}
                  className="text-label"
                >
                  <option value="data_completeness">Pertinence</option>
                  <option value="performance_3y">Perf 3A</option>
                  <option value="performance_1y">Perf 1A</option>
                  <option value="performance_5y">Perf 5A</option>
                  <option value="aum_eur">Encours</option>
                  <option value="sharpe_3y">Sharpe 3A</option>
                  <option value="sharpe_1y">Sharpe 1A</option>
                  <option value="volatility_3y">Volatilité 3A</option>
                  <option value="volatility_1y">Volatilité 1A</option>
                  <option value="max_drawdown_3y">Perte max. 3A</option>
                  <option value="alpha_3y">Alpha 3A</option>
                  <option value="ongoing_charges">TER</option>
                  <option value="morningstar_rating">Morningstar</option>
                  <option value="track_record_years">Ancienneté</option>
                </Select>
              </div>
              {/* « Déc. » / « Crois. » : deux abréviations hors tableau, que la
                  charte réserve aux colonnes, et sans nom accessible — un lecteur
                  d'écran annonçait « Déc. ». La ligne n'a que ~12px de marge à
                  390px, elle ne peut pas porter le mot entier : la flèche seule
                  sur mobile, le mot dès sm, et le nom accessible dans les deux
                  cas. Le bouton passe de 68 à 36px sur mobile, la ligne respire. */}
              <button
                onClick={handleSortDirToggle}
                aria-label={sortDir === "desc" ? "Tri décroissant" : "Tri croissant"}
                title={sortDir === "desc" ? "Tri décroissant" : "Tri croissant"}
                className="flex min-h-8 items-center gap-1.5 px-3 py-1.5 rounded-lg text-label font-medium border transition-colors bg-paper text-ink-2 border-line hover:bg-paper-2"
              >
                <ArrowUpDown size={12} />
                <span className="hidden sm:inline">
                  {sortDir === "desc" ? "Décroissant" : "Croissant"}
                </span>
              </button>
              <button
                onClick={() => setShowFilters((v) => !v)}
                className={`flex min-h-8 items-center gap-1.5 px-3 py-1.5 rounded-lg text-label font-medium border transition-colors ${
                  showFilters ? "bg-accent-soft text-accent-ink border-accent/20" : "bg-paper text-ink-2 border-line hover:bg-paper-2"
                }`}
              >
                <SlidersHorizontal size={12} />
                Filtres
              </button>
            </div>
          </div>

          {/* Table */}
          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
            {loading || parsing ? (
              <div className="flex items-center justify-center h-40 text-muted">
                <span className="w-5 h-5 border-2 border-accent border-t-transparent rounded-full animate-spin" />
              </div>
            ) : funds.length === 0 && emptyBase ? (
              <div className="flex h-40">
                <BaseVideEtat />
              </div>
            ) : funds.length === 0 ? (
              <div className="flex h-40">
                {/* Chaque filtre qui suffirait à sortir du vide est proposé avec ce
                    qu'il rendrait. « Élargissez vos filtres » devant quatre filtres
                    dont un seul bloque revient à demander de deviner lequel. */}
                <EmptyState
                  icon={<Search size={16} />}
                  title="Aucun fonds ne correspond à votre recherche."
                  hint={
                    levees.length
                      ? "Retirer l'un de ces filtres suffit :"
                      : "Élargissez ou réinitialisez vos filtres."
                  }
                  action={
                    levees.length ? (
                      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5">
                        {levees.map(({ chip, count }) => (
                          <button
                            key={`${chip.keys.join(",")}:${chip.label}`}
                            onClick={() => handleRemoveChip(chip)}
                            className="text-accent text-meta font-medium hover:underline"
                          >
                            {chip.label} <span className="text-muted-2 font-normal">· {count} fonds</span>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <button onClick={handleFiltersReset} className="text-accent text-meta font-medium hover:underline">
                        Réinitialiser les filtres
                      </button>
                    )
                  }
                />
              </div>
            ) : (
              <>
                {/* Réponse à une question calculée (« le fonds le moins cher »,
                    « le meilleur Sharpe sur 5 ans »). Le plancher de complétude
                    est relevé exactement quand le tri vient de la PHRASE et pas
                    d'un clic : c'est donc le même signal, et un état jumeau
                    finirait par diverger de celui-ci. */}
                {prioritizeComplete && (
                  <div className="pb-3">
                    <ReponseCalculee
                      funds={funds}
                      total={total}
                      page={page}
                      sortBy={sortBy}
                      sortDir={sortDir}
                      onSelect={setActiveFund}
                    />
                  </div>
                )}
                <div className="border border-line rounded-xl overflow-hidden">
                  <FundTable
                    funds={funds}
                    onRowClick={handleRowClick}
                    activeFundIsin={activeFund}
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={handleColumnSort}
                  />
                </div>
              </>
            )}

            {!loading && !parsing && totalPages > 1 && (
              <div className="flex items-center justify-between px-3 py-3 text-label text-muted">
                <span>{page} / {totalPages}</span>
                {/* 27×27 au doigt, et c'est le SEUL chemin vers les pages 2 à N
                    sur téléphone. Passés à 32, le plancher de la charte, que
                    porte déjà un bouton `sm`. La ligne est en justify-between,
                    les 5 pixels de plus ne poussent rien. */}
                <div className="flex gap-1">
                  <button disabled={page <= 1} onClick={goToPrevPage} className="inline-flex items-center justify-center w-8 h-8 rounded border border-line hover:bg-paper-2 disabled:opacity-40 transition-colors" aria-label="Page précédente">
                    <ArrowLeft size={13} />
                  </button>
                  <button disabled={page >= totalPages} onClick={goToNextPage} className="inline-flex items-center justify-center w-8 h-8 rounded border border-line hover:bg-paper-2 disabled:opacity-40 transition-colors" aria-label="Page suivante">
                    <ChevronRight size={13} />
                  </button>
                </div>
              </div>
            )}
          </div>
          </>)}
        </div>

        {activeFund && (
          <FundPreviewDrawer isin={activeFund} onClose={() => setActiveFund(null)} />
        )}
      </div>

      <SelectionBar onCompare={() => setShowComparison(true)} />
      {showComparison && <ComparisonModal onClose={() => setShowComparison(false)} />}
    </div>
  );
}

export default function RechercheResultatPage() {
  return (
    <Suspense>
      <RechercheInner />
    </Suspense>
  );
}
