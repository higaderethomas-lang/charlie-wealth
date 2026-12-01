"use client";

import { useEffect, useMemo, useState } from "react";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from "recharts";
import { Card } from "@/components/ui/Card";
import { Select } from "@/components/ui/Select";
import { nf1, pct } from "@/lib/format";
import {
  alignCompareCurve, trailingReturn, calendarYearReturns,
  BENCHMARK_OPTIONS, DEFAULT_BENCHMARK, PORTFOLIO_PERIODS, truncateLabel,
  type Holding, type PortfolioAnalysis, type PortfolioBenchmark, type PortfolioCurvePoint,
} from "@/lib/portfolio";
import {
  CHART_GRID, CHART_AXIS, CHART_TOOLTIP_BORDER, CHART_BENCHMARK, CHART_SERIES,
} from "@/lib/chartColors";
import { ScrollX } from "@/components/ui/ScrollX";

// Historique PAR SUPPORT de l'allocation générée : sous le backtest agrégé, une
// carte toujours visible (pas d'onglet) avec le graphe base 100 de chaque support
// face à l'indice choisi, puis le tableau des perfs par horizon et par année.
//
// Contrairement au backtest agrégé (fenêtre commune bornée par le support le plus
// récent), chaque support est tracé sur SON propre historique : changer la
// maturité change réellement la profondeur du graphe, chaque courbe démarrant là
// où ses données commencent. La grille de dates vient du support le plus profond,
// dont l'appel porte aussi la courbe de l'indice (même fenêtre). La légende est
// cliquable : masquer/réafficher un support pour jouer avec le graphe.

const MAX_LINES = CHART_SERIES.length;

// Horizons glissants du tableau (jours) — seuls ceux couverts par au moins un
// support sont affichés.
const HORIZONS: { days: number; label: string }[] = [
  { days: 7, label: "1 sem" },
  { days: 30, label: "1 mois" },
  { days: 91, label: "3 mois" },
  { days: 182, label: "6 mois" },
  { days: 365, label: "1 an" },
  { days: 1095, label: "3 ans" },
  { days: 1826, label: "5 ans" },
  { days: 3652, label: "10 ans" },
];
const MAX_CALENDAR_YEARS = 6;

const fmtPct = (v: number | null | undefined, sign = false) => pct(v == null ? null : v * 100, sign);

export function SupportsHistory({ holdings }: { holdings: Holding[] }) {
  const [years, setYears] = useState(5);
  const [benchmark, setBenchmark] = useState(DEFAULT_BENCHMARK);
  // Analyses par support, clé `${isin}|${years}|${benchmark}` (chaque appel porte
  // aussi la courbe de l'indice sur la fenêtre du support).
  const [fundData, setFundData] = useState<Record<string, PortfolioAnalysis>>({});
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  const key = (isin: string) => `${isin}|${years}|${benchmark}`;

  // Fan out : une analyse « portefeuille à 1 ligne » par support manquant. La clé
  // est inlinée (pas la closure `key`) pour que toutes les valeurs réactives lues
  // figurent dans les deps ; la garde `missing.length === 0` coupe toute boucle
  // dès que les supports de la fenêtre courante sont chargés.
  useEffect(() => {
    const missing = holdings.filter((h) => !(`${h.isin}|${years}|${benchmark}` in fundData));
    if (missing.length === 0) return;
    let cancelled = false;
    Promise.all(
      missing.map((h) =>
        fetch(`/api/portfolio/analyze?isins=${h.isin}&weights=100&years=${years}&benchmark=${benchmark}`)
          .then((r) => r.json())
          .catch(() => ({ error: "network" }) as PortfolioAnalysis)
          .then((j) => [`${h.isin}|${years}|${benchmark}`, j as PortfolioAnalysis] as const),
      ),
    ).then((entries) => {
      if (!cancelled) setFundData((prev) => ({ ...prev, ...Object.fromEntries(entries) }));
    });
    return () => { cancelled = true; };
  }, [holdings, years, benchmark, fundData]);

  // Séries par support, dans l'ordre des poids : la couleur suit le support
  // (position dans `holdings`), stable même quand on masque des lignes.
  const series = holdings.map((h, i) => {
    const a = fundData[key(h.isin)];
    const usable = !!(a && !a.error && a.curve && a.curve.length > 1 && a.meta && a.meta.used > 0);
    return {
      isin: h.isin,
      name: a?.names?.[h.isin] ?? h.isin,
      curve: usable ? a.curve : ([] as PortfolioCurvePoint[]),
      totalReturn: usable ? (a.ratios?.total_return ?? null) : null,
      benchmark: usable ? (a.benchmark ?? null) : null,
      color: i < MAX_LINES ? CHART_SERIES[i] : null,
    };
  });
  const drawable = series.filter((s) => s.curve.length > 1 && s.color);
  const pending = holdings.some((h) => !(key(h.isin) in fundData));

  // Grille du graphe : le support à l'historique le plus profond (sa fenêtre est
  // la plus large) ; sa réponse fournit aussi l'indice sur cette même fenêtre.
  const donor = drawable.reduce<(typeof drawable)[number] | null>(
    (acc, s) => (!acc || s.curve.length > acc.curve.length ? s : acc), null);
  const grid = useMemo(() => (donor ? donor.curve.map((pt) => pt.d) : []), [donor]);
  const bench: PortfolioBenchmark | null = donor?.benchmark ?? null;

  const visible = drawable.filter((s) => !hidden.has(s.isin));

  const chartData = useMemo(() => {
    const rows: Record<string, string | number | null>[] = grid.map((d) => ({ d }));
    visible.forEach((s) => {
      const aligned = alignCompareCurve(grid, s.curve);
      rows.forEach((row, ri) => { row[s.isin] = aligned[ri]; });
    });
    if (bench?.curve?.length) {
      const aligned = alignCompareCurve(grid, bench.curve);
      rows.forEach((row, ri) => { row.__bench = aligned[ri]; });
    }
    return rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grid, fundData, hidden, benchmark]);

  const toggle = (isin: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(isin)) next.delete(isin);
      else next.add(isin);
      return next;
    });

  // Tableau : tous les supports (tracés ou non) + l'indice sur la fenêtre du donneur.
  const tableSeries = [
    ...series.map((s) => ({ key: s.isin, name: s.name, color: s.curve.length > 1 ? s.color : null, curve: s.curve })),
    ...(bench?.curve?.length ? [{ key: "__bench", name: bench.label, color: CHART_BENCHMARK, curve: bench.curve }] : []),
  ];
  const horizonCols = HORIZONS.filter(
    (h) => h.days <= years * 366 && tableSeries.some((s) => trailingReturn(s.curve, h.days) != null),
  );
  const yearCols = useMemo(() => {
    const all = new Set<string>();
    for (const s of tableSeries) for (const y of Object.keys(calendarYearReturns(s.curve))) all.add(y);
    return Array.from(all).sort().slice(-MAX_CALENDAR_YEARS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fundData, benchmark, years]);

  const seriesLabel = (dataKey: string): string => {
    if (dataKey === "__bench") return bench?.label ?? "Indice";
    const s = series.find((x) => x.isin === dataKey);
    return s ? truncateLabel(s.name) : dataKey;
  };

  if (holdings.length === 0) return null;

  return (
    <Card className="px-5 py-5">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-1">
        <h2 className="text-title text-ink font-semibold">
          Historique des supports
          {pending && <span className="ml-2 text-meta text-muted font-normal">chargement…</span>}
        </h2>
        {/* 🛑 `flex-wrap` ICI AUSSI, pas seulement sur le parent. Le parent
            laissait bien passer le titre à la ligne, mais ce groupe restait
            insécable : les cinq durées et le choix d'indice font 408px, pour
            358px utiles sur un téléphone. Le sélecteur d'indice sortait donc de
            l'écran par la droite, et rien ne le ramenait — la carte est dans un
            conteneur qui rogne. */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex rounded-md border border-line overflow-hidden">
            {PORTFOLIO_PERIODS.map((p) => (
              <button
                key={p.y}
                onClick={() => setYears(p.y)}
                /* Le survol change AUSSI l'encre : `muted` sur `accent-soft` ne
                   fait que 3,99:1, sous le plancher AA. La couleur prévue sur
                   cette surface est `accent-ink` (7,76:1). */
                className={`text-caption px-2.5 py-1 transition-colors ${years === p.y ? "bg-brown text-paper" : "text-muted hover:bg-accent-soft hover:text-accent-ink"}`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <Select
            value={benchmark}
            onChange={(e) => setBenchmark(e.target.value)}
            aria-label="Indice de référence"
          >
            {BENCHMARK_OPTIONS.map((b) => <option key={b.code} value={b.code}>{b.label}</option>)}
          </Select>
        </div>
      </div>
      <div className="mb-4" />

      {visible.length + (bench ? 1 : 0) > 0 && grid.length > 1 && (
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} />
            <XAxis dataKey="d" tick={{ fontSize: 10, fill: CHART_AXIS }} tickLine={false}
              tickFormatter={(v: string) => { const d = new Date(v); return `${d.getMonth() + 1}/${String(d.getFullYear()).slice(2)}`; }}
              interval="preserveStartEnd" minTickGap={56} />
            <YAxis tick={{ fontSize: 10, fill: CHART_AXIS }} tickLine={false} axisLine={false} domain={["auto", "auto"]} width={40} />
            {/* Même infobulle, même défaut que le back-test : `nf1` et non
                `toFixed`, qui écrivait « 127.6 » au point décimal anglais. */}
            <Tooltip
              formatter={(v: unknown, n: unknown) => [typeof v === "number" ? nf1.format(v) : "n.d.", seriesLabel(String(n))]}
              labelFormatter={(l: unknown) => { const d = new Date(String(l)); return isNaN(d.getTime()) ? String(l) : d.toLocaleDateString("fr-FR"); }}
              contentStyle={{ fontSize: 11, borderRadius: 8, border: `1px solid ${CHART_TOOLTIP_BORDER}` }} />
            {visible.map((s) => (
              <Line key={s.isin} type="monotone" dataKey={s.isin}
                stroke={s.color!} strokeWidth={2} dot={false} />
            ))}
            {bench && <Line type="monotone" dataKey="__bench" stroke={CHART_BENCHMARK} strokeWidth={1.5} strokeDasharray="4 3" dot={false} />}
          </LineChart>
        </ResponsiveContainer>
      )}

      {/* Légende cliquable : pastille couleur + nom + perf totale sur la fenêtre
          du support. Support masqué → grisé. */}
      {drawable.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2 mt-3 mb-1">
          {drawable.map((s) => {
            const off = hidden.has(s.isin);
            return (
              <button
                key={s.isin}
                onClick={() => toggle(s.isin)}
                aria-pressed={!off}
                title={off ? "Afficher ce support" : "Masquer ce support"}
                className={`flex items-baseline gap-2 min-w-0 text-left rounded-md px-1 -mx-1 py-0.5 transition-opacity hover:bg-paper-2 ${off ? "opacity-40" : ""}`}
              >
                <span className="inline-block w-2.5 h-2.5 rounded-sm shrink-0 self-center" style={{ background: s.color! }} />
                <span className="min-w-0">
                  <span className="block text-meta text-ink truncate">{s.name}</span>
                  <span className="block text-caption text-muted">{fmtPct(s.totalReturn, true)}</span>
                </span>
              </button>
            );
          })}
          {bench && (
            <div className="flex items-baseline gap-2 min-w-0 px-1 py-0.5">
              <span className="inline-block w-2.5 h-0.5 shrink-0 self-center" style={{ background: CHART_BENCHMARK }} />
              <span className="min-w-0">
                <span className="block text-meta text-ink-2 truncate">{bench.label}</span>
                <span className="block text-caption text-muted">{fmtPct(bench.total_return, true)}</span>
              </span>
            </div>
          )}
        </div>
      )}

      {!pending && drawable.length === 0 && (
        <p className="text-meta text-muted-2 text-center py-6">
          Aucun support n&apos;a d&apos;historique de prix exploitable sur cette période.
        </p>
      )}

      {/* Tableau : perfs par horizon glissant puis par année civile. */}
      {tableSeries.some((s) => s.curve.length > 1) && (
        <ScrollX className="mt-5">
          <table className="w-full text-meta tabular-nums whitespace-nowrap">
            <thead>
              <tr className="text-caption text-muted uppercase tracking-widest border-b border-line">
                <th className="text-left py-2 pr-3 font-semibold">Support</th>
                {horizonCols.map((h) => (
                  <th key={h.days} className="text-right py-2 pl-3 font-semibold">{h.label}</th>
                ))}
                {yearCols.map((y) => (
                  <th key={y} className="text-right py-2 pl-3 font-semibold">{y}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tableSeries.map((s) => {
                const cal = calendarYearReturns(s.curve);
                return (
                  <tr key={s.key} className="border-b border-line-soft last:border-0">
                    <td className="py-1.5 pr-3 text-ink-2 max-w-56">
                      <span className="flex items-center gap-2 min-w-0">
                        {s.color
                          ? <span className="inline-block w-2 h-2 rounded-sm shrink-0" style={{ background: s.color }} />
                          : <span className="inline-block w-2 h-2 shrink-0" />}
                        <span className="truncate">{truncateLabel(s.name, 36)}</span>
                      </span>
                    </td>
                    {horizonCols.map((h) => (
                      <td key={h.days} className="py-1.5 pl-3 text-right text-ink">
                        {fmtPct(trailingReturn(s.curve, h.days), true)}
                      </td>
                    ))}
                    {yearCols.map((y) => (
                      <td key={y} className="py-1.5 pl-3 text-right text-ink-2">
                        {/* Le même trait que `pct()`, qui remplit déjà les
                            colonnes d'horizon de ce tableau quand la série
                            manque : deux marqueurs d'absence dans une même
                            grille se lisaient comme deux causes différentes. */}
                        {y in cal ? fmtPct(cal[y], true) : "-"}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollX>
      )}
    </Card>
  );
}
