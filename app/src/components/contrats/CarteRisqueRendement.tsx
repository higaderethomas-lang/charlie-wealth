"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CHART_AXIS_LABEL, CHART_GRID } from "@/lib/chartColors";
import { fmtSharpe, pct } from "@/lib/format";
import type { Support } from "@/lib/contrats/donnees";
import { couleurClasse, libelleClasse } from "@/lib/contrats/libelles";
import { mediane } from "@/lib/contrats/univers";

const W = 720;
const H = 340;
const M = { top: 30, right: 16, bottom: 40, left: 56 };

/** Graduations « rondes » couvrant [min, max]. */
export function graduations(min: number, max: number, n = 5): number[] {
  const brut = (max - min) / n || 1;
  const mag = Math.pow(10, Math.floor(Math.log10(brut)));
  const pas = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= brut) ?? mag * 10;
  const out: number[] = [];
  // `|| 0` : pas de « -0,0 % » sur l'axe quand le cumul flottant tombe à -1e-16.
  for (let v = Math.ceil(min / pas) * pas; v <= max + 1e-9; v += pas) out.push(Math.round(v * 1e6) / 1e6 || 0);
  return out;
}

/**
 * Chaque unité de compte placée par sa volatilité et sa performance annualisées à
 * 3 ans. Les deux médianes du contrat coupent le plan en quatre : en haut à gauche,
 * ce qui a rapporté plus que la médiane pour moins de risque. Un clic ouvre la fiche.
 */
export function CarteRisqueRendement({ supports, classe }: { supports: Support[]; classe: string | null }) {
  const router = useRouter();
  const points = useMemo(
    () => supports.filter((s) => s.vol3 !== null && s.perf3 !== null && s.vol3 > 0),
    [supports],
  );
  const [survol, setSurvol] = useState<Support | null>(null);

  if (points.length < 3) return null;

  // Bornes coupées aux 2e et 98e centiles : un fonds à 60 % de volatilité écraserait tous les autres dans un coin.
  const vols = points.map((p) => p.vol3!).sort((a, b) => a - b);
  const perfs = points.map((p) => p.perf3!).sort((a, b) => a - b);
  const q = (x: number[], f: number) => x[Math.min(x.length - 1, Math.max(0, Math.round(f * (x.length - 1))))];
  const vMax = q(vols, 0.98) * 1.08;
  const pMin = Math.min(0, q(perfs, 0.02)) - 1;
  const pMax = q(perfs, 0.98) + 1;
  const x = (v: number) => M.left + (Math.min(v, vMax) / vMax) * (W - M.left - M.right);
  const y = (p: number) => H - M.bottom - ((Math.max(pMin, Math.min(p, pMax)) - pMin) / (pMax - pMin)) * (H - M.top - M.bottom);
  const medV = mediane(points.map((p) => p.vol3));
  const medP = mediane(points.map((p) => p.perf3));
  const legende = [...new Set(points.map((p) => libelleClasse(p.classe)))];

  return (
    <figure className="m-0">
      <div className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-auto"
          role="img"
          aria-label={`Volatilité et performance à 3 ans de ${points.length} unités de compte${classe ? ` (${classe})` : ""}`}
        >
          {graduations(0, vMax).map((t) => (
            <g key={`x${t}`}>
              <line x1={x(t)} x2={x(t)} y1={M.top} y2={H - M.bottom} stroke={CHART_GRID} strokeWidth={1} />
              <text x={x(t)} y={H - M.bottom + 16} textAnchor="middle" fontSize={11} fill={CHART_AXIS_LABEL}>
                {pct(t)}
              </text>
            </g>
          ))}
          {graduations(pMin, pMax).map((t) => (
            <g key={`y${t}`}>
              <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} stroke={CHART_GRID} strokeWidth={t === 0 ? 1.5 : 1} />
              <text x={M.left - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill={CHART_AXIS_LABEL}>
                {pct(t)}
              </text>
            </g>
          ))}
          {medV !== null && (
            <line x1={x(medV)} x2={x(medV)} y1={M.top} y2={H - M.bottom} stroke={CHART_AXIS_LABEL} strokeDasharray="4 4" strokeWidth={1} />
          )}
          {medP !== null && (
            <line x1={M.left} x2={W - M.right} y1={y(medP)} y2={y(medP)} stroke={CHART_AXIS_LABEL} strokeDasharray="4 4" strokeWidth={1} />
          )}
          <text x={W - M.right} y={H - 6} textAnchor="end" fontSize={11} fill={CHART_AXIS_LABEL}>
            Volatilité 3 ans
          </text>
          <text x={M.left - 8} y={12} fontSize={11} fill={CHART_AXIS_LABEL} textAnchor="start">
            Performance annualisée 3 ans
          </text>
          {points.map((p) => (
            <circle
              key={p.isin}
              cx={x(p.vol3!)}
              cy={y(p.perf3!)}
              r={survol?.isin === p.isin ? 6 : 3.5}
              fill={couleurClasse(libelleClasse(p.classe))}
              fillOpacity={survol && survol.isin !== p.isin ? 0.35 : 0.8}
              stroke="var(--color-paper)"
              strokeWidth={1}
              className="cursor-pointer"
              onMouseEnter={() => setSurvol(p)}
              onMouseLeave={() => setSurvol(null)}
              onClick={() => router.push(`/fonds/${p.isin}`)}
            >
              <title>{p.nom}</title>
            </circle>
          ))}
        </svg>
        {survol && (
          <div
            className="pointer-events-none absolute z-10 rounded-lg border border-line bg-paper px-3 py-2 shadow-sm text-meta max-w-[260px]"
            style={{
              left: `${(x(survol.vol3!) / W) * 100}%`,
              top: `${(y(survol.perf3!) / H) * 100}%`,
              transform: `translate(${x(survol.vol3!) > W * 0.6 ? "calc(-100% - 12px)" : "12px"}, -50%)`,
            }}
          >
            <p className="text-ink font-medium leading-snug">{survol.nom}</p>
            <p className="text-muted mt-1 tabular-nums">
              Perf. {pct(survol.perf3, true)} · Vol. {pct(survol.vol3)} · Sharpe {fmtSharpe(survol.sharpe3)}
            </p>
          </div>
        )}
      </div>
      <figcaption className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-meta text-muted">
        {legende.map((c) => (
          <span key={c} className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span aria-hidden className="w-2.5 h-2.5 rounded-full" style={{ background: couleurClasse(c) }} />
            {c}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span aria-hidden className="w-4 border-t border-dashed" style={{ borderColor: CHART_AXIS_LABEL }} />
          Médianes du contrat
        </span>
      </figcaption>
    </figure>
  );
}
