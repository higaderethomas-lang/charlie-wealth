"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { pct, ongoingChargeShort, fmtFees } from "@/lib/format";
import { SfdrBadge, SriBadge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import type { SimilarFund } from "@/lib/types";

interface Props { isin: string }

export function SimilarFundsCard({ isin }: Props) {
  const [funds, setFunds] = useState<SimilarFund[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/api/fonds/${isin}/similar?limit=4`)
      .then(r => r.ok ? r.json() : { data: [] })
      .then(json => setFunds(json.data ?? []))
      .catch(() => setFunds([]))
      .finally(() => setLoading(false));
  }, [isin]);

  if (loading || funds.length === 0) return null;

  return (
    <Card className="px-6 py-5">
      <h3 className="text-label uppercase tracking-widest text-muted font-semibold mb-4">
        Fonds similaires
      </h3>
      <div className="grid grid-cols-2 gap-3">
        {funds.map(f => (
          <Link
            key={f.isin}
            href={`/fonds/${f.isin}`}
            className="group flex flex-col gap-2 p-3 rounded-xl border border-line-soft hover:border-line hover:bg-cream transition-all"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-meta font-medium text-ink leading-tight truncate group-hover:text-accent transition-colors">
                  {f.name}
                </p>
                <p className="text-caption text-muted font-mono mt-0.5">{f.isin}</p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <SfdrBadge article={f.sfdr_article} />
                <SriBadge sri={f.risk_score} />
              </div>
            </div>
            <div className="flex items-center gap-3 text-label flex-wrap">
              {f.ter != null && (
                <span className="text-muted">
                  {ongoingChargeShort(f.product_type)} <span className="font-mono text-ink-2">{fmtFees(f.ter)}</span>
                </span>
              )}
              {f.performance_3y != null && (
                <span className={`font-mono font-medium ${f.performance_3y >= 0 ? "text-ok" : "text-danger"}`}>
                  {pct(f.performance_3y, true)} 3A
                </span>
              )}
              {f.performance_1y != null && f.performance_3y == null && (
                <span className={`font-mono font-medium ${f.performance_1y >= 0 ? "text-ok" : "text-danger"}`}>
                  {pct(f.performance_1y, true)} 1A
                </span>
              )}
            </div>
          </Link>
        ))}
      </div>
    </Card>
  );
}
