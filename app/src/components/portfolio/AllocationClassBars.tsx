import { Card } from "@/components/ui/Card";
import { CLASS_COLORS, CLASS_COLOR_FALLBACK } from "@/lib/chartColors";
import type { ClassBreakdownRow } from "@/lib/allocationRationale";

// Répartition par classe d'actifs : une barre empilée (composition d'un coup
// d'œil) puis la liste classée par poids. Le « rôle » textuel de chaque classe
// est supprimé — la couleur et le poids portent l'information, pas une glose.

const fmtPct = (n: number) => `${n.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;
const colorOf = (assetClass: string) => CLASS_COLORS[assetClass] ?? CLASS_COLOR_FALLBACK;
// Repli si la classe d'un support n'a pas de libellé (fonds non résolu côté
// analyse : label vide OU undefined) : « Autres » plutôt qu'une puce nue, sans
// exposer le trou de données.
const labelOf = (label?: string | null) => (label ?? "").trim() || "Autres";

export function AllocationClassBars({ rows }: { rows: ClassBreakdownRow[] }) {
  const sorted = [...rows].filter((r) => r.weight > 0).sort((a, b) => b.weight - a.weight);
  if (sorted.length === 0) return null;

  return (
    <Card className="px-5 py-5">
      <h3 className="text-title text-ink font-semibold mb-3">Répartition par classe d&apos;actifs</h3>

      {/* Barre empilée : composition globale en une seule ligne. */}
      <div className="flex h-3 rounded-full overflow-hidden mb-4">
        {sorted.map((c) => (
          <div
            key={c.assetClass}
            style={{ width: `${c.weight}%`, backgroundColor: colorOf(c.assetClass) }}
            title={`${labelOf(c.label)} : ${fmtPct(c.weight)}`}
          />
        ))}
      </div>

      {/* Liste classée. */}
      <ul className="space-y-2.5">
        {sorted.map((c) => (
          <li key={c.assetClass} className="flex items-center gap-3">
            <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: colorOf(c.assetClass) }} />
            <span className="text-meta text-ink-2 truncate flex-1 min-w-0">{labelOf(c.label)}</span>
            <span className="text-meta text-ink font-semibold tabular-nums shrink-0">{fmtPct(c.weight)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
