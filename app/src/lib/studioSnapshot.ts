// Persistance de l'atelier Portefeuille : sérialisation du portefeuille GÉNÉRÉ
// (résultat + réglages) pour le restituer quand le conseiller quitte la page et
// y revient. Le contexte du studio ne survit pas au démontage du layout (aller
// sur un autre onglet puis revenir) ; on écrit un instantané dans sessionStorage
// et on le rejoue au remontage — le portefeuille réapparaît sans tout refaire.
//
// Ce module est PUR (aucun accès à window/sessionStorage) : sérialise et parse
// des chaînes, versionné et défensif. Le stockage lui-même est piloté par le
// contexte (garde `typeof window`).

import type { AllocationResult } from "./optimizer";
import type { AllocationPresentation, buildPresentation } from "./allocationRationale";
import type { RichClientProfile } from "./clientProfile";
import { EMPTY_PROFILE } from "./clientProfile";
import { EMPTY_SPEC, type PortfolioSpec } from "./portfolioSpec";
// Types uniquement (effacés au build) : pas de cycle runtime avec le contexte.
import type { PocketStats, AiReviewState } from "@/components/portfolio/PortfolioStudioContext";

export const STUDIO_SNAPSHOT_KEY = "charlie_studio_snapshot";
// v2 : les réglages du conseiller, jusqu'ici éparpillés en une dizaine de
// champs, tiennent dans `spec` (cf. lib/portfolioSpec) et la demande en langage
// naturel est conservée. Les instantanés v1 sont ignorés — c'est un cache de
// session, le portefeuille se régénère.
export const STUDIO_SNAPSHOT_VERSION = 2;

interface FundRef {
  isin: string;
  name: string;
}

/** Instantané complet d'un portefeuille généré : ce qui est affiché + les
 *  réglages qui l'ont produit (pour un recalcul cohérent et une page de
 *  réglages fidèle). */
export interface StudioSnapshot {
  // Sortie du moteur
  result: AllocationResult;
  presentation: AllocationPresentation;
  presOpts: Parameters<typeof buildPresentation>[1] | null;
  corr: { names: string[]; matrix: (number | null)[][] } | null;
  source: "api" | "demo" | null;
  summary: string;
  amountEur: number | null;
  monthlyEur?: number | null;
  spreadMonths?: number | null;
  horizon: number;
  simWeights: number[] | null;
  pockets: Record<string, PocketStats>;
  aiReview: AiReviewState | null;
  // Réglages ayant produit ce résultat
  profile: RichClientProfile;
  spec: PortfolioSpec;
  /** Demande en langage naturel qui a servi à remplir les deux blocs. */
  brief: string;
  excluded: FundRef[];
  included: FundRef[];
  advisor: string;
  aiVerify: boolean;
}

/** Sérialise l'instantané (avec numéro de version) pour sessionStorage. */
export function serializeSnapshot(data: StudioSnapshot): string {
  return JSON.stringify({ v: STUDIO_SNAPSHOT_VERSION, ...data });
}

/** Parse un instantané. Renvoie null si absent, illisible, d'une version
 *  incompatible, ou dépourvu de résultat exploitable (jamais d'exception). */
export function parseSnapshot(raw: string | null): StudioSnapshot | null {
  if (!raw) return null;
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object") return null;
  const o = obj as Record<string, unknown> & { v?: unknown };
  if (o.v !== STUDIO_SNAPSHOT_VERSION) return null;
  // Un instantané sans allocation ni présentation n'a rien à restituer.
  if (!o.result || !o.presentation) return null;
  const { v: _v, ...data } = o;
  void _v;
  const snapshot = data as unknown as StudioSnapshot;
  // Le profil et les réglages sont relus par des vues qui comptent sur leur
  // forme complète (goals, envelopes, contrats… non optionnels dans les types).
  // Un instantané écrit avant l'ajout d'un champ n'en a pas : on le complète des
  // valeurs vides plutôt que de laisser un tableau absent planter un `.map`.
  return {
    ...snapshot,
    profile: { ...EMPTY_PROFILE, ...(snapshot.profile ?? {}) },
    spec: { ...EMPTY_SPEC, ...(snapshot.spec ?? {}) },
    brief: snapshot.brief ?? "",
  };
}
