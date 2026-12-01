import { Card } from "@/components/ui/Card";
import type { AllocationPresentation } from "@/lib/allocationRationale";
import { sfdrShort } from "@/lib/sustainability";

// Distribution du risque : poids par cran SRI (barres) + articles SFDR (chips).
// Extraite d'AllocationReport pour vivre à côté de la répartition par classe
// (colonne gauche), face à l'exposition géo/secteurs — deux lectures du même
// portefeuille, hauteurs équilibrées.

function fmtPct(n: number | null | undefined): string {
  return n == null ? "-" : `${n.toFixed(1).replace(".", ",")} %`;
}

export function RiskDistribution({ riskProfile }: { riskProfile: AllocationPresentation["riskProfile"] }) {
  const maxSri = Math.max(1, ...riskProfile.sriDistribution.map((b) => b.weight));
  return (
    <Card className="px-5 py-5">
      <h3 className="text-title text-ink font-semibold mb-3">Distribution du risque</h3>
      <div className="space-y-1.5">
        {riskProfile.sriDistribution.map((b) => (
          <div key={b.sri} className="flex items-center gap-2">
            <span className="w-12 text-meta text-muted shrink-0">SRI {b.sri}</span>
            <div className="flex-1 h-2 rounded bg-paper-2 overflow-hidden">
              <div
                className="h-full rounded"
                style={{
                  width: `${(b.weight / maxSri) * 100}%`,
                  backgroundColor: b.sri <= 2 ? "var(--color-ok)" : b.sri <= 4 ? "var(--color-warn)" : "var(--color-danger)",
                }}
              />
            </div>
            <span className="w-12 text-meta text-ink-2 text-right shrink-0 tabular-nums">{fmtPct(b.weight)}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 mt-3">
        {riskProfile.sfdrDistribution.map((d) => (
          <span key={String(d.article)} className="text-label px-2 py-0.5 rounded-full border border-line text-ink-2 bg-paper-2">
            {/* `Art. {d.article}` rendait « Art. n/a » depuis que le seau des
                articles inconnus existe pour de vrai. La forme courte partagée
                dit « n.c. », comme toute valeur absente ailleurs. */}
            {sfdrShort(typeof d.article === "number" ? d.article : null)} : {fmtPct(d.weight)}
          </span>
        ))}
      </div>
    </Card>
  );
}
