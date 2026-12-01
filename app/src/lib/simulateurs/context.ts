// Fil conducteur entre les simulateurs : chaque CALCUL dépose ses grandeurs
// métier (sémantiques : capital, horizon, TMI, couple…) dans un contexte local,
// et tout simulateur ouvert ENSUITE — par n'importe quel chemin, catalogue
// compris — se pré-remplit de ce qui garde le même sens. C'est ce qui rend le
// parcours « bilan → comparer → construire » fluide : la donnée suit, le CGP ne
// la retape jamais.
//
// Stockage local uniquement (localStorage, comme le profil client) : des
// grandeurs indicatives, jamais nominatives — rien ne quitte le navigateur.

import type { CalcResult, CalcValues, FieldSemantic, SimulateurDef } from "./types";
import { coerceValues } from "./types";

// Cette clé est déclarée dans `CLES_TRAVAIL.local` (lib/dossier) : c'est
// `resetTravail` qui efface le fil conducteur à chaque nouveau dossier. Ne pas
// ajouter d'effacement ici — deux mécanismes de table rase finissent par diverger.
const KEY = "charlie_sim_context";

export interface SimContext {
  /** Dernière valeur connue de chaque grandeur métier, tous simulateurs confondus. */
  semantics: Partial<Record<FieldSemantic, number | string | boolean>>;
  /** Ids des simulateurs déjà CALCULÉS (l'état du parcours guidé). */
  done: string[];
}

const EMPTY: SimContext = { semantics: {}, done: [] };

export function loadSimContext(): SimContext {
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return EMPTY;
    const p = JSON.parse(raw) as Partial<SimContext>;
    return {
      semantics: typeof p.semantics === "object" && p.semantics !== null ? p.semantics : {},
      done: Array.isArray(p.done) ? p.done.filter((d): d is string => typeof d === "string") : [],
    };
  } catch {
    return EMPTY;
  }
}

function persist(ctx: SimContext): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(ctx));
  } catch {
    /* stockage plein ou bloqué : le fil conducteur devient simplement inactif */
  }
}

/**
 * Photographie sémantique d'un calcul : les champs SAISIS porteurs d'une
 * grandeur métier, recouverts par ce que le calcul a DÉRIVÉ (`produced`).
 * Fonction pure (testable).
 */
export function semanticSnapshot(
  def: SimulateurDef,
  values: CalcValues,
  produced?: CalcResult["produced"],
): SimContext["semantics"] {
  const out: SimContext["semantics"] = {};
  for (const f of def.fields) {
    if (!f.semantic) continue;
    const v = values[f.key];
    if (v !== undefined && v !== "") out[f.semantic] = v;
  }
  for (const [k, v] of Object.entries(produced ?? {})) {
    if (v !== undefined) out[k as FieldSemantic] = v;
  }
  return out;
}

/** Dépose le résultat d'un calcul dans le contexte (grandeurs + progression). */
export function saveSimResult(def: SimulateurDef, values: CalcValues, result: CalcResult): SimContext {
  const ctx = loadSimContext();
  const next: SimContext = {
    semantics: { ...ctx.semantics, ...semanticSnapshot(def, values, result.produced) },
    done: ctx.done.includes(def.id) ? ctx.done : [...ctx.done, def.id],
  };
  persist(next);
  return next;
}

/**
 * Valeurs à pré-remplir dans `def` depuis le contexte : chaque champ porteur
 * d'une sémantique connue reçoit la dernière valeur vue, re-validée par
 * `coerceValues` (une grandeur hors bornes n'atteint jamais le formulaire).
 * Fonction pure (testable) : passer le contexte explicitement.
 */
export function prefillFromContext(def: SimulateurDef, ctx: SimContext): CalcValues {
  const raw: Record<string, unknown> = {};
  for (const f of def.fields) {
    if (!f.semantic) continue;
    const v = ctx.semantics[f.semantic];
    if (v !== undefined) raw[f.key] = v;
  }
  return coerceValues(def, raw);
}
