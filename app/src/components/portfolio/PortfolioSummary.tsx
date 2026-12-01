import { Card } from "@/components/ui/Card";
import { SriGauge } from "@/components/ui/SriGauge";
import { donutSegments } from "@/lib/pdf/chartMath";
import { CLASS_COLORS, CLASS_COLOR_FALLBACK } from "@/lib/chartColors";
import type { AllocationPresentation } from "@/lib/allocationRationale";

// Bandeau de synthèse « portefeuille en un coup d'œil » : la composition (donut),
// les trois métriques cardinales (rendement cible, volatilité, coût moyen) et le
// profil de risque (jauge SRI). Remplace l'empilement de KPI + paragraphes
// d'objectifs — tout ce qui comptait tenait déjà dans ces chiffres.

const EUR0 = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} €`;

function AllocDonut({
  segs,
  centerTop,
  centerSub,
}: {
  segs: { weight: number; color: string }[];
  centerTop: string;
  centerSub: string;
}) {
  const size = 168;
  const r = size / 2;
  const paths = donutSegments(
    segs.map((s) => s.weight),
    { cx: r, cy: r, rOuter: r, rInner: r * 0.66, gap: 2.5 },
  );
  return (
    <div className="relative shrink-0 mx-auto md:mx-0" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label="Répartition par classe d'actifs">
        {paths.map((p, i) => (
          <path key={i} d={p.d} fill={segs[i]?.color ?? CLASS_COLOR_FALLBACK} />
        ))}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
        <span className="text-title-lg font-medium text-ink leading-none">
          {centerTop}
        </span>
        <span className="text-caption uppercase tracking-widest text-muted mt-1">{centerSub}</span>
      </div>
    </div>
  );
}

function HeroStat({ label, value, tone, hint }: { label: string; value: string; tone?: "ok" | "bad"; hint?: string }) {
  return (
    <div className="min-w-0" title={hint}>
      <p className="text-caption uppercase tracking-wide text-muted font-semibold mb-1 truncate">{label}</p>
      <p
        className={`text-title leading-none font-medium ${tone === "ok" ? "text-ok" : tone === "bad" ? "text-danger" : "text-ink"}`}
      >
        {value}
      </p>
    </div>
  );
}

export function PortfolioSummary({
  presentation,
  avgTerPct,
  avgTerExcludesScpi = false,
  projection,
  eyebrow = "Portefeuille proposé",
  amountEur,
  statOverrides,
}: {
  presentation: AllocationPresentation;
  /** Frais courants moyens pondérés (%) — 3e métrique cardinale. */
  avgTerPct?: number | null;
  /** Le portefeuille détient des SCPI, écartées de cette moyenne (leurs frais se
   *  prélèvent sur les loyers, cf. weightedTerDetail) : la tuile doit le dire,
   *  sans quoi son périmètre resterait muet. */
  avgTerExcludesScpi?: boolean;
  /** Projection indicative : montant investi → valeur finale sur l'horizon. */
  projection?: { amountEur: number; monthlyEur: number; spreadMonths: number; horizon: number; projected: number } | null;
  /** Libellé d'en-tête (« Portefeuille proposé » en création, « analysé » en analyse). */
  eyebrow?: string;
  /** Patrimoine total (€), affiché en tête si fourni (parcours analyse). */
  amountEur?: number | null;
  /** Surcharge des deux premières métriques (parcours analyse : perf RÉALISÉE, pas cible).
   *  `value` est déjà formaté (« 12,3 % » ou « — ») pour gérer les cas nuls. */
  statOverrides?: {
    perf?: { label: string; value: string; tone?: "ok" | "bad"; hint?: string };
    vol?: { value: string; hint?: string };
  };
}) {
  const p = presentation;
  const segs = p.classBreakdown.map((c) => ({
    weight: c.weight,
    color: CLASS_COLORS[c.assetClass] ?? CLASS_COLOR_FALLBACK,
  }));
  const sri = p.riskProfile.weightedSri;

  // Fenêtre d'historique effective (transparence) : dominante des supports.
  const windows = new Set(p.table.map((l) => l.returnWindow).filter(Boolean) as string[]);
  const windowLabel =
    windows.size === 1
      ? `fenêtre ${[...windows][0].replace("y", " ans")}`
      : windows.size > 1
        ? "fenêtre 3–5 ans selon le support"
        : "fenêtre 3–5 ans";
  const perfHint = `Estimation à partir des rendements historiques annualisés (${windowLabel}). Performances passées non garanties.`;

  return (
    <Card className="px-6 py-6 shadow-sm" data-testid="portfolio-summary">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div>
          <p className="text-caption uppercase tracking-widest text-muted font-semibold">{eyebrow}</p>
          <h2 className="text-title-lg text-ink font-medium mt-0.5">{p.headline.profileLabel}</h2>
        </div>
        {amountEur != null && (
          <div className="text-right">
            <p className="text-caption uppercase tracking-wide text-muted font-semibold mb-1">Patrimoine</p>
            <p className="text-title text-ink font-medium tabular-nums leading-none">
              {EUR0(amountEur)}
            </p>
          </div>
        )}
      </div>

      <div className="grid md:grid-cols-[168px_1fr] gap-6 md:gap-8 items-center">
        <AllocDonut segs={segs} centerTop={String(p.headline.supports)} centerSub="supports" />

        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {statOverrides?.perf ? (
              <HeroStat
                label={statOverrides.perf.label}
                value={statOverrides.perf.value}
                tone={statOverrides.perf.tone}
                hint={statOverrides.perf.hint}
              />
            ) : (
              <HeroStat label="Perf. cible / an" value={`~${String(p.headline.expectedReturnPct).replace(".", ",")} %`} tone="ok" hint={perfHint} />
            )}
            <HeroStat
              label="Volatilité"
              value={statOverrides?.vol ? statOverrides.vol.value : `~${String(p.headline.volatilityPct).replace(".", ",")} %`}
              hint={statOverrides?.vol?.hint ?? "Volatilité annualisée estimée du portefeuille (historique 3 ans)."}
            />
            {/* « Combien je peux perdre » est la question du client, et ni la
                volatilité ni le SRI n'y répondent en clair. Lecture PRUDENTE :
                c'est la pire baisse des supports pondérée, pas celle du
                portefeuille, qui serait plus faible. */}
            <HeroStat
              label="Perte max. passée"
              value={
                p.headline.maxDrawdownPct != null
                  ? `${String(p.headline.maxDrawdownPct).replace(".", ",")} %`
                  : "-"
              }
              tone={p.headline.maxDrawdownPct != null ? "bad" : undefined}
              hint="Pire baisse subie par les supports sur trois ans, pondérée par les poids. Le portefeuille a mieux résisté : les baisses ne surviennent pas toutes en même temps."
            />
            <HeroStat
              label={avgTerExcludesScpi ? "Frais moyens hors SCPI" : "Frais moyens"}
              value={avgTerPct != null ? `${avgTerPct.toFixed(2).replace(".", ",")} %` : "-"}
              hint={
                avgTerExcludesScpi
                  ? "Frais courants moyens pondérés par les poids (hors frais du contrat). Les SCPI en sont exclues : leurs frais se prélèvent sur les loyers encaissés et le rendement publié en est déjà net, ils ne se moyennent pas avec des frais courants de fonds."
                  : "Frais courants moyens pondérés par les poids (hors frais du contrat)."
              }
            />
          </div>

          <div>
            <div className="flex items-baseline justify-between mb-2">
              <span className="text-caption uppercase tracking-widest text-muted font-semibold">Profil de risque</span>
              <span className="text-meta text-ink-2" data-testid="portfolio-sri">
                SRI {sri != null ? String(sri).replace(".", ",") : "-"}/7 · {p.riskProfile.profileLabel}
              </span>
            </div>
            {sri != null && <SriGauge sri={sri} />}
          </div>
        </div>
      </div>

      {projection && (
        <div className="mt-5 pt-4 border-t border-line-soft flex flex-wrap items-end gap-x-6 gap-y-3">
          <div>
            <p className="text-caption uppercase tracking-wide text-muted font-semibold mb-1">
              {projection.spreadMonths >= 2 ? `Placé sur ${projection.spreadMonths} mois` : "Placé aujourd\u2019hui"}
            </p>
            <p className="text-title text-ink font-medium tabular-nums leading-none">
              {EUR0(projection.amountEur)}
            </p>
          </div>
          {projection.monthlyEur > 0 && (
            <div>
              <p className="text-caption uppercase tracking-wide text-muted font-semibold mb-1">Versement mensuel</p>
              <p className="text-title text-ink font-medium tabular-nums leading-none">
                + {EUR0(projection.monthlyEur)}
              </p>
            </div>
          )}
          <span className="text-muted-2 text-title leading-none pb-0.5">→</span>
          <div>
            <p className="text-caption uppercase tracking-wide text-muted font-semibold mb-1">Projeté à {projection.horizon} ans</p>
            <p className="text-title text-ok font-medium tabular-nums leading-none">
              {EUR0(projection.projected)}
            </p>
          </div>
        </div>
      )}
    </Card>
  );
}
