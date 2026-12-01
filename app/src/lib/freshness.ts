import { db } from "@/lib/db";

// Fraîcheur des données : une seule agrégation, deux lecteurs.
//
// /api/health (public) n'en publie QUE le statut. Le détail — total de fonds,
// répartition par type, complétude moyenne, dates de dernier enrichissement —
// est de l'intelligence économique : il dit à un concurrent la taille exacte de
// la base et à quelle vitesse elle bouge. La complétude, en plus, ne doit jamais
// sortir du produit (règle produit : jamais exposer la complétude). Le détail vit
// donc derrière /api/admin/health.

export type FreshnessRow = {
  product_type: string;
  total: number;
  exploitables: number;
  avg_completeness: number;
  last_updated_at: string | null;
  updated_last_24h: number;
  updated_last_7d: number;
};

export type FreshnessSummary = {
  total_funds: number;
  exploitables: number;
  exploitables_pct: number;
  updated_last_24h: number;
  updated_last_7d: number;
  last_updated_at: string | null;
};

export type FreshnessStatus = "ok" | "degraded";

/**
 * Met en forme les lignes de `get_data_freshness` : totaux globaux et statut.
 * Séparée de l'accès base pour être testable sans base.
 *
 * Le statut est « degraded » quand aucun enrichissement n'a eu lieu depuis 7
 * jours — c'est ce que lit un moniteur externe, et la seule chose que la route
 * publique laisse filtrer.
 */
export function shapeFreshness(rows: FreshnessRow[]): {
  status: FreshnessStatus;
  summary: FreshnessSummary;
} {
  const sum = (key: keyof FreshnessRow) =>
    rows.reduce((s, r) => s + Number(r[key] ?? 0), 0);

  const totalFunds = sum("total");
  const exploitables = sum("exploitables");
  const updatedWeek = sum("updated_last_7d");

  const lastUpdatedAt =
    rows
      .map((r) => r.last_updated_at)
      .filter((d): d is string => Boolean(d))
      .sort()
      .at(-1) ?? null;

  return {
    status: updatedWeek > 0 ? "ok" : "degraded",
    summary: {
      total_funds: totalFunds,
      exploitables,
      exploitables_pct:
        totalFunds > 0 ? Math.round((exploitables / totalFunds) * 100) : 0,
      updated_last_24h: sum("updated_last_24h"),
      updated_last_7d: updatedWeek,
      last_updated_at: lastUpdatedAt,
    },
  };
}

/**
 * Lit la fraîcheur en base. Renvoie `null` si la RPC échoue — l'appelant décide
 * de la forme de son erreur (le message PostgREST nomme la RPC et ses colonnes,
 * il ne sort jamais vers un client public, cf. lib/apiError).
 */
export async function readFreshness(): Promise<{
  rows: FreshnessRow[];
  status: FreshnessStatus;
  summary: FreshnessSummary;
} | null> {
  const { data, error } = await db.rpc("get_data_freshness");

  if (error) {
    console.error("[db] fraîcheur des données a échoué:", error.message);
    return null;
  }

  const rows = (data as unknown as FreshnessRow[]) ?? [];
  return { rows, ...shapeFreshness(rows) };
}

// ── Statut de la sonde publique, mémorisé ────────────────────────────────────────
//
// 🛑 LE CACHE DE BORDURE NE SUFFIT PAS. `/api/health`
// est public, sans débit (un moniteur ne doit pas se faire refuser), et
// `get_data_freshness` coûte plusieurs secondes de balayage sur une base froide. Une chaîne de requête aléatoire (`?x=…`) contourne la bordure :
// chaque appel relancerait le balayage. Le statut est donc gardé une minute par instance,
// et les appels simultanés partagent la même lecture. Une panne n'est gardée que dix
// secondes, pour que la sonde revienne vite au vert.

const STATUT_FRAIS_MS = 60_000;
const ECHEC_FRAIS_MS = 10_000;

type Lecture = Awaited<ReturnType<typeof readFreshness>>;
let memo: { valeur: Promise<Lecture>; expire: number } | null = null;

/** La lecture de fraîcheur, partagée pendant une minute (dix secondes si elle a échoué). */
export function readFreshnessMemo(maintenant: number = Date.now()): Promise<Lecture> {
  if (memo && memo.expire > maintenant) return memo.valeur;
  const valeur = readFreshness().catch(() => null);
  const entree = { valeur, expire: maintenant + STATUT_FRAIS_MS };
  memo = entree;
  void valeur.then((v) => {
    if (v === null && memo === entree) entree.expire = maintenant + ECHEC_FRAIS_MS;
  });
  return valeur;
}

/** Oublie le statut mémorisé. Pour les tests. */
export function oublierFreshnessMemo(): void {
  memo = null;
}
