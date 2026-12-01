"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Card } from "@/components/ui/Card";
import { CardTitle, SectionLabel } from "@/components/ui/SectionLabel";
import { pct } from "@/lib/format";
import {
  SCENARIOS,
  aggregateBetas,
  scenarioImpact,
  impactEur,
  COVERAGE_MIN,
  type FundBetas,
  type Holding,
} from "@/lib/stress";

const eur = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} €`;

/**
 * Ce que le portefeuille perdrait dans trois chocs de marché, et par quoi il est
 * sensible. Les bêtas viennent de /api/portfolio/stress (ils ne dépendent que
 * des ISIN) ; l'agrégation aux poids se fait ici, à chaque mouvement de curseur.
 */
export function StressCard({
  lines,
  amountEur,
}: {
  lines: Holding[];
  amountEur?: number | null;
}) {
  const [betas, setBetas] = useState<FundBetas[] | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  const isinsKey = useMemo(
    () => Array.from(new Set(lines.map((l) => l.isin))).sort().join(","),
    [lines],
  );

  // Même garde de montage que PortfolioExposure : en mode strict React (dev), le
  // composant est monté, démonté puis remonté.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (!isinsKey) return;
    setStatus("loading");
    fetch(`/api/portfolio/stress?isins=${encodeURIComponent(isinsKey)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("http"))))
      .then((j: { funds?: FundBetas[] }) => {
        if (!mountedRef.current) return;
        setBetas(j.funds ?? []);
        setStatus("ready");
      })
      .catch(() => { if (mountedRef.current) setStatus("error"); });
  }, [isinsKey]);

  const agg = useMemo(
    () => (betas ? aggregateBetas(lines, betas) : null),
    [betas, lines],
  );

  // Rien d'exploitable : pas de carte plutôt qu'une carte qui annonce une
  // absence, comme la carte Risque d'une fiche fonds.
  if (status === "error") return null;

  return (
    <Card className="px-5 py-5">
      <CardTitle>Résistance aux chocs</CardTitle>

      {status === "loading" || !agg ? (
        <p className="text-meta text-muted-2 mt-4">Estimation en cours</p>
      ) : agg.coverage < COVERAGE_MIN ? (
        // Sous le seuil, un chiffre porterait sur une minorité de l'encours tout
        // en se lisant comme le résultat du portefeuille entier.
        <p className="text-meta text-muted mt-4">
          Estimation impossible sur ce portefeuille : seuls{" "}
          {pct(agg.coverage * 100)} de l&apos;encours ont un historique de valeurs
          liquidatives exploitable.
        </p>
      ) : (
        <>
          <div className="mt-4 space-y-2.5">
            {SCENARIOS.map((s) => {
              const impact = scenarioImpact(agg, s);
              const enEuros = impactEur(impact, amountEur ?? null);
              return (
                // La provenance du choc au survol : elle est ce qui rend le
                // chiffre défendable devant un client, mais une ligne de plus
                // par scénario chargerait la carte pour trois fois la même forme.
                <div
                  key={s.key}
                  title={s.calibration}
                  className="flex items-baseline justify-between gap-4"
                >
                  <span className="text-body text-ink-2">{s.label}</span>
                  <span className="flex items-baseline gap-3 shrink-0">
                    <span
                      className={`text-body font-semibold tabular-nums ${
                        impact < 0 ? "text-danger" : "text-ink"
                      }`}
                    >
                      {pct(impact * 100, true)}
                    </span>
                    {enEuros != null && (
                      <span className="text-caption text-muted tabular-nums w-28 text-right">
                        {eur(enEuros)}
                      </span>
                    )}
                  </span>
                </div>
              );
            })}
          </div>

          <SectionLabel className="mt-6">Sensibilité</SectionLabel>
          <div className="mt-2 flex flex-wrap gap-x-8 gap-y-1.5">
            <Beta label="Actions monde" value={agg.eq} />
            <Beta label="Souverain euro" value={agg.govt} />
            <Beta label="Haut rendement" value={agg.hy} />
          </div>

          <p className="text-caption text-muted-2 mt-5 leading-relaxed">
            Chocs relevés en 2022 et en avril 2025, sauf le krach sévère qui est une
            hypothèse. Estimation linéaire sur trois ans de valeurs liquidatives, à
            ne pas lire comme une prévision.
            {agg.coverage < 0.99 && ` Porte sur ${pct(agg.coverage * 100)} de l'encours.`}
          </p>
        </>
      )}
    </Card>
  );
}

/**
 * Un bêta : ce que le portefeuille prend quand l'indice bouge de 1 %. Affiché à
 * deux décimales, sans unité, parce que c'est un rapport et non un pourcentage.
 */
function Beta({ label, value }: { label: string; value: number }) {
  return (
    <span className="flex items-baseline gap-2">
      <span className="text-caption text-muted">{label}</span>
      <span className="text-body font-mono tabular-nums text-ink">
        {value.toLocaleString("fr-FR", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}
      </span>
    </span>
  );
}
