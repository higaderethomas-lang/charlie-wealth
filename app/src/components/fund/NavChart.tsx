"use client";

import { useState, useMemo } from "react";
import {
  AreaChart, Area, XAxis, YAxis, Tooltip,
  ResponsiveContainer, ReferenceLine, CartesianGrid,
} from "recharts";
import type { NavPointHF } from "@/lib/types";
import { nf1, nf2, pct } from "@/lib/format";

type Period = { label: string; months: number; years: number };

export const PERIODS: Period[] = [
  { label: "1A",  months: 12,   years: 1 },
  { label: "3A",  months: 36,   years: 3 },
  { label: "5A",  months: 60,   years: 5 },
  { label: "Max", months: 9999, years: 0 },
];

interface NavChartProps {
  data: NavPointHF[];
}

function filterByPeriod(data: NavPointHF[], months: number): NavPointHF[] {
  if (months === 9999 || !data.length) return data;
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - months);
  return data.filter((d) => new Date(d.date) >= cutoff);
}

// Amplitude réelle de la série, en années (du plus ancien au plus récent point).
export function seriesSpanYears(data: NavPointHF[]): number {
  if (data.length < 2) return 0;
  let min = Infinity, max = -Infinity;
  for (const d of data) {
    const t = new Date(d.date).getTime();
    if (Number.isNaN(t)) continue;
    if (t < min) min = t;
    if (t > max) max = t;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return 0;
  return (max - min) / (365.25 * 24 * 60 * 60 * 1000);
}

// Un bouton de période n'a de sens que si le fonds a réellement cet historique.
// Sinon sa fenêtre couvre toute la série → c'est un doublon de « Max » au libellé
// trompeur (un fonds de 4 ans affichant « 5A : +79,8 % » sur ~4 ans de données).
// Même garde-fou que KpiStrip.hasPeriod (tolérance 0,25 an). « Max » reste actif
// dès qu'il y a au moins 2 points.
export function periodEnabled(data: NavPointHF[], p: Period): boolean {
  if (filterByPeriod(data, p.months).length < 2) return false;
  return p.label === "Max" || seriesSpanYears(data) >= p.years - 0.25;
}

/**
 * Couleur de la courbe de VL selon le sens de la performance tracée.
 *
 * Exportée pour être GARDÉE : le sens d'un token de statut ne se voit ni au
 * type ni au rendu de test, seulement à l'œil sur un fonds en perte. La courbe
 * descendante est rouge (`danger`), comme le pourcentage qu'elle dessine, écrit
 * juste au-dessus et repris dans les tuiles et le tableau du screener : jamais
 * « -1,5 % » écrit en rouge et tracé en orange (`warn`) sur la même carte.
 */
export function navLineColor(perfPositive: boolean): string {
  return perfPositive ? "var(--color-ok)" : "var(--color-danger)";
}

function formatDate(t: number): string {
  return `${new Date(t).getFullYear()}`;
}

/**
 * Échantillonne la série à ~`max` points en gardant TOUJOURS le dernier.
 *
 * Le pas `i % step === 0` laissait tomber la VL la plus récente dès que la longueur
 * n'était pas un multiple du pas : la courbe et le « +x % » de la période
 * s'arrêtaient quelques jours avant la dernière VL.
 */
export function echantillonner<T>(points: T[], max = 200): T[] {
  const step = Math.max(1, Math.floor(points.length / max));
  const out = points.filter((_, i) => i % step === 0);
  const last = points[points.length - 1];
  if (last !== undefined && out[out.length - 1] !== last) out.push(last);
  return out;
}

/**
 * Graduations de l'axe du temps : le 1er janvier de chaque année comprise dans
 * ]tMin, tMax]. L'axe est TEMPOREL (et non une suite de points) : une série au pas
 * hebdomadaire puis quotidien tasserait sinon trois ans sur 40 % de la largeur et
 * étirerait les neuf derniers mois sur le reste (cas réel : IE00B4L5Y983).
 */
export function ticksAnnuels(tMin: number, tMax: number): number[] {
  const out: number[] = [];
  if (!Number.isFinite(tMin) || !Number.isFinite(tMax) || tMax <= tMin) return out;
  for (let y = new Date(tMin).getFullYear() + 1; ; y++) {
    const t = new Date(y, 0, 1).getTime();
    if (t > tMax) break;
    out.push(t);
  }
  return out;
}

// Formateur du produit (virgule décimale, espace insécable avant le %) et non
// `toFixed` : le seul « +75.1% » du site s'affichait ici, à côté de métriques
// écrites « +22,4 % ».
const formatPct = (v: number) => pct(v, true);

// Idem pour l'indice base 100 et la valeur liquidative : `toFixed` écrivait
// « 175.1 » et « 123.4567 » sous un axe et une infobulle par ailleurs français.
const nfVl = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 4, maximumFractionDigits: 4 });

// Custom tooltip
function CustomTooltip({ active, payload, label, mode }: {
  active?: boolean;
  payload?: { value: number }[];
  label?: string | number;
  mode: "vl" | "base100";
}) {
  if (!active || !payload?.length) return null;
  const val = payload[0].value;
  return (
    <div className="bg-paper border border-line rounded-lg px-3 py-2 shadow-sm text-label font-mono">
      <p className="text-muted mb-0.5">{label != null && label !== "" ? new Date(label).toLocaleDateString("fr-FR") : ""}</p>
      <p className="text-ink font-medium">
        {mode === "base100"
          ? `${nf1.format(val)} (${formatPct(val - 100)})`
          : nfVl.format(val)}
      </p>
    </div>
  );
}

export function NavChart({ data }: NavChartProps) {
  // Période initiale = la plus parlante disponible (3A par défaut, repli si trop jeune).
  const [period, setPeriod] = useState<string>(() => {
    const span = seriesSpanYears(data);
    if (span >= 3 - 0.25) return "3A";
    if (span >= 1 - 0.25) return "1A";
    return "Max";
  });
  const [mode, setMode] = useState<"vl" | "base100">("base100");

  const selectedPeriod = PERIODS.find((p) => p.label === period) ?? PERIODS[1];
  const filtered = useMemo(() => filterByPeriod(data, selectedPeriod.months), [data, selectedPeriod.months]);

  if (!data.length) {
    return (
      <div className="flex items-center justify-center h-48 text-muted text-body-lg">
        Données historiques non disponibles
      </div>
    );
  }

  const sampled = echantillonner(filtered);

  const base = sampled[0]?.nav ?? 1;
  const last = sampled[sampled.length - 1]?.nav ?? base;
  const perfTotal = ((last - base) / base) * 100;
  const perfPositive = perfTotal >= 0;

  const chartData = sampled.map((p) => ({
    t: new Date(p.date).getTime(),
    nav: p.nav,
    indexed: parseFloat(((p.nav / base) * 100).toFixed(2)),
  }));

  // Un libellé par année civile, posé au 1er janvier sur un axe temporel.
  const yearTicks = ticksAnnuels(chartData[0]?.t ?? NaN, chartData[chartData.length - 1]?.t ?? NaN);

  const dataKey = mode === "vl" ? "nav" : "indexed";
  const lineColor = navLineColor(perfPositive);
  const gradientId = `gradient-${mode}-${perfPositive ? "ok" : "perte"}`;

  return (
    <div className="space-y-3">
      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-0.5 bg-paper-2 border border-line rounded-lg p-0.5">
          {PERIODS.map((p) => {
            return (
              <button
                key={p.label}
                onClick={() => setPeriod(p.label)}
                disabled={!periodEnabled(data, p)}
                className={`px-3 py-1 rounded-md text-label font-medium transition-all disabled:opacity-30 disabled:cursor-not-allowed ${
                  period === p.label
                    ? "bg-paper text-ink shadow-sm border border-line"
                    : "text-muted hover:text-ink-2"
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3">
          {sampled.length > 1 && (
            <span className={`text-body font-mono font-semibold ${perfPositive ? "text-ok" : "text-danger"}`}>
              {formatPct(perfTotal)}
            </span>
          )}
          <div className="flex bg-paper-2 border border-line rounded-lg p-0.5 text-caption">
            <button
              onClick={() => setMode("base100")}
              className={`px-2.5 py-1 rounded-md transition-all ${mode === "base100" ? "bg-paper text-ink shadow-sm border border-line" : "text-muted hover:text-ink-2"}`}
            >
              Base 100
            </button>
            <button
              onClick={() => setMode("vl")}
              className={`px-2.5 py-1 rounded-md transition-all ${mode === "vl" ? "bg-paper text-ink shadow-sm border border-line" : "text-muted hover:text-ink-2"}`}
            >
              VL
            </button>
          </div>
        </div>
      </div>

      <ResponsiveContainer width="100%" height={240}>
        <AreaChart data={chartData} margin={{ top: 8, right: 0, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={lineColor} stopOpacity={0.12} />
              <stop offset="100%" stopColor={lineColor} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid
            strokeDasharray="0"
            stroke="oklch(0.90 0.004 248)"
            vertical={false}
            strokeWidth={1}
          />
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={["dataMin", "dataMax"]}
            tickFormatter={formatDate}
            tick={{ fontSize: 10, fill: "oklch(0.60 0.005 248)", fontFamily: "var(--font-mono)" }}
            axisLine={false}
            tickLine={false}
            ticks={yearTicks}
            interval={0}
          />
          <YAxis
            tick={{ fontSize: 10, fill: "oklch(0.60 0.005 248)", fontFamily: "var(--font-mono)" }}
            axisLine={false}
            tickLine={false}
            width={44}
            tickFormatter={(v: number) => mode === "base100" ? String(Math.round(v)) : nf2.format(v)}
            domain={["auto", "auto"]}
          />
          {mode === "base100" && (
            <ReferenceLine y={100} stroke="oklch(0.80 0.005 248)" strokeDasharray="4 2" strokeWidth={1} />
          )}
          <Tooltip
            content={(props) => (
              <CustomTooltip
                active={props.active}
                payload={props.payload as unknown as { value: number }[]}
                label={props.label as string | number | undefined}
                mode={mode}
              />
            )}
          />
          <Area
            type="monotone"
            dataKey={dataKey}
            stroke={lineColor}
            strokeWidth={1.75}
            fill={`url(#${gradientId})`}
            dot={false}
            activeDot={{ r: 3, fill: lineColor, strokeWidth: 0 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
