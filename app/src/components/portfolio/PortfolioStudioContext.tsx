"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { covarianceMatrix, classCorrelation, alignHeldCorrelation } from "@/lib/correlation";
import {
  COMMISSION_TIE_BREAK_TOL,
  DEFAULT_CONSTRAINTS,
  optimizeAllocation,
  reweightAllocation,
  type AllocationMethod,
  type AllocationResult,
} from "@/lib/optimizer";
import { projectWithContributions } from "@/lib/projection";
import { buildPresentation, profileFromSri, type AllocationPresentation } from "@/lib/allocationRationale";
import {
  profileToConstraints,
  filterUniverse,
  renormalize,
  GEO_TO_REGIONS,
} from "@/lib/profileToConstraints";
import {
  EMPTY_SPEC,
  HORIZON_PAR_DEFAUT,
  horizonEffectif,
  isSpecActive,
  type PortfolioSpec,
} from "@/lib/portfolioSpec";
import { isBriefEmpty, type PortfolioBrief } from "@/lib/portfolioBrief";
import { resetTravail } from "@/lib/dossier";
import { handledRateLimit } from "@/lib/rateLimitClient";
import { lexicalBrief, mergeBriefs } from "@/lib/portfolioBriefLexical";
import { SAMPLE_UNIVERSE, sampleCorrelation, SAMPLE_CONTRACT } from "@/lib/sampleUniverse";
import {
  loadStoredProfile,
  saveStoredProfile,
  isProfileActive,
  EMPTY_PROFILE,
  RISK_LABEL,
  type RichClientProfile,
  type ClientGoal,
} from "@/lib/clientProfile";
import { goalToPlan, pocketSriCap } from "@/lib/goalPlanning";
import { cabinetContract, cabinetScope, loadStoredCabinet } from "@/lib/cabinet";
import {
  describeUniversePolicy,
  effectiveUniverse,
  withCabinetDocument,
} from "@/lib/cabinetPolicy";
import { useCabinet } from "@/components/CabinetProvider";
import { perimetreParDefaut } from "@/lib/gamme/perimetre";
import { libelleUnivers } from "@/lib/portfolioSpec";
import type { ContratGamme } from "@/lib/gamme/donnees";
import { useBrand } from "@/components/BrandProvider";
import {
  STUDIO_SNAPSHOT_KEY,
  serializeSnapshot,
  parseSnapshot,
} from "@/lib/studioSnapshot";
// Types UNIQUEMENT (import type = effacé au build) : le module serveur
// allocationReview importe le SDK Anthropic, qui ne doit pas partir au client.
import type { AllocationReview, ReviewIssue, ReviewClientContext } from "@/lib/allocationReview";

// Contexte de l'atelier Portefeuille : porte TOUT l'état et le moteur d'optimisation,
// monté au niveau du layout /portefeuille pour survivre à la navigation
// entre la page de réglages (/portefeuille) et la page dédiée au
// portefeuille (/portefeuille/resultat). Réutilise le PROFIL CLIENT saisi à l'accueil (même
// formulaire, mêmes données, partagées via le stockage local). Branché sur
// /api/portfolio/optimize (fonds réels du contrat) ; si la base n'est pas
// joignable (dev local sans secrets), repli sur l'univers d'exemple. Interactif :
// après la première génération, tout changement (profil, SRI, zones, exclusions,
// ajouts) relance l'optimisation automatiquement.

const MONTHS_FR = [
  "Janvier", "Février", "Mars", "Avril", "Mai", "Juin",
  "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre",
];

// `RISK_LABEL` vit dans lib/clientProfile, avec le type qu'elle indexe. Le
// réexport posé en même temps n'a jamais eu d'appelant : les deux consommateurs
// (parcours « analyser ») importent directement depuis la source. Retiré.
const ESG_LABEL: Record<string, string> = {
  indifferent: "Indifférent", art8: "Art. 8+", art9: "Art. 9", labelise: "Labellisé",
};

export function shortName(name: string, max = 22): string {
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}

/**
 * Supports imposés du cache, augmentés de ceux qu'un lien entrant vient de poser.
 *
 * Le cache passe en premier (c'est le portefeuille en cours), l'import ensuite,
 * et un ISIN déjà présent n'est jamais dupliqué : c'est le même support, le nom
 * retenu est celui que le cache connaissait.
 */
export function mergeIncluded(
  duCache: { isin: string; name: string }[],
  duLien: { isin: string; name: string }[],
): { isin: string; name: string }[] {
  const vus = new Set(duCache.map((f) => f.isin));
  return [...duCache, ...duLien.filter((f) => !vus.has(f.isin))];
}

function profileSummary(p: RichClientProfile, dropped: number): string {
  const bits: string[] = [];
  bits.push(`Profil ${RISK_LABEL[p.risk_profile ?? "equilibre"] ?? "Équilibré"}`);
  if (p.asset_classes.length) bits.push(`classes : ${p.asset_classes.join(", ")}`);
  if (p.geographies.length) bits.push(`zones : ${p.geographies.join(", ")}`);
  if (p.esg && p.esg !== "indifferent") bits.push(`ESG ${ESG_LABEL[p.esg]}`);
  if (p.max_ter != null) bits.push(`frais max ${p.max_ter} %`);
  if (p.perte_max && p.perte_max !== "illimitee") bits.push(`perte max ${p.perte_max} %`);
  if (dropped > 0) bits.push(`${dropped} fonds écartés par les filtres`);
  return bits.join("  ·  ");
}

// ─── Projets du client : une POCHE par projet ─────────────────────────────────
// Chaque projet est évalué avec SES moyens (capital affecté + épargne mensuelle,
// jamais mis en commun avec les autres projets) et SA poche : une allocation
// dédiée, calibrée sur son horizon et sa priorité (plafond SRI de poche).

/** Poche d'un projet : plafond SRI + profil (μ, σ) de l'allocation dédiée. */
export interface PocketStats {
  sriCap: number;
  mu: number;
  sigma: number;
  /** true = la poche n'a pas pu être calculée (repli sur le portefeuille global). */
  fallback: boolean;
  /** Plafond initial quand il a dû être assoupli faute de fonds assez défensifs. */
  relaxedFrom?: number;
}

// Poche démo : ré-optimise l'univers d'exemple sous le plafond SRI de la poche.
// Renvoie le profil (μ, σ) de l'allocation dédiée, ou null si l'univers restant
// est trop pauvre (le conteneur replie alors sur le portefeuille global).
function demoPocketStats(
  p: RichClientProfile,
  pocketCap: number,
  method: AllocationMethod,
  maxAssetsN: number,
  maxPerFundN: number,
  excludedIsins: string[],
): { mu: number; sigma: number } | null {
  const base = profileToConstraints(p);
  let funds = filterUniverse(SAMPLE_UNIVERSE, {
    maxTer: p.max_ter,
    esg: p.esg,
    geographies: p.geographies,
    sriMax: pocketCap,
    exclude: excludedIsins,
    exclusions: p.exclusions,
  }).funds;
  if (funds.length < 4) {
    // Préférences trop restrictives pour cette poche : on ne garde que le
    // plafond SRI (contrainte de la poche), les exclusions manuelles et les
    // exclusions éthiques (mandat du client, jamais assouplies).
    funds = filterUniverse(SAMPLE_UNIVERSE, {
      sriMax: pocketCap,
      exclude: excludedIsins,
      exclusions: p.exclusions,
    }).funds;
  }
  if (funds.length < 2) return null;
  const res = optimizeAllocation(funds, sampleCorrelation, {
    ...base,
    maxWeightedSri: pocketCap,
    minAssets: Math.min(4, funds.length),
    maxAssets: maxAssetsN,
    maxWeightPerFund: maxPerFundN,
    method,
  });
  if (res.lines.length === 0) return null;
  return { mu: res.expectedReturn, sigma: res.volatility };
}

interface SimilarSuggestion {
  isin: string;
  name: string;
}

interface RemovedInfo {
  isin: string;
  name: string;
  similars: SimilarSuggestion[];
}

type OptimizeApiResponse = {
  allocation: AllocationResult;
  presentation: AllocationPresentation;
  correlations?: { names: string[]; matrix: (number | null)[][] };
  meta?: { droppedByPreferences?: number; universe?: number };
};

// ─── Vérification IA ──────────────────────────────────────────────────────────
// Après le moteur, l'IA relit l'allocation (grille type Finary) et peut demander
// des corrections (exclusions, cibles de classes) que le MOTEUR ré-exécute.
// L'état ci-dessous résume la revue pour l'affichage : verdict, constats,
// corrections appliquées et coût API cumulé (transparence dépense).

export interface AiReviewState {
  status: "done" | "unavailable";
  /** conforme = validé tel quel ; corrige = corrections appliquées par le moteur ;
   *  reserves = corrections demandées mais re-calcul impossible (allocation initiale). */
  verdict?: "conforme" | "corrige" | "reserves";
  /** Constats de la revue — journal des corrections (et signalements « info »). */
  issues: ReviewIssue[];
  /** Corrections appliquées, en clair pour le CGP. */
  corrections: string[];
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  /** Nombre d'appels LLM effectués (1 seul : pas de contre-vérification). */
  calls: number;
  model?: string;
  /** Raison si status = unavailable (clé absente, service en erreur…). */
  error?: string;
}

async function postReview(body: {
  allocation: AllocationResult;
  client: ReviewClientContext;
  engineTargets?: Record<string, number>;
  mustInclude: string[];
}): Promise<AllocationReview> {
  const res = await fetch("/api/portfolio/review", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = (await res.json().catch(() => null)) as { review?: AllocationReview; error?: string } | null;
  if (!res.ok || !j?.review) throw new Error(j?.error ?? "Vérification IA indisponible.");
  return j.review;
}

// ─── Provider ─────────────────────────────────────────────────────────────────

function useStudioState() {
  const [advisor, setAdvisor] = useState("");
  /**
   * Cahier des charges du PORTEFEUILLE (cf. lib/portfolioSpec) : univers,
   * structure, répartition, filtres de sélection, moteur. Un seul objet, à
   * parité avec le profil client — un portefeuille modèle se construit sans
   * dossier client, et le conseiller a le dernier mot sur ce qu'il construit.
   *
   * Univers, du plus large au plus précis :
   *  - insurers + contracts vides → LIBRE (tout l'investissable) [défaut] ;
   *  - insurers seuls             → l'union de tous leurs contrats ;
   *  - contracts « Assureur::Contrat » → l'union de ces contrats ;
   *  - contracts === [SAMPLE_CONTRACT] → univers d'exemple (démo hors-ligne).
   */
  const [spec, setSpecState] = useState<PortfolioSpec>(EMPTY_SPEC);
  const setSpec = useCallback(
    (patch: Partial<PortfolioSpec>) => setSpecState((s) => ({ ...s, ...patch })),
    [],
  );
  const resetSpec = useCallback(() => setSpecState(EMPTY_SPEC), []);
  /** Demande en langage naturel : conservée pour qu'un retour aux réglages
   *  retrouve la phrase qui a produit le portefeuille. */
  const [brief, setBrief] = useState("");
  // Vérification IA post-moteur (revue + corrections) : OFF par défaut, choix
  // produit — la revue coûte cher et n'est pas validée. Activable en posant
  // NEXT_PUBLIC_AI_REVIEW=1 ; sinon on n'appelle pas la route (pas de 503).
  const [aiVerify, setAiVerify] = useState(process.env.NEXT_PUBLIC_AI_REVIEW === "1");
  const [aiReview, setAiReview] = useState<AiReviewState | null>(null);

  // Données CABINET (onglet « Mon cabinet », localStorage) : contrats distribués
  // → sélecteur de contrat direct ; conventions → rémunération sur vrais taux ;
  // nom du cabinet → pré-rempli.
  const { cabinet } = useCabinet();
  const { branding } = useBrand();
  // Gamme produit du cabinet (base locale) : les contrats qu'il distribue. Sans
  // contrat choisi, c'est dans cette gamme que le portefeuille se construit.
  const [gamme, setGamme] = useState<ContratGamme[]>([]);
  useEffect(() => {
    let vivant = true;
    fetch("/api/gamme")
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: ContratGamme[] }) => {
        if (vivant) setGamme(j.data ?? []);
      })
      .catch(() => {});
    return () => {
      vivant = false;
    };
  }, []);
  // Un contrat dont la liste déposée n'a encore aucune UC dans les données
  // n'apporte rien au calcul : on ne le compte pas dans le périmètre par défaut.
  const gammeCles = useMemo(
    () => gamme.filter((g) => !g.listeFichier || g.ucTrouvees > 0).map((g) => g.cle),
    [gamme],
  );
  // Le nom du cabinet (saisi une seule fois, sur la marque) amorce l'auteur du
  // rapport, sans jamais écraser une saisie du conseiller (garde `a.trim()`).
  // Réactif : reflète en direct un changement de nom. On n'impose PLUS de
  // contrat par défaut : l'univers reste LIBRE tant que le conseiller n'a pas
  // choisi un assureur / contrat.
  useEffect(() => {
    const name = branding.orgName.trim();
    if (name) setAdvisor((a) => (a.trim() ? a : name));
  }, [branding.orgName]);
  /**
   * Contrat UNIQUE du périmètre, ou vide. Tout ce qui n'a de sens que pour UN
   * contrat s'y rattache : la convention de rémunération du cabinet, les frais
   * d'enveloppe affichés sur la page résultat, le lien vers l'onglet Frais. Sur
   * un périmètre multi-contrats il n'y a pas un taux à afficher mais plusieurs :
   * on n'en invente aucun.
   */
  const contract = spec.contracts.length === 1 ? spec.contracts[0] : "";
  const convention = useMemo(() => cabinetContract(cabinet, contract), [cabinet, contract]);

  // Profil client synchronisé avec le formulaire (persisté en localStorage).
  const [profile, setProfile] = useState<RichClientProfile>(EMPTY_PROFILE);
  const onProfileChange = useCallback((p: RichClientProfile) => setProfile(p), []);
  /**
   * Pré-remplissage du formulaire de profil depuis la demande en langage
   * naturel. Le formulaire tient son propre état (il est aussi la source du
   * profil partagé) : on lui passe le profil ENTIER à afficher, numéroté pour
   * qu'il sache distinguer deux demandes successives identiques.
   */
  const [profilePatch, setProfilePatch] = useState<{
    id: number;
    data: Partial<RichClientProfile>;
  } | null>(null);

  // Fonds écartés à la main + fonds imposés (ajoutés au départ ou en remplacement).
  const [excluded, setExcluded] = useState<SimilarSuggestion[]>([]);
  const [included, setIncluded] = useState<SimilarSuggestion[]>([]);
  /** ISIN imposés par une navigation entrante — épargnés par la table rase. */
  const parLienRef = useRef<Set<string>>(new Set());
  const [lastRemoved, setLastRemoved] = useState<RemovedInfo | null>(null);
  // ISIN des fonds imposés NON référencés dans le contrat courant : ils reçoivent
  // une pastille « non référencé » et bloquent la génération tant qu'ils ne sont
  // pas retirés. Vide en mode démo (l'univers d'exemple n'a pas de référencement).
  const [unreferencedIsins, setUnreferencedIsins] = useState<Set<string>>(new Set());

  const [presentation, setPresentation] = useState<AllocationPresentation | null>(null);
  const [result, setResult] = useState<AllocationResult | null>(null);
  // Poches par projet (goal.id → plafond SRI + μ/σ de l'allocation dédiée).
  const [pockets, setPockets] = useState<Record<string, PocketStats>>({});
  // Poids simulés par le conseiller (curseurs du plan de Markowitz), en
  // pourcentages ; null = allocation optimale intacte. Remontés ici pour que
  // TOUT le rapport (profil de risque, répartition SRI, projection, projets,
  // exports) suive les curseurs, pas seulement le graphique.
  const [simWeights, setSimWeights] = useState<number[] | null>(null);
  // Options de restitution du dernier calcul (nécessaires pour reconstruire la
  // présentation quand les poids simulés changent).
  const [presOpts, setPresOpts] = useState<Parameters<typeof buildPresentation>[1] | null>(null);
  const [corr, setCorr] = useState<{ names: string[]; matrix: (number | null)[][] } | null>(null);
  const [source, setSource] = useState<"api" | "demo" | null>(null);
  const [summary, setSummary] = useState<string>("");
  const [amountEur, setAmountEur] = useState<number | null>(null);
  const [monthlyEur, setMonthlyEur] = useState<number | null>(null);
  const [spreadMonths, setSpreadMonths] = useState<number | null>(null);
  const [horizon, setHorizon] = useState<number>(HORIZON_PAR_DEFAUT);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pptBusy, setPptBusy] = useState(false);
  const [hasGenerated, setHasGenerated] = useState(false);
  // Le portefeuille généré est mis en cache (sessionStorage) et rejoué au
  // remontage : le conseiller peut quitter la page puis y revenir sans tout
  // refaire. `hydrated` passe à true dès que la tentative de restauration est
  // faite (avec ou sans instantané) — la page de résultats attend ce signal
  // avant de rediriger, pour ne pas renvoyer aux réglages pendant la restitution.
  const [hydrated, setHydrated] = useState(false);

  // Référencement des supports imposés : à chaque changement de périmètre OU de
  // liste imposée, on vérifie côté base lesquels sont réellement référencés dans
  // les contrats retenus — l'UNION, comme l'univers du moteur. Couvre les deux
  // parcours (contrat d'abord → pastille dès l'ajout ; fonds d'abord → pastille
  // dès que le contrat est renseigné). La démo (pas de « :: ») est exemptée.
  // Réseau KO → aucune pastille (fail-open : on ne bloque jamais abusivement la
  // génération).
  useEffect(() => {
    const real = spec.contracts.filter((c) => c.includes("::") && c !== SAMPLE_CONTRACT);
    const isins = included.map((f) => f.isin);
    if (real.length === 0 || isins.length === 0) {
      setUnreferencedIsins((prev) => (prev.size ? new Set() : prev));
      return;
    }
    const ac = new AbortController();
    const qs = new URLSearchParams({ contracts: real.join(";"), isins: isins.join(",") });
    fetch(`/api/portfolio/referencing?${qs.toString()}`, { signal: ac.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("http"))))
      .then((j: { referenced?: string[] }) => {
        const ref = new Set((j.referenced ?? []).map((s) => s.toUpperCase()));
        setUnreferencedIsins(new Set(isins.filter((i) => !ref.has(i.toUpperCase()))));
      })
      .catch(() => {
        if (!ac.signal.aborted) setUnreferencedIsins((prev) => (prev.size ? new Set() : prev));
      });
    return () => ac.abort();
  }, [spec.contracts, included]);

  // Plafond SRI dérivé du profil (tolérance + perte max), pour l'affichage.
  const profileSriCap = useMemo(
    () => profileToConstraints(profile).maxWeightedSri ?? 7,
    [profile],
  );
  const effectiveSri = spec.sriMax ?? profileSriCap;

  // Chaque calcul est numéroté : une réponse obsolète (recalcul déclenché entre
  // temps) est ignorée au lieu d'écraser la plus récente.
  const runIdRef = useRef(0);
  // Signature des entrées du dernier calcul lancé : le recalcul automatique ne
  // se déclenche que si quelque chose a réellement changé depuis.
  const lastSigRef = useRef<string | null>(null);
  const inputsSig = useMemo(
    () => JSON.stringify({ profile, spec, excluded, included, advisor, cabinet, aiVerify }),
    [profile, spec, excluded, included, advisor, cabinet, aiVerify],
  );

  /**
   * Renvoie true quand une allocation a été produite (→ affichage / navigation),
   * false sur erreur ou calcul obsolète.
   *
   * `overrides` sert au lancement depuis la demande en langage naturel : les
   * réglages viennent d'être posés dans l'état, mais React ne les a pas encore
   * propagés au moment où l'on veut calculer. On calcule alors sur les valeurs
   * VOULUES plutôt que d'attendre un rendu, ou pire, de construire sur les
   * anciennes.
   */
  const compute = useCallback(async (
    overrides?: { profile?: RichClientProfile; spec?: PortfolioSpec },
  ): Promise<boolean> => {
    // Garde : un support imposé non référencé dans le contrat bloque la
    // génération (y compris le recalcul auto) tant qu'il n'est pas retiré.
    if (included.some((f) => unreferencedIsins.has(f.isin))) return false;
    const runId = ++runIdRef.current;
    // Le profil de l'état est déjà synchronisé par le formulaire ; on relit le
    // stockage en secours (première génération avant tout onChange).
    const p = overrides?.profile ?? (profile !== EMPTY_PROFILE ? profile : loadStoredProfile());
    // Périmètre de référencement : celui du portefeuille s'il en porte un,
    // sinon celui que le cabinet a posé par défaut (« Mon cabinet » → Univers).
    // Un cabinet qui ne distribue que trois contrats n'a pas à les resélectionner
    // à chaque dossier ; il lui reste à en choisir un autre quand il le veut.
    const spBrut = overrides?.spec ?? spec;
    const sp = (() => {
      const p = perimetreParDefaut(spBrut, cabinetScope(cabinet), gammeCles);
      if (p.origine === "choix" || p.origine === "base") return spBrut;
      return { ...spBrut, insurers: p.insurers, contracts: p.contracts };
    })();

    // Sans profil de risque, `profileToConstraints` applique le niveau médian
    // (RISK_PROFILE_DEFAUT), celui-là même que le formulaire montre sélectionné :
    // l'atelier construit toujours, et ce qui est calculé est ce qui est
    // affiché. Un profil à moitié rempli ne bloque plus rien — c'est le
    // conseiller qui décide quand son recueil d'adéquation est complet.
    // 🛑 La signature porte le cahier des charges BRUT, pas celui qu'on vient
    // d'élargir avec le périmètre du cabinet. `sig` (plus bas) est calculé sur
    // `spec` : y ranger la version dérivée rendrait les deux perpétuellement
    // différentes, et l'atelier relancerait un calcul à chaque rendu.
    lastSigRef.current = JSON.stringify({ profile: p, spec: spBrut, excluded, included, advisor, cabinet, aiVerify });
    setBusy(true);
    setErrorMsg(null);
    setAmountEur(p.amount_eur);
    setMonthlyEur(p.monthly_eur);
    setSpreadMonths(p.spread_months);
    setHorizon(horizonEffectif(sp.horizonYears, p.horizon_years));

    // ── Réglages EFFECTIFS ────────────────────────────────────────────────
    // Règle unique : ce que le conseiller a posé sur le PORTEFEUILLE prime ; le
    // reste est hérité du profil client. C'est ce qui permet de construire un
    // portefeuille modèle sans dossier client, un portefeuille pour un client
    // sans toucher aux réglages, ou n'importe quel mélange des deux.
    //
    // L'horizon du portefeuille, s'il est posé, sert AUSSI à incliner la
    // répartition (croissance / défensif) : sinon le réglage n'aurait d'effet
    // que sur la projection affichée, pas sur ce qui est construit.
    const base = profileToConstraints({
      ...p,
      // SANS valeur par défaut ici, contrairement à la projection : un horizon
      // absent doit rester absent. `horizonSriCap(8)` plafonnerait le SRI à 6,
      // alors qu'un horizon non renseigné ne doit rien plafonner du tout.
      horizon_years: sp.horizonYears ?? p.horizon_years,
    });
    const specTargets = Object.keys(sp.classTargets).length ? renormalize(sp.classTargets) : null;
    const classTargets = specTargets ?? base.classTargets;
    // Structure : `null` = rien n'a été dit, le moteur applique ses propres
    // valeurs. Elles ne sont plus écrites dans les champs, où elles se seraient
    // lues comme des réponses du conseiller.
    const minAssetsN = Math.min(Math.max(sp.minAssets ?? DEFAULT_CONSTRAINTS.minAssets, 2), 10);
    const maxAssetsN = Math.min(Math.max(sp.maxAssets ?? DEFAULT_CONSTRAINTS.maxAssets, minAssetsN), 12);
    const maxPerFundN =
      Math.min(Math.max(sp.maxPerFund ?? DEFAULT_CONSTRAINTS.maxWeightPerFund * 100, 10), 100) / 100;
    // Zones : MÊME RÈGLE que partout ailleurs — ce qui est posé sur le
    // portefeuille prime, le vide hérite du profil. C'était le seul champ à
    // faire l'union des deux, si bien que décocher une zone dans le profil ne
    // la retirait pas quand elle restait cochée côté portefeuille (et
    // réciproquement) : le conseiller ne pouvait pas retirer une zone.
    const geoAll = sp.geoTargets.length > 0 ? sp.geoTargets : p.geographies;
    // ── Politique d'univers du cabinet ────────────────────────────────────
    // Troisième couche, APRÈS la résolution portefeuille → profil, et toujours
    // dans le sens restrictif (cf. lib/cabinetPolicy). Posée ici plutôt que dans
    // `sp` : la remonter dans le cahier des charges ferait passer un plafond de
    // frais maison de 2 % DEVANT un client à 1 %, c'est-à-dire qu'un réglage de
    // confort desserrerait une contrainte d'adéquation.
    const univers = effectiveUniverse(
      {
        terMax: sp.terMax ?? p.max_ter,
        sriMax: sp.sriMax ?? base.maxWeightedSri ?? null,
        esg: sp.esg ?? p.esg,
        exclusions: sp.exclusions.length ? sp.exclusions : p.exclusions,
        managementStyles: sp.managementStyles.length
          ? sp.managementStyles
          : p.management
            ? [p.management]
            : [],
        excludedIsins: excluded.map((f) => f.isin),
      },
      cabinet,
    );
    const sriMax = univers.sriMax;
    const esgEff = univers.esg;
    const terMaxEff = univers.terMax;
    const exclusionsEff = univers.exclusions;
    const stylesEff = univers.managementStyles;
    const mustIsins = included.map((f) => f.isin);
    const excludedIsins = univers.excludedIsins;

    const now = new Date();
    const asOfLabel = `${MONTHS_FR[now.getMonth()]} ${now.getFullYear()}`;
    // Libellé de l'univers (démo / repli hors-ligne) : le contrat quand il est
    // seul, sinon ce qui décrit le périmètre sans mentir. En ligne, la
    // présentation API pose son propre libellé (« Univers libre » en mode libre).
    const contractName =
      sp.contracts.length > 0 || sp.insurers.length > 0
        ? libelleUnivers(sp.contracts, sp.insurers)
        : "Univers d'exemple";
    const profileLabel = p.risk_profile ? RISK_LABEL[p.risk_profile] : undefined;

    // Construit la query d'optimisation ; les poches réutilisent le même
    // constructeur avec leur propre plafond SRI (et sans fonds imposés).
    const buildQs = (maxSriParam: number | null, sriMaxParam: number | null, must: string[]) => {
      const qs = new URLSearchParams({
        min: String(minAssetsN),
        max: String(maxAssetsN),
        perFund: String(Math.round(maxPerFundN * 100)),
      });
      // Périmètre : les contrats l'emportent sur les assureurs (plus précis).
      // Séparateur « ; » : les noms de contrats contiennent des virgules.
      if (sp.contracts.length) qs.set("contracts", sp.contracts.join(";"));
      else if (sp.insurers.length) qs.set("insurers", sp.insurers.join(";"));
      const targets = Object.entries(classTargets ?? {})
        .filter(([, v]) => (v ?? 0) > 0)
        .map(([k, v]) => `${k}:${v}`)
        .join(",");
      if (targets) qs.set("targets", targets);
      if (maxSriParam != null) qs.set("maxSri", String(maxSriParam));
      // Plancher de la bande du profil (« Offensif : SRI 4–6 » → ≥ 4,5), clampé au
      // plafond effectif du run (un override conseiller plus bas referme la
      // bande par le haut : la capacité prime sur l'appétence).
      const minSriParam = base.minWeightedSri ?? null;
      if (minSriParam != null) {
        qs.set("minSri", String(maxSriParam != null ? Math.min(minSriParam, maxSriParam) : minSriParam));
      }
      if (sriMaxParam != null) qs.set("sriMax", String(sriMaxParam));
      // Perte maximale déclarée : le SRI est une échelle de volatilité, il ne
      // répond pas à « quelle baisse supportez-vous ». On envoie la réponse
      // telle quelle, confrontée en aval à la pire baisse subie par chaque
      // support. « Sans limite » ne pose aucune contrainte.
      if (p.perte_max && p.perte_max !== "illimitee") qs.set("ddMax", p.perte_max);
      // Zones à couvrir : celles du profil client + celles du portefeuille.
      if (geoAll.length) qs.set("geo", geoAll.join(","));
      // Bandes DURES par classe posées par le conseiller (JSON compact).
      const bandsClean = Object.fromEntries(
        Object.entries(sp.classBands).filter(([, b]) => b && (b.min != null || b.max != null)),
      );
      if (Object.keys(bandsClean).length) qs.set("bands", JSON.stringify(bandsClean));
      // Préférence de couverture de devise (tilt doux).
      if (sp.preferHedged) qs.set("hedged", "1");
      if (esgEff === "art8" || esgEff === "art9" || esgEff === "labelise") qs.set("esg", esgEff);
      if (stylesEff.length) qs.set("styles", stylesEff.join(","));
      // Exclusions éthiques (armes, tabac, fossiles…) : contrainte de mandat
      // appliquée par le moteur, jamais assouplie.
      if (exclusionsEff.length) qs.set("exclusions", exclusionsEff.join(","));
      if (terMaxEff != null) qs.set("terMax", String(terMaxEff));
      // Seuils de qualité du véhicule posés par le cabinet. Absents, le moteur
      // garde les siens (trois ans, 50 M€) : ce sont des planchers de place,
      // pas des réglages neutres qu'on pourrait laisser à zéro.
      if (univers.minAum != null) qs.set("minAum", String(univers.minAum));
      if (univers.minTrackRecord != null) qs.set("minTrack", String(univers.minTrackRecord));
      if (must.length) qs.set("must", must.join(","));
      if (excludedIsins.length) qs.set("exclude", excludedIsins.join(","));
      if (advisor.trim()) qs.set("advisor", advisor.trim());
      // Profil MIF retenu par le conseiller. Sans lui, le service déduit un
      // libellé du SRI réalisé, sur une échelle qui n'est PAS celle du
      // formulaire : « Équilibré » (SRI 3–4) revenait annoncé « Modéré » dès que
      // l'allocation se posait sous 3,5. On envoie donc le profil DEMANDÉ, seul
      // libellé que le CGP a choisi.
      if (profileLabel) qs.set("profile", profileLabel);
      if (sp.method !== "sharpe") qs.set("method", sp.method);
      if (sp.retroTilt) qs.set("retro", "1");
      // Convention du cabinet pour ce contrat : le taux UC remplace l'estimation.
      if (convention?.ucRetroShare != null) {
        qs.set("ucShare", String(Math.round(convention.ucRetroShare * 10000) / 100));
      }
      qs.set("asOf", asOfLabel);
      return qs;
    };

    // Projets valides → plafond SRI de leur poche.
    const goalRows = p.goals
      .map((g) => ({ g, plan: goalToPlan(g) }))
      .filter((x): x is { g: ClientGoal; plan: NonNullable<ReturnType<typeof goalToPlan>> } => x.plan !== null)
      .map(({ g, plan }) => ({
        g,
        plan,
        cap: pocketSriCap(plan.years, g.priority, sriMax),
        // Poche identique au portefeuille global → pas de recalcul.
        sameAsGlobal: sriMax != null ? pocketSriCap(plan.years, g.priority, sriMax) === sriMax : pocketSriCap(plan.years, g.priority, sriMax) >= 7,
      }));

    // 1) Base réelle : /api/portfolio/optimize (contrat, assureur ou univers
    //    libre). Seul l'univers d'EXEMPLE explicite court-circuite l'API. Si la
    //    base n'est pas joignable, on retombe sur l'univers de démo (repli).
    let api: OptimizeApiResponse | null = null;
    const demoOnly = sp.contracts.length === 1 && sp.contracts[0] === SAMPLE_CONTRACT;
    if (!demoOnly) {
      try {
        const res = await fetch(`/api/portfolio/optimize?${buildQs(base.maxWeightedSri ?? null, sriMax, mustIsins).toString()}`);
        if (res.ok) {
          api = (await res.json()) as OptimizeApiResponse;
        } else if (res.status < 500) {
          // La base répond mais REFUSE (ex. univers insuffisant après filtres) :
          // on affiche la raison au lieu de basculer sur l'univers d'exemple.
          const j = (await res.json().catch(() => null)) as { error?: string; detail?: string } | null;
          if (runId !== runIdRef.current) return false;
          setErrorMsg(j?.detail || j?.error || "Optimisation impossible avec ces réglages.");
          setBusy(false);
          setHasGenerated(true);
          return false;
        }
        // 5xx : la base est en PANNE (ou absente) — même traitement qu'une base injoignable : repli démo.
        // Sans cette branche, le mode local affichait « Optimisation
        // impossible » au lieu de démontrer l'atelier sur l'univers d'exemple.
      } catch {
        /* base non joignable → repli démo ci-dessous */
      }
    }
    if (runId !== runIdRef.current) return false; // un recalcul plus récent a pris la main

    if (api) {
      let alloc = api;

      // ── Vérification IA (post-moteur) ────────────────────────────────────
      // Un SEUL appel : l'IA relit l'allocation et, si elle demande des
      // corrections (exclusions / cibles), le MOTEUR est ré-exécuté avec ces
      // contraintes — le CGP reçoit un portefeuille déjà corrigé, pas des
      // recommandations. Pas de contre-vérification (latence et coût divisés
      // par deux) ; toute erreur IA laisse l'allocation intacte.
      let reviewState: AiReviewState | null = null;
      if (aiVerify) {
        const clientCtx: ReviewClientContext = {
          age: p.age,
          horizonYears: p.horizon_years,
          objectif: p.objectif,
          riskProfile: p.risk_profile,
          perteMax: p.perte_max,
          incomeNeed: p.income_need,
          esg: p.esg,
          geographies: p.geographies,
          exclusions: p.exclusions,
        };
        try {
          const first = await postReview({
            allocation: alloc.allocation,
            client: clientCtx,
            engineTargets: classTargets as Record<string, number> | undefined,
            mustInclude: mustIsins,
          });
          let verdict: NonNullable<AiReviewState["verdict"]> = "conforme";
          const corrections: string[] = [];

          if (first.verdict === "a_corriger") {
            const qs2 = buildQs(base.maxWeightedSri ?? null, sriMax, mustIsins);
            if (first.actions.exclude.length) {
              qs2.set("exclude", [...excludedIsins, ...first.actions.exclude].join(","));
              const names = first.actions.exclude.map(
                (i) => alloc.allocation.lines.find((l) => l.isin === i)?.name ?? i,
              );
              corrections.push(`Fonds écartés : ${names.join(", ")}`);
            }
            if (first.actions.classTargets) {
              const entries = Object.entries(first.actions.classTargets).filter(([, v]) => (v ?? 0) > 0);
              qs2.set("targets", entries.map(([k, v]) => `${k}:${v}`).join(","));
              corrections.push(`Cibles ajustées : ${entries.map(([k, v]) => `${k} ${v} %`).join(", ")}`);
            }
            const res2 = await fetch(`/api/portfolio/optimize?${qs2.toString()}`);
            if (res2.ok) {
              alloc = (await res2.json()) as OptimizeApiResponse;
              verdict = "corrige";
            } else {
              verdict = "reserves";
              corrections.push(
                "Correction impossible avec l'univers de ce contrat : allocation initiale conservée.",
              );
            }
          }
          reviewState = {
            status: "done", verdict, issues: first.issues, corrections,
            costUsd: first.usage.costUsd, inputTokens: first.usage.inputTokens,
            outputTokens: first.usage.outputTokens, calls: 1, model: first.model,
          };
        } catch (e) {
          reviewState = {
            status: "unavailable", issues: [], corrections: [],
            costUsd: 0, inputTokens: 0, outputTokens: 0, calls: 0,
            error: e instanceof Error ? e.message : "Vérification IA indisponible.",
          };
        }
      }
      // La revue n'est PAS montrée au CGP (le portefeuille arrive déjà
      // corrigé) : trace console pour l'équipe — verdict, constats, coût.
      if (reviewState) console.info("[vérification IA]", reviewState);
      if (runId !== runIdRef.current) return false;
      setAiReview(reviewState);
      setResult(alloc.allocation);
      setPresentation(alloc.presentation);
      setSimWeights(null); // nouvelle allocation → simulation remise à zéro
      setPresOpts({
        contractName,
        universeSize: alloc.meta?.universe ?? alloc.allocation.lines.length,
        advisorName: advisor.trim() || null,
        asOfLabel,
        profileLabel: profileLabel ?? profileFromSri(alloc.allocation.weightedSri),
      });
      setCorr(
        alloc.correlations
          ? { names: alloc.correlations.names, matrix: alloc.correlations.matrix }
          : null,
      );
      setSource("api");
      setSummary(profileSummary(p, alloc.meta?.droppedByPreferences ?? 0));
      setBusy(false);
      setHasGenerated(true);

      // Poches par projet : une optimisation dédiée par plafond SRI de poche, en
      // tâche de fond (les cartes se précisent quand les poches arrivent). Échec
      // d'une poche → repli global, signalé.
      void (async () => {
        const globalStats = { mu: alloc.allocation.expectedReturn, sigma: alloc.allocation.volatility };
        const capMax = sriMax ?? 7;
        const entries = await Promise.all(
          goalRows.map(async ({ g, cap, sameAsGlobal }) => {
            if (sameAsGlobal) {
              return [g.id, { sriCap: cap, ...globalStats, fallback: false } satisfies PocketStats] as const;
            }
            // Assouplissement cran par cran si l'univers manque de fonds assez
            // défensifs (ex. plafond 1 sur un contrat sans monétaire) — sans
            // jamais dépasser le plafond global du client.
            for (let c = cap; c <= capMax; c++) {
              try {
                const r = await fetch(`/api/portfolio/optimize?${buildQs(c, c, []).toString()}`);
                if (!r.ok) continue;
                const j = (await r.json()) as OptimizeApiResponse;
                const entry: PocketStats = {
                  sriCap: c,
                  mu: j.allocation.expectedReturn,
                  sigma: j.allocation.volatility,
                  fallback: false,
                  ...(c > cap ? { relaxedFrom: cap } : {}),
                };
                return [g.id, entry] as const;
              } catch {
                break; // réseau indisponible : inutile d'insister
              }
            }
            return [g.id, { sriCap: cap, ...globalStats, fallback: true } satisfies PocketStats] as const;
          }),
        );
        if (runId !== runIdRef.current) return;
        setPockets(Object.fromEntries(entries));
      })();
      return true;
    }

    // 2) Repli démo : même pipeline, univers d'exemple côté navigateur, avec les
    // mêmes réglages effectifs (portefeuille par-dessus profil).
    // Pas d'exclusions sectorielles ici : l'univers d'exemple ne porte ni
    // esg_exclusions ni labels — les appliquer viderait la démo.
    const filterOpts = {
      maxTer: terMaxEff,
      esg: esgEff,
      managementStyles: stylesEff,
      geographies: geoAll,
      sriMax,
      exclude: excludedIsins,
      exclusions: exclusionsEff,
    };
    const notes: string[] = [];
    let geoActive = geoAll.length > 0;
    let filtered = filterUniverse(SAMPLE_UNIVERSE, filterOpts);
    if (filtered.funds.length < 4 && geoActive) {
      const retry = filterUniverse(SAMPLE_UNIVERSE, { ...filterOpts, geographies: [] });
      if (retry.funds.length >= 4) {
        filtered = retry;
        geoActive = false;
        notes.push("Zones géographiques trop restrictives sur l'univers d'exemple : contrainte levée pour préserver la diversification.");
      }
    }
    if (filtered.funds.length < 4) {
      // Comme côté API : les exclusions éthiques survivent au repli.
      const bare = filterUniverse(SAMPLE_UNIVERSE, { exclude: excludedIsins, exclusions: exclusionsEff });
      filtered = bare;
      geoActive = false;
      notes.push("Filtres du profil trop restrictifs sur l'univers d'exemple : portefeuille calculé sur l'univers complet.");
    }
    // Les fonds imposés restent dans l'univers même si un filtre les écarte.
    const universe = [...filtered.funds];
    const excludedSet = new Set(excludedIsins);
    for (const isin of mustIsins) {
      if (excludedSet.has(isin) || universe.some((f) => f.isin === isin)) continue;
      const f = SAMPLE_UNIVERSE.find((x) => x.isin === isin);
      if (f) universe.push(f);
    }

    const res = optimizeAllocation(universe, sampleCorrelation, {
      ...base,
      classTargets,
      maxWeightedSri: sriMax,
      minAssets: Math.min(minAssetsN, universe.length),
      maxAssets: maxAssetsN,
      maxWeightPerFund: maxPerFundN,
      mustInclude: mustIsins,
      method: sp.method,
      commissionTieBreak: sp.retroTilt ? COMMISSION_TIE_BREAK_TOL : 0,
      // Bandes DURES par classe + préférence devise (mêmes leviers que la voie API).
      classBands: Object.keys(sp.classBands).length ? sp.classBands : undefined,
      preferHedged: sp.preferHedged,
      // Chaque zone demandée doit être représentée (tant que le filtre géo est actif).
      coverRegions: geoActive
        ? geoAll
            .map((g) => ({ zone: g, regions: GEO_TO_REGIONS[g] ?? [] }))
            .filter((z) => z.regions.length > 0)
        : undefined,
    });
    res.notes.unshift(...notes);

    const demoPresOpts = {
      contractName,
      universeSize: universe.length,
      advisorName: advisor.trim() || null,
      asOfLabel,
      profileLabel: profileLabel ?? profileFromSri(res.weightedSri),
    };
    const pres = buildPresentation(res, demoPresOpts);

    if (runId !== runIdRef.current) return false;
    setAiReview(null); // pas de vérification IA sur l'univers d'exemple
    setResult(res);
    setPresentation(pres);
    setSimWeights(null); // nouvelle allocation → simulation remise à zéro
    setPresOpts(demoPresOpts);
    setCorr({
      names: res.lines.map((l) => l.name),
      matrix: res.lines.map((a) => res.lines.map((b) => (a.isin === b.isin ? 1 : sampleCorrelation(a.isin, b.isin)))),
    });
    setSource("demo");
    setSummary(profileSummary(p, filtered.dropped));

    // Poches par projet sur l'univers d'exemple (synchrone), avec le même
    // assouplissement cran par cran que la voie API.
    const demoGlobal = { mu: res.expectedReturn, sigma: res.volatility };
    const demoCapMax = sriMax ?? 7;
    const pocketMap: Record<string, PocketStats> = {};
    for (const { g, cap, sameAsGlobal } of goalRows) {
      if (sameAsGlobal) {
        pocketMap[g.id] = { sriCap: cap, ...demoGlobal, fallback: false };
        continue;
      }
      let entry: PocketStats | null = null;
      for (let c = cap; c <= demoCapMax && !entry; c++) {
        const stats = demoPocketStats(p, c, sp.method, maxAssetsN, maxPerFundN, excludedIsins);
        if (stats) {
          entry = { sriCap: c, ...stats, fallback: false, ...(c > cap ? { relaxedFrom: cap } : {}) };
        }
      }
      pocketMap[g.id] = entry ?? { sriCap: cap, ...demoGlobal, fallback: true };
    }
    setPockets(pocketMap);
    setBusy(false);
    setHasGenerated(true);
    return true;
  }, [profile, spec, excluded, included, advisor, cabinet, convention, unreferencedIsins, aiVerify, gammeCles]);

  // Restauration du portefeuille mis en cache, une seule fois au montage. On
  // rejoue l'instantané (résultat + réglages) puis on aligne `lastSigRef` sur la
  // signature des entrées restaurées — cabinet LU DIRECTEMENT du localStorage
  // (le CabinetProvider ne l'a pas encore rechargé au premier rendu) — pour que
  // le recalcul automatique ne se déclenche pas juste après la restitution. Le
  // débounce de 400 ms absorbe le bref état « cabinet vide » du premier rendu.
  useEffect(() => {
    try {
      const snap = typeof window !== "undefined"
        ? parseSnapshot(sessionStorage.getItem(STUDIO_SNAPSHOT_KEY))
        : null;
      if (snap) {
        setResult(snap.result);
        setPresentation(snap.presentation);
        setPresOpts(snap.presOpts);
        setCorr(snap.corr);
        setSource(snap.source);
        setSummary(snap.summary);
        setAmountEur(snap.amountEur);
        setMonthlyEur(snap.monthlyEur ?? null);
        setSpreadMonths(snap.spreadMonths ?? null);
        setHorizon(snap.horizon);
        setSimWeights(snap.simWeights);
        setPockets(snap.pockets);
        setAiReview(snap.aiReview);
        setProfile(snap.profile);
        setSpecState(snap.spec);
        setBrief(snap.brief);
        setExcluded(snap.excluded);
        // Les supports imposés par un lien entrant (?isins=, depuis le screener)
        // sont posés par la page AVANT cette restauration : les effets d'un
        // enfant s'exécutent avant ceux de son parent. Les écraser faisait
        // disparaître en silence la sélection que le conseiller venait de faire,
        // dès lors qu'un portefeuille traînait en cache. On fusionne : le cache
        // d'abord, l'import ensuite, sans doublon.
        setIncluded((imposesParLeLien) =>
          mergeIncluded(snap.included, imposesParLeLien),
        );
        setAdvisor(snap.advisor);
        // Un instantané pré-correctif peut porter aiVerify=true : on le neutralise
        // si la feature n'est pas activée, sinon la review 503 ressurgirait.
        const snapAiVerify = snap.aiVerify && process.env.NEXT_PUBLIC_AI_REVIEW === "1";
        setAiVerify(snapAiVerify);
        setHasGenerated(true);
        lastSigRef.current = JSON.stringify({
          profile: snap.profile, spec: snap.spec, excluded: snap.excluded,
          included: snap.included, advisor: snap.advisor,
          cabinet: loadStoredCabinet(), aiVerify: snapAiVerify,
        });
      }
    } catch {
      /* cache illisible : on repart d'une page vierge */
    }
    setHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Écrit l'instantané du portefeuille généré à chaque changement (après
  // hydratation, et seulement s'il y a un résultat) : c'est ce qui survit à la
  // sortie de page.
  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    if (!hasGenerated || !result || !presentation) return;
    try {
      sessionStorage.setItem(STUDIO_SNAPSHOT_KEY, serializeSnapshot({
        result, presentation, presOpts, corr, source, summary, amountEur, monthlyEur, spreadMonths, horizon,
        simWeights, pockets, aiReview, profile, spec, brief, excluded, included,
        advisor, aiVerify,
      }));
    } catch {
      /* quota / mode privé : la persistance est un confort, jamais bloquant */
    }
  }, [
    hydrated, hasGenerated, result, presentation, presOpts, corr, source, summary,
    amountEur, monthlyEur, spreadMonths, horizon, simWeights, pockets, aiReview, profile, spec, brief,
    excluded, included, advisor, aiVerify,
  ]);

  // Recalcul automatique (débouncé) après la première génération : jouer avec le
  // SRI, les zones géographiques, les frais, l'ESG ou la composition met le
  // résultat à jour tout seul.
  useEffect(() => {
    if (!hasGenerated) return;
    if (lastSigRef.current === inputsSig) return; // rien n'a changé depuis le dernier calcul
    const t = setTimeout(() => { void compute(); }, 400);
    return () => clearTimeout(t);
  }, [compute, inputsSig, hasGenerated]);

  // ─── Demande en langage naturel ─────────────────────────────────────────────
  // Le CGP décrit son dossier en une phrase ; on en tire le profil client ET les
  // réglages du portefeuille, on remplit les deux blocs, et on construit dans la
  // foulée. Il ne reste qu'à ajuster ce qui doit l'être : rien à ressaisir.

  const [briefBusy, setBriefBusy] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);
  /**
   * Lecture obtenue SANS le modèle. Ce n'est pas une erreur — les blocs sont
   * remplis — mais le CGP doit savoir que la lecture s'est faite au mot à mot,
   * et donc relire avant de construire. Séparé de `briefError`, qui annonce un
   * échec dont il ne peut rien tirer.
   */
  const [briefNotice, setBriefNotice] = useState<string | null>(null);

  /**
   * Applique un brief puis construit. Le calcul reçoit les valeurs VOULUES en
   * paramètre : React n'a pas encore propagé l'état au moment où l'on part, et
   * construire sur les anciens réglages produirait un portefeuille qui ne
   * correspond pas à ce que l'écran affiche.
   */
  const applyBrief = useCallback(
    async (b: PortfolioBrief, text: string, build = true): Promise<boolean> => {
      // TABLE RASE, puis la phrase remplit (cf. lib/dossier). Un prompt ouvre un
      // autre sujet : tout ce qui restait du précédent — profil, réglages,
      // supports imposés, fonds écartés, portefeuille construit, sélection,
      // recherche — est effacé avant d'appliquer ce qui vient d'être lu.
      //
      // Sans ça, un « client averse au risque » héritait de la tolérance à
      // −20 %, du réflexe de renforcer à la baisse, des actions et du private
      // equity, et des émergents du dossier de la veille. Aucune de ces valeurs
      // n'était visible (sections repliées) et toutes faussaient le résultat.
      //
      // Une lecture VIDE ne déclenche rien : une phrase dont rien ne se lit
      // n'ouvre aucun sujet, elle n'en a donc aucun à fermer. Effacer ici
      // détruirait le travail en place au profit de rien du tout.
      const aLu =
        Object.keys(b.profile).length > 0 || Object.keys(b.portfolio).length > 0;
      if (aLu) resetTravail();

      const base = aLu ? EMPTY_PROFILE : profile !== EMPTY_PROFILE ? profile : loadStoredProfile();
      const mergedProfile: RichClientProfile = { ...base, ...b.profile };
      const mergedSpec: PortfolioSpec = { ...(aLu ? EMPTY_SPEC : spec), ...b.portfolio };

      setBrief(text);
      setProfile(mergedProfile);
      saveStoredProfile(mergedProfile);
      // Le formulaire tient son propre état : on lui passe le profil ENTIER et
      // non les seuls champs lus, sinon les cases du sujet précédent resteraient
      // cochées à l'écran alors que le profil qui part au moteur ne les porte
      // plus — deux vérités pour un même dossier, dont une seule visible.
      setProfilePatch({ id: (profilePatch?.id ?? 0) + 1, data: mergedProfile });
      setSpecState(mergedSpec);
      if (aLu) {
        // On garde les supports arrivés par une navigation explicite : la
        // demande décrit le CLIENT, elle ne renie pas les fonds qu'on vient de
        // choisir au screener.
        setIncluded((prev) => prev.filter((f) => parLienRef.current.has(f.isin)));
        setExcluded([]);
      }
      // `build: false` : la demande vient d'une autre page (landing), elle a
      // rempli les deux blocs et s'arrête là. Construire d'office sur une phrase
      // écrite avant même d'être entré dans l'atelier emmènerait le CGP sur un
      // résultat qu'il n'a pas demandé, et sur des réglages qu'il n'a pas vus.
      if (!build) return true;
      return compute({ profile: mergedProfile, spec: mergedSpec });
    },
    [profile, spec, profilePatch, compute],
  );

  /**
   * Demande complète : lecture de la phrase, puis construction. `resolveSpec`
   * rattache les noms cités (« chez Generali », « sur Himalia ») au référentiel
   * chargé par l'écran — ni le lexique ni le modèle ne connaissent les clés de
   * la base.
   *
   * DEUX ÉTAGES, comme la recherche et les simulateurs :
   *   1. `lexicalBrief` — ce qui est explicitement écrit, sans réseau ni jeton ;
   *   2. le modèle — il comprend les tournures que le lexique n'attrape pas, et
   *      écrase champ par champ ce qu'il a réellement lu.
   *
   * L'atelier était le seul onglet à n'avoir que l'étage 2 : une clé absente ou
   * un quota atteint rendaient les deux blocs vides devant un CGP qui venait
   * d'écrire son dossier. Le modèle enrichit désormais une lecture qui tient
   * debout sans lui.
   */
  const runBrief = useCallback(
    async (
      text: string,
      resolveSpec?: (s: Partial<PortfolioSpec>) => Partial<PortfolioSpec>,
      build = true,
    ): Promise<boolean> => {
      const t = text.trim();
      if (!t || briefBusy) return false;
      setBriefBusy(true);
      setBriefError(null);
      setBriefNotice(null);

      const plancher = lexicalBrief(t);
      const applique = (b: PortfolioBrief, construire: boolean) =>
        applyBrief(
          { profile: b.profile, portfolio: resolveSpec ? resolveSpec(b.portfolio) : b.portfolio },
          t,
          construire,
        );

      /**
       * Le modèle n'a pas répondu et le CGP n'y peut rien. Plutôt que deux blocs
       * vides, on applique ce que la phrase disait explicitement.
       *
       * On ne CONSTRUIT jamais sur cette lecture seule : elle est partielle par
       * construction, et emmener le conseiller sur un résultat qu'il n'a pas pu
       * relire serait pire que de le laisser devant des champs remplis. D'où le
       * retour `!build` — la demande de remplissage (landing) a bien abouti,
       * celle de construction (bouton) non, et l'appelant ne navigue pas.
       */
      const degrade = async (): Promise<boolean> => {
        if (isBriefEmpty(plancher)) {
          // Dit ce qui s'est passé, puis ce qu'il reste à faire. L'écran pose
          // en plus un bouton « Réessayer » : la panne est presque toujours
          // passagère, et sans lui la phrase ne laissait qu'une consigne à
          // exécuter à la main.
          setBriefError("Demande non lue. Renseignez les blocs ci-dessous.");
          return false;
        }
        await applique(plancher, false);
        setBriefNotice("Demande lue mot à mot. Vérifiez les blocs, puis construisez.");
        return !build;
      };

      try {
        const res = await fetch("/api/portfolio/brief", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: t }),
        });
        if (!res.ok) {
          // Le quota d'abord, avant tout jugement sur la demande : une 429 ne
          // vise PAS la demande, elle est bonne. Deux conséquences.
          //
          // La fenêtre dédiée (RateLimitDialog, montée au layout) est la seule
          // voix du produit sur les crédits épuisés : on la déclenche ici comme
          // le font déjà la recherche et le profil client, au lieu d'un message
          // maison. Sans elle, le conseiller lisait « rate_limited » à l'écran —
          // le limiteur met le code machine dans `error`, là où les routes
          // mettent une phrase française, et on affichait `error` sans regarder.
          //
          // Puis on retombe sur le lexique : la phrase est lue mot à mot plutôt
          // que perdue. Le quota est déjà annoncé par la fenêtre, l'écran ne le
          // répète pas.
          if (await handledRateLimit(res)) return degrade();
          const j = (await res.json().catch(() => null)) as
            | { error?: string; message?: string }
            | null;
          // Une 4xx vise la demande elle-même (vide, illisible) : le serveur sait
          // quoi dire, et le lexique n'aurait rien lu de plus. Une 5xx est une
          // panne de notre côté : c'est là que le plancher prend le relais.
          if (res.status < 500 && j?.error) {
            setBriefError(j.message ?? j.error);
            return false;
          }
          return degrade();
        }
        const brief = (await res.json()) as PortfolioBrief;
        return applique(mergeBriefs(plancher, brief), build);
      } catch {
        return degrade();
      } finally {
        setBriefBusy(false);
      }
    },
    [briefBusy, applyBrief],
  );

  // ─── Retrait / ajout de fonds ───────────────────────────────────────────────

  /**
   * Repartir de zéro : l'atelier entier revient à ses valeurs par défaut.
   *
   * Distinct de `resetSpec`, qui ne vide que les réglages du portefeuille et
   * laisse le client en place — c'est le geste « je change ce que je construis
   * pour ce client-là ». Ici c'est « autre sujet » : le portefeuille produit
   * disparaît avec, et le travail des autres onglets aussi (`resetTravail`).
   *
   * `hasGenerated` repasse à false pour que le recalcul automatique ne se
   * déclenche pas sur un atelier qu'on vient de vider.
   */
  const resetAll = useCallback(() => {
    resetTravail();
    setProfile(EMPTY_PROFILE);
    saveStoredProfile(EMPTY_PROFILE);
    setProfilePatch((p) => ({ id: (p?.id ?? 0) + 1, data: EMPTY_PROFILE }));
    setSpecState(EMPTY_SPEC);
    setBrief("");
    setBriefError(null);
    setBriefNotice(null);
    parLienRef.current.clear();
    setIncluded([]);
    setExcluded([]);
    setLastRemoved(null);
    setResult(null);
    setPresentation(null);
    setPresOpts(null);
    setCorr(null);
    setSource(null);
    setSummary("");
    setAmountEur(null);
    setMonthlyEur(null);
    setSpreadMonths(null);
    setHorizon(HORIZON_PAR_DEFAUT);
    setSimWeights(null);
    setPockets({});
    setAiReview(null);
    setErrorMsg(null);
    setHasGenerated(false);
    lastSigRef.current = null;
  }, []);

  /** L'atelier porte-t-il un travail ? (sinon rien à réinitialiser) */
  const hasWork = hasGenerated || isProfileActive(profile) || isSpecActive(spec) || brief.trim() !== "";

  const linesIsins = useMemo(() => new Set((result?.lines ?? []).map((l) => l.isin)), [result]);

  function removeFund(isin: string) {
    const line = result?.lines.find((l) => l.isin === isin);
    const name = line?.name ?? isin;
    setExcluded((prev) => (prev.some((f) => f.isin === isin) ? prev : [...prev, { isin, name }]));
    setIncluded((prev) => prev.filter((f) => f.isin !== isin));
    setLastRemoved({ isin, name, similars: [] });

    // Suggestions de remplacement « similaire » : base réelle si branchée,
    // sinon heuristique locale (même classe d'actifs, volatilité proche).
    if (source === "api") {
      fetch(`/api/fonds/${isin}/similar?limit=3`)
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { data?: { isin: string; name: string }[] } | null) => {
          const sims = (j?.data ?? []).map((f) => ({ isin: f.isin, name: f.name }));
          setLastRemoved((cur) => (cur && cur.isin === isin ? { ...cur, similars: sims } : cur));
        })
        .catch(() => {});
    } else {
      const ref = SAMPLE_UNIVERSE.find((f) => f.isin === isin);
      const inLines = new Set((result?.lines ?? []).map((l) => l.isin));
      const alreadyOut = new Set(excluded.map((f) => f.isin));
      const sims = SAMPLE_UNIVERSE
        .filter((f) => f.isin !== isin && !inLines.has(f.isin) && !alreadyOut.has(f.isin) && f.assetClass === ref?.assetClass)
        .sort((a, b) => Math.abs(a.volatility - (ref?.volatility ?? 0)) - Math.abs(b.volatility - (ref?.volatility ?? 0)))
        .slice(0, 3)
        .map((f) => ({ isin: f.isin, name: f.name }));
      setLastRemoved({ isin, name, similars: sims });
    }
  }

  /**
   * Impose un support au portefeuille.
   *
   * `parLien` marque ceux qui arrivent d'une NAVIGATION explicite (la barre de
   * sélection du screener, `/portefeuille?isins=…`). Ils survivent à la table
   * rase d'une demande écrite, contrairement à tout le reste : ce ne sont pas
   * des reliquats d'un autre dossier, c'est un geste que le conseiller vient de
   * faire, quelques secondes plus tôt. Sans cette distinction, choisir trois
   * fonds puis décrire son client les effaçait — de la ressaisie pure.
   *
   * Le bouton « Réinitialiser », lui, les emporte comme le reste : c'est le
   * geste qui dit explicitement « je repars de zéro ».
   */
  function includeFund(isin: string, name: string, parLien = false) {
    if (parLien) parLienRef.current.add(isin);
    setExcluded((prev) => prev.filter((f) => f.isin !== isin));
    setIncluded((prev) => (prev.some((f) => f.isin === isin) ? prev : [...prev, { isin, name }]));
    setLastRemoved(null);
  }

  function restoreFund(isin: string) {
    setExcluded((prev) => prev.filter((f) => f.isin !== isin));
    setLastRemoved((cur) => (cur && cur.isin === isin ? null : cur));
  }

  // ─── Exports ────────────────────────────────────────────────────────────────

  // Covariance des lignes retenues (pour le plan de Markowitz interactif),
  // reconstruite depuis la matrice de corrélation affichée (démo ou base).
  //
  // `corr` ne couvre que les lignes RÉELLEMENT DÉTENUES (poids > 0), pas tous
  // les candidats de `result.lines` : `alignHeldCorrelation` fait le pont
  // (cf. sa doc) — sans lui, le plan (et les curseurs) se désactivaient dès
  // qu'UN SEUL candidat restait à 0 %, le cas courant, pas l'exception.
  const resultCov = useMemo(() => {
    if (!result || result.lines.length === 0 || !corr) return null;
    const lines = result.lines;
    const fullCorr = alignHeldCorrelation(lines.map((l) => l.weight), corr.matrix);
    if (!fullCorr) return null;
    return covarianceMatrix(
      lines.map((l) => l.volatility),
      fullCorr,
      // Paires sans corrélation observée (dont toute paire touchant un
      // candidat à 0 %) : même prior de classe que le moteur.
      (i, j) => classCorrelation(lines[i].assetClass, lines[j].assetClass),
    );
  }, [result, corr]);

  // Résultat EFFECTIF : l'allocation optimale, ou sa version repondérée par les
  // curseurs du conseiller. Tout ce qui est affiché/exporté en dessous du
  // graphique suit ce résultat-là (profil de risque, SRI, projection, projets).
  const effectiveResult = useMemo(() => {
    if (!result || !simWeights || !resultCov) return result;
    return reweightAllocation(result, simWeights, resultCov, DEFAULT_CONSTRAINTS.riskFree);
  }, [result, simWeights, resultCov]);
  const effectivePresentation = useMemo(() => {
    const base =
      !presentation || !effectiveResult || !result
        ? presentation
        : effectiveResult === result || !presOpts
          ? presentation
          : buildPresentation(effectiveResult, presOpts);
    // Réglages de document du cabinet posés ICI, en un seul endroit : la
    // présentation vient tantôt de la route d'optimisation, tantôt d'une
    // reconstruction locale après un coup de curseur, et le serveur ne connaît
    // pas le cabinet. L'écran et les documents lisent donc la même chose.
    return base ? withCabinetDocument(base, cabinet, branding.orgName) : base;
  }, [presentation, effectiveResult, result, presOpts, cabinet, branding.orgName]);

  // Capital initial + versements mensuels : une projection existe dès que
  // l'un des deux est renseigné (un plan d'épargne peut partir de zéro).
  const projected =
    effectiveResult && ((amountEur ?? 0) > 0 || (monthlyEur ?? 0) > 0)
      ? projectWithContributions(amountEur ?? 0, monthlyEur ?? 0, effectiveResult.expectedReturn, Math.max(1, horizon), spreadMonths ?? 0)
      : null;

  // Présentation ENRICHIE pour les documents remis au client : tout ce que
  // l'atelier affiche (répartitions look-through, projets, corrélation,
  // projection, back-test) suit dans le PDF et le PowerPoint. Chaque brique est
  // optionnelle : une collecte partielle produit un document partiel, jamais
  // d'échec du téléchargement.
  async function presentationForExport(): Promise<AllocationPresentation | null> {
    const pres = effectivePresentation ?? presentation;
    const shown = effectiveResult ?? result;
    if (!pres || !shown) return pres;
    try {
      const [{ collectPresentationExtras }, { weightedTerDetail }] = await Promise.all([
        import("@/lib/presentationExtras"),
        import("@/lib/allocationRationale"),
      ]);
      const ter = weightedTerDetail(shown.lines);
      const extras = await collectPresentationExtras({
        lines: shown.lines,
        goals: profile.goals ?? [],
        pockets,
        globalMu: shown.expectedReturn,
        globalSigma: shown.volatility,
        correlation: corr,
        amountEur,
        monthlyEur,
        spreadMonths,
        horizonYears: Math.max(1, horizon),
        projectedEur: projected,
        effectiveHoldings: shown.diversification?.effectiveHoldings ?? null,
        avgTer: ter.ter,
        avgTerExcludesScpi: ter.excludedWeight > 0,
        includeBacktest: source === "api",
      });
      return { ...pres, extras };
    } catch {
      return pres; // extras indisponibles : document de base quand même
    }
  }

  async function downloadPptx() {
    if (!(effectivePresentation ?? presentation)) return;
    setPptBusy(true);
    try {
      const [{ buildAllocationDeck }, { getLogoDataUri }, brandingMod, pres] = await Promise.all([
        import("@/lib/allocationPptx"),
        import("@/lib/pdf/logoClient"),
        import("@/lib/branding"),
        presentationForExport(),
      ]);
      if (!pres) return;
      // Marque du cabinet : le deck prend sa couleur et son logo (sinon Charlie).
      const branding = brandingMod.loadStoredBranding();
      const active = branding.enabled;
      const cabinetLogo =
        active && branding.logo ? await brandingMod.logoToPng(branding.logo) : null;
      const logo = cabinetLogo ?? (await getLogoDataUri());
      const accent = active && branding.accent ? branding.accent : undefined;
      await buildAllocationDeck(pres, logo, accent).writeFile({
        fileName: `portefeuille-${pres.headline.profileLabel.toLowerCase()}.pptx`,
      });
    } catch {
      /* génération PowerPoint indisponible dans ce navigateur */
    } finally {
      setPptBusy(false);
    }
  }

  return {
    // Réglages (page 1)
    spec, setSpec, resetSpec, resetAll, hasWork, advisor, setAdvisor,
    /** Contrat unique du périmètre, ou vide (multi-contrats / univers libre). */
    contract, cabinet, effectiveSri, profileSriCap,
    /** Gamme produit du cabinet, et périmètre retenu quand aucun contrat n'est choisi. */
    gamme,
    perimetre: perimetreParDefaut(spec, cabinetScope(cabinet), gammeCles).origine,
    /** Politique d'univers du cabinet, en clair. L'atelier la MONTRE : une
     *  contrainte que le conseiller n'a pas posée sur cet écran doit dire d'où
     *  elle vient, sinon il cherche le curseur qui l'a produite. */
    cabinetPolicy: describeUniversePolicy(cabinet.universe),
    aiVerify, setAiVerify, aiReview,
    included, setIncluded, includeFund, unreferencedIsins, source, linesIsins,
    profile, onProfileChange, profilePatch,
    // Demande en langage naturel
    brief, setBrief, briefBusy, briefError, briefNotice, runBrief,
    // Moteur
    busy, errorMsg, compute, hydrated,
    // Résultats (page 2)
    presentation, result, pockets, simWeights, setSimWeights,
    corr, summary, amountEur, monthlyEur, spreadMonths, horizon, lastRemoved, excluded,
    removeFund, restoreFund,
    resultCov, effectiveResult, effectivePresentation, projected,
    pptBusy, downloadPptx,
    convention,
  };
}

type StudioValue = ReturnType<typeof useStudioState>;
const PortfolioStudioCtx = createContext<StudioValue | null>(null);

export function PortfolioStudioProvider({ children }: { children: ReactNode }) {
  const value = useStudioState();
  return <PortfolioStudioCtx.Provider value={value}>{children}</PortfolioStudioCtx.Provider>;
}

export function usePortfolioStudio(): StudioValue {
  const ctx = useContext(PortfolioStudioCtx);
  if (!ctx) throw new Error("usePortfolioStudio doit être utilisé dans un PortfolioStudioProvider");
  return ctx;
}
