"use client";

import {
  createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from "react";
import {
  consolidate,
  type ValidatedPosition,
  type ReleveApiPosition as ApiPosition, type ReleveContractMatch as ApiMatch,
} from "@/lib/releve";
import {
  buildAllRecommendations, applyCap, weightedSri, type Recommendation, type FeeLine,
  type OverlapInput,
} from "@/lib/analyseExistant";
import { sanitizeFundReport } from "@/lib/fundReport";
import { type PortfolioAnalysis } from "@/lib/portfolio";
import { buildRemuneration, retroFallbackFrac, type RemuHolding, type Remuneration } from "@/lib/remuneration";
import { loadStoredCabinet } from "@/lib/cabinet";
import { type RiskProfile, type PerteMax } from "@/lib/clientProfile";
import {
  classBreakdownFromLines, sriDistribution, sfdrDistribution, profileFromSri,
  type AllocationPresentation,
} from "@/lib/allocationRationale";
import type { AllocationLine, AssetClass } from "@/lib/optimizer";
import { isTerExempt } from "@/lib/profileToConstraints";
import { weightedExposure, unifyGeoRows, type ExpoRow, type Expo } from "@/lib/lookthrough";
import { handledRateLimit } from "@/lib/rateLimitClient";
import { loadLastPortfolio } from "@/lib/lastPortfolio";

/** Identifiant et libellé du portefeuille repris de l'onglet « Portefeuille ». */
export const PORTEFEUILLE_CONSTRUIT_ID = "portefeuille-construit";
export const PORTEFEUILLE_CONSTRUIT_LIBELLE = "Portefeuille construit";

/**
 * Ce que la carte annonce une fois retouchée : le dossier appartient au
 * conseiller, ce n'est plus le portefeuille repris.
 *
 * Propre à cet écran : il n'existe pas de portefeuille TYPE à analyser.
 */
export const PORTEFEUILLE_SAISI_LIBELLE = "Portefeuille saisi";

// ─── Formatage partagé (dépôt + résultat) ─────────────────────────────────────
export const EUR = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
export const PCT = (v: number, d = 1) => `${v.toFixed(d).replace(".", ",")} %`;
// Masque les flèches natives (spinner) d'un input number.
export { NUM_INPUT } from "@/components/ui/inputStyles";
// Teinte d'un ratio signé : vert si positif, rouge si négatif (perf, Sharpe).
export const signTone = (v: number | null | undefined): "ok" | "bad" | null =>
  v == null ? null : v >= 0 ? "ok" : "bad";

// Position côté client : celle de /api/releve, plus la provenance « document
// déposé » (fonds hors catalogue documenté par son DIC/reporting — badge UI).
type Position = ApiPosition & { viaReporting?: boolean };

// ── Type local : un relevé côté client (positions/contrats = types /api/releve) ─
export interface Releve {
  id: string;
  fileName: string;
  positions: Position[];
  matches: ApiMatch[];
  /** Index du contrat retenu dans `matches` (-1 = non rattaché). */
  chosen: number;
  warning?: string;
  /** Total de valorisation imprimé sur le document (contrôle de cohérence). */
  documentTotal: number | null;
  /**
   * Portefeuille REPRIS à l'ouverture, que personne n'a déposé dans cet écran :
   * celui que le conseiller a construit dans l'onglet Portefeuille. Tombe dès
   * qu'un relevé arrive, et se démarque à la première retouche : à partir de là,
   * c'est le dossier du conseiller.
   */
  type?: boolean;
}

/** Le dépôt ne contient que le portefeuille repris : rien n'a été déposé ici. */
export function estPortefeuilleType(releves: Releve[]): boolean {
  return releves.length === 1 && releves[0].type === true;
}

/** Retire la marque « type » : la ligne retouchée appartient au conseiller. */
function demarque(r: Releve): Releve {
  return r.type ? { ...r, type: undefined, fileName: PORTEFEUILLE_SAISI_LIBELLE } : r;
}

export interface Synthese {
  analysis: PortfolioAnalysis | null;
  geo: Expo[];
  sectors: Expo[];
  recos: Recommendation[];
  /**
   * Diagnostics déclenchés mais NON affichés, faute de place. Sur un
   * portefeuille dégradé, 15 règles peuvent se déclencher pour 6 places.
   * Sans ce compteur, l'écran présente six cartes comme si c'était la
   * liste complète — une troncature muette.
   */
  recosEcartes: number;
  /**
   * Domaines que le moteur teste mais n'a PAS pu évaluer, faute d'une donnée
   * ou d'une déclaration. Sans cette liste, l'écran « aucune anomalie » couvre
   * des règles restées muettes : le conseiller lit un satisfecit plus large que
   * ce qui a été vérifié.
   */
  sri: number | null;
  terMoyen: number | null;
  /** Des SCPI détenues ont été écartées de `terMoyen` (frais prélevés sur les
   *  loyers) : la tuile doit le dire plutôt que taire son périmètre. */
  terExcludesScpi: boolean;
  truncated: boolean;
  /** Présentation reconstruite (répartition classes, distribution risque, jauge SRI)
   *  pour un rendu IDENTIQUE au parcours « construire ». */
  presentation: AllocationPresentation;
  /** Corrélations en matrice (noms + N×N) pour le bloc Diversification partagé. */
  corr: { names: string[]; matrix: (number | null)[][] } | null;
  /** Coût client + rémunération cabinet (barème « Mon cabinet » + repli de place). */
  remu: Remuneration | null;
}

export interface ReportTarget { rid: string; isin: string | null }

/** Une ligne du portefeuille consolidé (ISIN unique, montant et poids agrégés). */
type ConsolidatedPosition = { isin: string; name: string; amount: number; weight: number };

// Corrélations du RPC (paires {a,b,c}) → matrice N×N pour le bloc Diversification
// partagé (même rendu que « construire »). Diagonale = 1, paires manquantes = null.
function pairsToMatrix(analysis: PortfolioAnalysis): { names: string[]; matrix: (number | null)[][] } | null {
  const isins: string[] = [];
  const seen = new Set<string>();
  for (const p of analysis.correlation) {
    for (const x of [p.a, p.b]) if (!seen.has(x)) { seen.add(x); isins.push(x); }
  }
  if (isins.length < 2) return null;
  const idx = new Map(isins.map((i, k) => [i, k] as const));
  const matrix: (number | null)[][] = isins.map((_, i) => isins.map((__, j) => (i === j ? 1 : null)));
  for (const p of analysis.correlation) {
    if (p.c == null) continue;
    const i = idx.get(p.a);
    const j = idx.get(p.b);
    if (i == null || j == null) continue;
    matrix[i][j] = p.c;
    matrix[j][i] = p.c;
  }
  return { names: isins.map((i) => analysis.names?.[i] ?? i), matrix };
}

// Reconstruit une présentation d'allocation à partir d'un portefeuille EXISTANT
// (pas d'optimiseur) : classe d'actifs, SRI, SFDR, poids renormalisés sur le
// sous-ensemble analysé. Alimente PortfolioSummary / AllocationClassBars /
// RiskDistribution — les mêmes composants que le parcours « construire ».
/** Ce que chaque classe d'actifs fait dans un portefeuille. Même vocabulaire que
    la proposition, pour qu'un conseiller lise les deux documents pareil. */
const ROLE_PAR_CLASSE: Record<string, string> = {
  actions: "Performance à long terme",
  obligations: "Portage, volatilité contenue",
  monetaire: "Liquidité disponible",
  immobilier: "Rendement récurrent, peu corrélé",
  diversifie: "Gestion flexible, multi-actifs",
  alternatif: "Décorrélation des marchés cotés",
  crypto: "Exposition spéculative, poche marginale",
  fonds_euros: "Capital garanti, liquidité immédiate",
};

function buildAnalysisPresentation(
  top: { isin: string; name: string; weight: number }[],
  enriched: Map<string, ApiPosition>,
  classes: Record<string, string>,
  sfdrByIsin: Record<string, number>,
  weightedSriValue: number | null,
  totalSupports: number,
): AllocationPresentation {
  const totalW = top.reduce((s, p) => s + p.weight, 0) || 1;
  const lines: AllocationLine[] = top.map((p) => {
    const e = enriched.get(p.isin);
    return {
      isin: p.isin,
      name: p.name,
      assetClass: (classes[p.isin] as AssetClass | undefined) ?? "diversifie",
      weight: Math.round((p.weight / totalW) * 1000) / 10,
      sri: e?.sri ?? null,
      sfdr: sfdrByIsin[p.isin] ?? null,
      ter: e?.ter != null ? (e.ter as number) / 100 : null,
      expectedReturn: 0,
      volatility: 0,
    };
  });
  const profileLabel = profileFromSri(weightedSriValue);
  const total = top.reduce((sum, p) => sum + (enriched.get(p.isin)?.amount ?? 0), 0);
  return {
    // 🛑 CES CHAMPS NOURRISSENT LE DOCUMENT, PAS L'ÉCRAN. Les composants d'ÉCRAN
    // (PortfolioSummary, AllocationClassBars, RiskDistribution) n'utilisent ni
    // `title`, ni `table`, ni `perFundRationale`, mais l'export PowerPoint, lui,
    // en a besoin : sans eux, la couverture sort sans titre, « Supports retenus »
    // n'affiche que ses en-têtes de colonnes et « Rôle de chaque support » est
    // vide. Pas de `as never` à l'appel : il ferait taire cette incompatibilité.
    title: "Portefeuille analysé",
    subtitle: `${totalSupports} support${totalSupports > 1 ? "s" : ""}${total > 0 ? ` · ${Math.round(total).toLocaleString("fr-FR")} €` : ""}`,
    advisor: null, asOf: null,
    headline: {
      supports: totalSupports,
      weightedSri: weightedSriValue,
      expectedReturnPct: 0,
      volatilityPct: 0,
      // Le parcours « analyser » part d'un relevé : la perte passée des supports
      // détenus n'est pas reconstituée ici.
      maxDrawdownPct: null,
      profileLabel,
    },
    objectives: [],
    classBreakdown: classBreakdownFromLines(lines),
    table: lines,
    // Le rôle d'un support détenu se lit de sa classe d'actifs : l'analyse ne
    // dispose pas des convictions qui accompagnent une PROPOSITION, et inventer
    // une phrase par ligne serait pire que se taire.
    perFundRationale: lines.map((l) => ({
      isin: l.isin,
      name: l.name,
      text: ROLE_PAR_CLASSE[l.assetClass] ?? "",
    })),
    riskProfile: {
      sriDistribution: sriDistribution(lines),
      weightedSri: weightedSriValue,
      profileLabel,
      sfdrDistribution: sfdrDistribution(lines),
    },
    convictions: [],
    disclaimers: [],
  };
}

/** Frais du/des contrat(s) saisis à la main (optionnel). L'analyse ne détecte
 *  plus le contrat automatiquement (souvent faux, et un reporting agrège en
 *  général plusieurs contrats). Le CGP les renseigne s'il veut le coût client
 *  exact ; par défaut l'analyse est centrée sur l'investissement. */
export interface ManualContract {
  /** Frais de gestion annuels du contrat, en % (ex. 0,8). */
  feePct: number | null;
  /** Frais d'entrée du contrat, en % du versement. */
  entryPct: number | null;
}
const EMPTY_CONTRACT: ManualContract = { feePct: null, entryPct: null };

// ─── Persistance : l'analyse survit au passage dépôt ↔ résultat et au rechargement ─
const SNAPSHOT_KEY = "charlie_analyse_snapshot";
interface Snapshot { v: 1; releves: Releve[]; synthese: Synthese | null; manual?: ManualContract;
  /** Profil MIF déclaré par le conseiller (R6). Absent d'un snapshot plus
   *  ancien, il vaut null et la règle reste muette. */
  clientRisk?: RiskProfile | null;
  /** Perte maximale acceptée, déclarée (R9). Même règle de compatibilité. */
  perteMax?: PerteMax | null }

// ─── Contexte ─────────────────────────────────────────────────────────────────
interface AnalyseCtx {
  releves: Releve[];
  setReleves: React.Dispatch<React.SetStateAction<Releve[]>>;
  busy: boolean;
  analysing: boolean;
  error: string | null;
  setError: (v: string | null) => void;
  synthese: Synthese | null;
  reportTarget: ReportTarget | null;
  setReportTarget: (t: ReportTarget | null) => void;
  reportBusy: string | null;
  setReportBusy: (v: string | null) => void;
  hydrated: boolean;
  consolidated: ConsolidatedPosition[];
  /**
   * Lignes saisies avec un montant NÉGATIF, donc écartées du calcul.
   *
   * 🛑 Elles restent visibles dans le tableau : sans cette liste, l'écran
   * annonçait « 5 supports » et un patrimoine amputé pour un relevé qui en
   * montrait 6, sans un mot. Un conseiller ne voit pas qu'une ligne a quitté
   * son analyse. Un montant vide (`null`) ou nul, lui, se lit déjà comme non
   * renseigné : il n'y a rien à signaler.
   */
  ignorees: { isin: string; name: string; amount: number }[];
  total: number;
  onFiles: (files: FileList | null) => Promise<void>;
  onReportFile: (files: FileList | null) => Promise<void>;
  updateAmount: (rid: string, isin: string, amount: number | null) => void;
  removeLine: (rid: string, isin: string) => void;
  removeReleve: (rid: string) => void;
  /** Frais du/des contrat(s) saisis à la main (optionnel, centré investissement par défaut). */
  manualContract: ManualContract;
  setContractFees: (patch: Partial<ManualContract>) => void;
  /** Profil de risque déclaré du client (R6) — saisi, jamais déduit. */
  clientRisk: RiskProfile | null;
  setClientRisk: (r: RiskProfile | null) => void;
  /** Perte maximale acceptée par le client (R9) — déclarée, jamais déduite. */
  perteMax: PerteMax | null;
  setPerteMax: (p: PerteMax | null) => void;
  enrichPosition: (rid: string, isin: string) => void;
  addFund: (rid: string, isin: string, name: string) => void;
  /** Lance l'analyse ; renvoie true si une synthèse a été produite (→ navigation). */
  analyse: () => Promise<boolean>;
}

const Ctx = createContext<AnalyseCtx | null>(null);

export function useAnalyse(): AnalyseCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAnalyse doit être utilisé sous AnalyseExistantProvider");
  return v;
}

export function AnalyseExistantProvider({ children }: { children: ReactNode }) {
  const [releves, setReleves] = useState<Releve[]>([]);
  const [busy, setBusy] = useState(false);
  const [analysing, setAnalysing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [synthese, setSynthese] = useState<Synthese | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [reportBusy, setReportBusy] = useState<string | null>(null);
  const [manualContract, setManualContract] = useState<ManualContract>(EMPTY_CONTRACT);
  const [clientRisk, setClientRiskState] = useState<RiskProfile | null>(null);
  const [perteMax, setPerteMaxState] = useState<PerteMax | null>(null);
  // L'analyse est mise en cache (sessionStorage) et rejouée au remontage du
  // layout : le dépôt et la synthèse survivent au passage dépôt ↔ résultat, au
  // rechargement et au retour depuis un autre onglet. `hydrated` passe à true
  // dès que la tentative de restauration est faite (avant, la page résultat ne
  // doit pas rediriger, la synthèse en cache pouvant réapparaître).
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const raw = typeof window !== "undefined" ? sessionStorage.getItem(SNAPSHOT_KEY) : null;
      if (raw) {
        const snap = JSON.parse(raw) as Snapshot;
        if (snap?.v === 1) {
          // Fonctionnel : un dépôt déjà injecté (lien profond frais → analyser,
          // dont l'effet enfant s'exécute AVANT cette hydratation parente) prime
          // sur le cache — on ne l'écrase pas.
          if (Array.isArray(snap.releves)) setReleves((prev) => (prev.length > 0 ? prev : snap.releves));
          if (snap.synthese) setSynthese((prev) => prev ?? snap.synthese);
          if (snap.manual) setManualContract(snap.manual);
          if (snap.clientRisk) setClientRiskState(snap.clientRisk);
          if (snap.perteMax) setPerteMaxState(snap.perteMax);
        }
      }
    } catch { /* cache illisible : on repart d'un état vierge */ }
    setHydrated(true);
  }, []);

  // Portefeuille de départ : celui que le conseiller a CONSTRUIT, ou rien.
  //
  // 🛑 PAS DE PORTEFEUILLE TYPE ICI (règle produit). Des lignes inventées
  // présentées comme « Portefeuille type » proposeraient d'analyser un
  // portefeuille qui n'est celui de personne, et le premier geste attendu du
  // conseiller serait de le supprimer.
  //
  // À la place : s'il existe un portefeuille construit dans l'onglet
  // Portefeuille, c'est LUI qu'on propose — c'est le seul portefeuille que le
  // conseiller reconnaîtra. Sinon on ne propose rien, et la zone de dépôt invite
  // à déposer un relevé ou à aller en construire un (cf. `AnalyseExistantInputs`,
  // même motif que l'import de l'onglet Frais).
  const pose = useRef(false);
  useEffect(() => {
    if (!hydrated || pose.current) return;
    pose.current = true;
    const construit = loadLastPortfolio();
    if (!construit?.lines.length) return;
    setReleves((prev) => {
      if (prev.length > 0) return prev;
      // Les poids sont en %, les montants en euros : sans montant connu, on
      // répartit sur une base de 100 000 € pour que les proportions tiennent.
      const base = construit.montant && construit.montant > 0 ? construit.montant : 100_000;
      return [{
        id: PORTEFEUILLE_CONSTRUIT_ID,
        fileName: PORTEFEUILLE_CONSTRUIT_LIBELLE,
        positions: construit.lines.map((l) => ({
          isin: l.isin,
          label: "",
          amount: Math.round((l.weight / 100) * base),
          known: true,
          name: l.name,
          ter: null,
          sri: null,
        })),
        matches: [],
        chosen: -1,
        documentTotal: null,
        type: true,
      }];
    });
  }, [hydrated]);

  // Frais courants, SRI et nom exact des supports repris : mêmes appels que pour
  // un support importé. Sans eux, le diagnostic sortirait sans coût ni risque.
  const enrichi = useRef(false);
  useEffect(() => {
    const t = releves.find((r) => r.type);
    // Restauré depuis le cache, il porte déjà ses frais : rien à redemander.
    if (enrichi.current || !t || !t.positions.some((p) => p.ter == null)) return;
    enrichi.current = true;
    for (const pos of t.positions) enrichPosition(t.id, pos.isin);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [releves]);

  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    try {
      // Le portefeuille repris seul n'est pas un travail : il ne se met pas en
      // cache, il se reprend à l'ouverture. Une fois l'analyse lancée dessus,
      // en revanche, le résultat est bien à conserver — on repasse ici.
      if ((releves.length === 0 || estPortefeuilleType(releves)) && !synthese) {
        sessionStorage.removeItem(SNAPSHOT_KEY);
      } else {
        const snap: Snapshot = { v: 1, releves, synthese, manual: manualContract, clientRisk, perteMax };
        sessionStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snap));
      }
    } catch { /* quota atteint : l'état vit en mémoire, tant pis pour la reprise */ }
  }, [hydrated, releves, synthese, manualContract, clientRisk, perteMax]);

  // Dépôt de fichiers : un POST /api/releve par PDF, séquentiel (reste simple).
  // Un nouveau relevé change le patrimoine consolidé → on invalide la synthèse.
  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setBusy(true);
    setError(null);
    setSynthese(null);
    try {
      for (const file of Array.from(files)) {
        const form = new FormData();
        form.append("file", file);
        const res = await fetch("/api/releve", { method: "POST", body: form });
        const json = await res.json();
        if (!res.ok) {
          setError(`${file.name} : ${json.error ?? `erreur ${res.status}`}`);
          continue;
        }
        // Un vrai relevé chasse le portefeuille type : le dossier du client est
        // arrivé, il n'a pas à cohabiter avec des supports que personne n'a donnés.
        setReleves((prev) => [
          ...prev.filter((r) => !r.type),
          {
            id: `${Date.now()}-${prev.length}`,
            fileName: file.name,
            positions: json.positions ?? [],
            matches: json.matches ?? [],
            chosen: (json.matches ?? []).length > 0 ? 0 : -1,
            warning: json.warning,
            documentTotal: json.documentTotal ?? null,
          },
        ]);
      }
    } finally {
      setBusy(false);
    }
  }

  // Retoucher une ligne du portefeuille type le démarque : les montants ne sont
  // plus ceux d'un exemple, ils sont ceux du conseiller (cf. `demarque`).
  function updateAmount(rid: string, isin: string, amount: number | null) {
    setReleves((prev) => prev.map((r) => r.id !== rid ? r : demarque({
      ...r,
      positions: r.positions.map((p) => (p.isin === isin ? { ...p, amount } : p)),
    })));
    setSynthese(null);
  }
  function removeLine(rid: string, isin: string) {
    setReleves((prev) => prev.map((r) => r.id !== rid ? r : demarque({
      ...r, positions: r.positions.filter((p) => p.isin !== isin),
    })));
    setSynthese(null);
  }
  function removeReleve(rid: string) {
    setReleves((prev) => prev.filter((r) => r.id !== rid));
    setSynthese(null);
  }
  // Frais du/des contrat(s) saisis à la main : optionnels. Toute modification
  // invalide la synthèse (le coût client en dépend) pour forcer un recalcul.
  function setContractFees(patch: Partial<ManualContract>) {
    setManualContract((prev) => ({ ...prev, ...patch }));
    setSynthese(null);
  }
  // Profil MIF déclaré : même règle que les frais — toute modification invalide
  // la synthèse, puisqu'un diagnostic en dépend.
  function setClientRisk(r: RiskProfile | null) {
    setClientRiskState(r);
    setSynthese(null);
  }
  function setPerteMax(p: PerteMax | null) {
    setPerteMaxState(p);
    setSynthese(null);
  }

  // Enrichissement TER/SRI/nom d'une position depuis la base, en arrière-plan.
  function enrichPosition(rid: string, isin: string) {
    fetch(`/api/funds?search=${encodeURIComponent(isin)}&per_page=1`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        const f = json?.data?.[0];
        if (!f) return;
        const terPct = f.ongoing_charges ?? f.ter;
        const ter = terPct != null ? Math.round(Number(terPct) * 100) / 100 : null;
        const sri = f.risk_score ?? null;
        const retro = retroFallbackFrac(
          f.retrocession_cgp != null ? Number(f.retrocession_cgp) / 100 : null,
          terPct != null ? Number(terPct) / 100 : null,
          f.product_type ?? null,
          f.management_style ?? null,
        );
        setReleves((prev) => prev.map((r) => r.id !== rid ? r : {
          ...r,
          positions: r.positions.map((p) =>
            p.isin === isin ? { ...p, ter, sri, retro, name: f.name ?? p.name } : p),
        }));
      })
      .catch(() => {});
  }

  // Ajout manuel d'un fonds oublié par l'extraction.
  function addFund(rid: string, isin: string, name: string) {
    setReleves((prev) => prev.map((r) => {
      if (r.id !== rid || r.positions.some((p) => p.isin === isin)) return r;
      return demarque({
        ...r,
        positions: [...r.positions, { isin, label: "", amount: null, known: true, name, ter: null, sri: null }],
      });
    }));
    setSynthese(null);
    enrichPosition(rid, isin);
  }

  // Dépôt du document d'un fonds hors catalogue → /api/dici/parse.
  async function onReportFile(files: FileList | null) {
    const target = reportTarget;
    const file = files?.[0];
    if (!target || !file) return;
    setReportBusy(`${target.rid}:${target.isin ?? "+"}`);
    setError(null);
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      let bin = "";
      for (let i = 0; i < buf.length; i += 0x8000) {
        bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      }
      const res = await fetch("/api/dici/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file_base64: btoa(bin), fields: "fees" }),
      });
      // Le quota avant tout : le limiteur met un code machine dans `error`, là
      // où les routes y mettent une phrase française. Sans ce tri, le dépôt
      // affichait « mon-relevé.pdf : rate_limited ». La fenêtre dédiée porte
      // l'explication, l'écran n'a plus rien à dire sur ce fichier.
      if (await handledRateLimit(res)) return;
      const json = await res.json();
      if (!res.ok) {
        setError(`${file.name} : ${json.message ?? json.error ?? `erreur ${res.status}`}`);
        return;
      }
      const outcome = sanitizeFundReport(json, target.isin ?? undefined);
      if (!outcome.ok) {
        setError(`${file.name} : ${outcome.error}`);
        return;
      }
      const fund = outcome.fund;
      setReleves((prev) => prev.map((r) => {
        if (r.id !== target.rid) return r;
        const exists = r.positions.some((p) => p.isin === fund.isin);
        const positions = exists
          ? r.positions.map((p) => p.isin !== fund.isin ? p : {
              ...p,
              known: true,
              viaReporting: !fund.catalogued,
              name: fund.name ?? p.name,
              ter: fund.ter ?? p.ter,
              sri: fund.sri ?? p.sri,
            })
          : [...r.positions, {
              isin: fund.isin, label: "", amount: null, known: true,
              viaReporting: !fund.catalogued,
              name: fund.name, ter: fund.ter, sri: fund.sri,
            }];
        return { ...r, positions };
      }));
      setSynthese(null);
      if (fund.catalogued) enrichPosition(target.rid, fund.isin);
    } catch {
      setError(`${file.name} : lecture du document impossible.`);
    } finally {
      setReportBusy(null);
      setReportTarget(null);
    }
  }

  // Portefeuille consolidé : positions connues + montant confirmé, tous relevés.
  const consolidated = useMemo(() => {
    const validated: ValidatedPosition[] = [];
    for (const r of releves) {
      for (const p of r.positions) {
        if (!p.known || p.amount === null || p.amount <= 0) continue;
        validated.push({ isin: p.isin, name: p.name ?? p.label ?? p.isin, amount: p.amount });
      }
    }
    return consolidate(validated);
  }, [releves]);

  // Ce que `consolidated` a laissé de côté pour cause de montant négatif. Le
  // filtre existait déjà (`p.amount <= 0`), il ne se disait nulle part.
  const ignorees = useMemo(() => {
    const out: { isin: string; name: string; amount: number }[] = [];
    for (const r of releves) {
      for (const p of r.positions) {
        if (p.known && p.amount !== null && p.amount < 0) {
          out.push({ isin: p.isin, name: p.name ?? p.label ?? p.isin, amount: p.amount });
        }
      }
    }
    return out;
  }, [releves]);

  const total = useMemo(() => consolidated.reduce((s, p) => s + p.amount, 0), [consolidated]);

  async function analyse(): Promise<boolean> {
    if (consolidated.length < 2) return false;
    setAnalysing(true);
    setError(null);
    try {
      // inv_portfolio_analyze est plafonné à 20 fonds → top 20 par poids.
      const top = consolidated.slice(0, 20);
      const truncated = consolidated.length > 20;
      const isins = top.map((p) => p.isin).join(",");
      const weights = top.map((p) => Math.round(p.weight * 1000) / 10).join(",");

      // `from=analyse` marque le SEUL appel qui soit un geste d'analyse : la route
      // ne compte un « portefeuille analysé » que là. Les graphiques (backtest,
      // historique par support, sonde de profondeur) tapent le même endpoint et
      // gonfleraient le compteur d'un facteur égal au nombre de supports.
      // R2 a besoin des sous-jacents en transparence : un 3e appel, lancé en
      // parallèle des deux autres et mis en cache 300 s côté route, pour ne pas
      // allonger l'attente ni gonfler le compteur d'appels par support.
      const isins40 = consolidated.slice(0, 40).map((p) => p.isin).join(",");
      const [aRes, eRes, lRes] = await Promise.all([
        fetch(`/api/portfolio/analyze?isins=${isins}&weights=${weights}&years=5&from=analyse`),
        fetch(`/api/portfolio/exposure?isins=${isins40}`),
        fetch(`/api/portfolio/lookthrough?isins=${isins40}`),
      ]);
      const analysis: PortfolioAnalysis | null = aRes.ok ? await aRes.json() : null;
      const expo: { geo: ExpoRow[]; sectors: ExpoRow[] } = eRes.ok
        ? await eRes.json()
        : { geo: [], sectors: [] };
      // Dégradation propre : sans look-through, R2 se tait, le reste est intact.
      const lookthrough: { overlaps?: OverlapInput[] } = lRes.ok ? await lRes.json() : {};

      const fundWeights: Record<string, number> = {};
      for (const p of consolidated) fundWeights[p.isin] = p.weight;
      // `unifyGeoRows` : une seule granularité, comme les camemberts de l'écran.
      // Sans elle, R3 comparait au seuil de concentration un pays ET la région qui
      // le contient, chacun sous le seuil alors que la zone réelle le dépassait.
      const geo = weightedExposure(unifyGeoRows(expo.geo ?? []), fundWeights, 8);
      const sectors = weightedExposure(expo.sectors ?? [], fundWeights, 8);

      // Frais/SRI depuis les positions enrichies par /api/releve.
      const enriched = new Map<string, ApiPosition>();
      for (const r of releves) for (const p of r.positions) if (p.known) enriched.set(p.isin, p);
      const fees: FeeLine[] = consolidated.map((p) => ({
        isin: p.isin,
        name: p.name,
        ter: enriched.get(p.isin)?.ter ?? null,
        weight: p.weight * 100,
      }));
      // Parité avec « Construire » : les SCPI sortent de la moyenne des frais.
      // Leurs frais se prélèvent sur les loyers et le rendement publié en est
      // déjà net ; les y laisser gonflait la moyenne d'un client qui détient de
      // la pierre-papier, jusqu'à déclencher un point d'attention « frais
      // élevés » que rien ne justifiait.
      const scpiIsins = new Set(
        consolidated
          .filter((p) => isTerExempt({ productType: enriched.get(p.isin)?.productType ?? null }))
          .map((p) => p.isin),
      );
      const sriRows = consolidated.map((p) => ({
        sri: enriched.get(p.isin)?.sri ?? null,
        weight: p.weight,
      }));
      const terKnown = fees.filter((f) => f.ter !== null && !scpiIsins.has(f.isin));
      const terMoyen = terKnown.length
        ? terKnown.reduce((s, f) => s + (f.ter as number) * f.weight, 0) /
          terKnown.reduce((s, f) => s + f.weight, 0)
        : null;
      const terExcludesScpi = consolidated.some((p) => scpiIsins.has(p.isin) && p.weight > 0);

      // Présentation reconstruite (mêmes blocs que « construire ») + corrélations.
      const sriW = weightedSri(sriRows);
      const presentation = buildAnalysisPresentation(
        top, enriched, analysis?.classes ?? {}, analysis?.sfdr ?? {}, sriW, consolidated.length,
      );
      const corr = analysis && analysis.correlation.length > 0 ? pairsToMatrix(analysis) : null;

      // ── Points d'attention (diagnostic CGP) : structure, concentration,
      // risque/perf, frais — au niveau attendu d'un conseiller professionnel. ──
      const topLine = consolidated.reduce((m, p) => (p.weight > m.weight ? p : m), consolidated[0]);
      const recosAll = buildAllRecommendations({
        correlation: analysis?.correlation ?? [],
        names: analysis?.names ?? Object.fromEntries(consolidated.map((p) => [p.isin, p.name])),
        geo,
        sectors,
        fees,
        classBreakdown: presentation.classBreakdown,
        topHolding: topLine ? { name: topLine.name, weight: topLine.weight * 100 } : null,
        supportsCount: consolidated.length,
        annualReturnPct: analysis?.ratios?.annual_return != null ? analysis.ratios.annual_return * 100 : null,
        volatilityPct: analysis?.ratios?.volatility != null ? analysis.ratios.volatility * 100 : null,
        terMoyenPct: terMoyen,
        // R10 — frais du contrat lui-même. La saisie est facultative : sans elle
        // la règle reste muette, elle ne suppose jamais un niveau de frais.
        contractFeePct: manualContract.feePct,
        totalEur: consolidated.reduce((s, p) => s + (p.amount ?? 0), 0),
        // R6 — le risque mesuré face au profil DÉCLARÉ. Sans saisie, muet.
        weightedSriValue: sriW,
        clientRisk,
        // R9 — la perte encaissée face à la tolérance déclarée.
        perteMax,
        maxDrawdownFrac: analysis?.ratios?.max_drawdown ?? null,
        // R2 — poids des fonds en % (0-100), comme les poids de position.
        overlaps: lookthrough.overlaps ?? [],
        fundWeights: Object.fromEntries(consolidated.map((p) => [p.isin, p.weight * 100])),
        // R5 — retard durable sur le référentiel. `ter` et `alpha*` arrivent
        // tous deux en POINTS depuis /api/releve (le TER y est converti par
        // `feeFracToPct`, l'alpha y est déjà) : c'est ce qui rend la
        // comparaison des deux légitime ici.
        underperf: consolidated.map((p) => {
          const e = enriched.get(p.isin);
          return {
            isin: p.isin,
            name: p.name,
            alpha3y: e?.alpha3y ?? null,
            alpha5y: e?.alpha5y ?? null,
            feePct: e?.ter ?? null,
            weight: p.weight * 100,
            benchmarkIsCategory: e?.benchmarkIsCategory ?? null,
            benchmarkIndex: e?.benchmarkIndex ?? null,
          };
        }),
      });
      const recos = applyCap(recosAll);

      // 🛑 PAS DE LISTE DE CE QUI N'A PAS PU ÊTRE VÉRIFIÉ (règle produit), du type
      // « N'ont pas pu être vérifiés : l'adéquation au profil de risque (profil
      // non renseigné) ; la perte passée face à la tolérance du client (non
      // renseignée) ; … ».
      //
      // Ce n'était pas de l'honnêteté, c'était un méta-commentaire : le document
      // part chez un client, et cette phrase y annonçait nos trous de données au
      // lieu de porter une analyse. design.md §7 le dit déjà pour la complétude
      // (« on enrichit ou on masque côté backend ») ; la règle vaut pour tout ce
      // qui commente le travail au lieu de le faire.
      //
      // Ce qui reste : une règle sans donnée ne DIT rien. Elle ne produit ni
      // recommandation, ni excuse.

      // ── Coût client + rémunération cabinet ──
      // Plus d'auto-détection de contrat (souvent fausse, et un reporting agrège
      // plusieurs contrats) : les frais du contrat sont ceux saisis à la main par
      // le CGP (optionnels). Sans saisie, seuls les frais de fonds sont retenus.
      const cab = loadStoredCabinet();
      const holdings: RemuHolding[] = consolidated.map((p) => {
        const e = enriched.get(p.isin);
        return {
          isin: p.isin,
          name: p.name,
          amount: p.amount,
          terFrac: e?.ter != null ? (e.ter as number) / 100 : null,
          retroFallbackFrac: e?.retro ?? null,
          fondsEuros: e?.productType === "fonds_euros",
        };
      });
      const remu = buildRemuneration(holdings, null, {
        terMoyenPct: terMoyen,
        contractFeePct: manualContract.feePct,
        contractEntryPct: manualContract.entryPct,
        contractTypes: null,
        honoraireForfait: cab.honoraireForfait, honoraireAnnuel: cab.honoraireAnnuel,
      });

      setSynthese({
        analysis, geo, sectors, recos, recosEcartes: recosAll.length - recos.length,
        sri: sriW, terMoyen, terExcludesScpi, truncated,
        presentation, corr,
        remu,
      });
      return true;
    } catch {
      setError("L'analyse a échoué, réessayer.");
      return false;
    } finally {
      setAnalysing(false);
    }
  }


  const value: AnalyseCtx = {
    releves, setReleves, busy, analysing, error, setError, synthese,
    reportTarget, setReportTarget, reportBusy, setReportBusy, hydrated,
    consolidated, ignorees, total,
    manualContract, setContractFees,
    clientRisk, setClientRisk, perteMax, setPerteMax,
    onFiles, onReportFile, updateAmount, removeLine, removeReleve,
    enrichPosition, addFund, analyse,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
