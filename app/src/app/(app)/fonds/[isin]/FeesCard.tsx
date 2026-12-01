import { fmtFees } from "@/lib/format";
import type { FundDetailHF } from "@/lib/types";
import { Card } from "@/components/ui/Card";
import { SpecGrid, SpecRow } from "./SpecGrid";

function FeeRow({
  label,
  value,
  highlight,
}: {
  label: string;
  value: number | null;
  highlight?: boolean;
}) {
  return (
    <SpecRow
      label={label}
      value={fmtFees(value == null ? null : value * 100)}
      mono
      tone={value == null ? "muted" : highlight ? "accent" : "default"}
    />
  );
}

export function FeesCard({ fund }: { fund: FundDetailHF }) {
  // Les frais courants sont dans le bandeau KPI en haut de fiche, à la même
  // valeur : la carte ne les redit pas (design.md, principe 4). Elle porte le
  // détail que le bandeau ne montre pas — entrée, sortie, surperformance,
  // rétrocession, durée recommandée.
  const hasData =
    fund.entry_fee_max != null ||
    fund.exit_fee_max != null ||
    fund.performance_fee != null ||
    fund.retrocession_cgp != null ||
    fund.holding_period_years != null;

  // Même règle que RisqueCard : rien à ajouter au bandeau, la carte disparaît.
  // Le bandeau dit déjà « Frais courants - » quand on ne les connaît pas ; une
  // carte qui répète l'absence n'apporte rien (design.md, principe 2).
  if (!hasData) return null;

  return (
    <Card className="px-6 py-5">
      <h3 className="text-label uppercase tracking-widest text-muted font-semibold mb-4">Frais</h3>
      <SpecGrid>
        <FeeRow label="Frais d'entrée max"        value={fund.entry_fee_max} />
        <FeeRow label="Frais de sortie max"        value={fund.exit_fee_max} />
        <FeeRow label="Commission de surperf."     value={fund.performance_fee} />
        <FeeRow label="Rétrocession CGP"           value={fund.retrocession_cgp} highlight />
        {fund.holding_period_years != null && (
          <SpecRow label="Durée recommandée" value={`${fund.holding_period_years} ans`} mono />
        )}
      </SpecGrid>
      {fund.retrocession_cgp != null && (
        <p className="text-caption text-muted-2 mt-3">
          Rétrocession estimée (part des frais courants), hors accord de distribution spécifique.
        </p>
      )}
    </Card>
  );
}
