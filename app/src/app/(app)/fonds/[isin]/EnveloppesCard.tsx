import type { FundDetailHF } from "@/lib/types";
import { Card } from "@/components/ui/Card";
import { Check, X } from "@/components/ui/icons";

function EnvRow({
  label,
  eligible,
}: {
  label: string;
  eligible: boolean | null;
}) {
  if (eligible == null) return null;
  return (
    <div className="flex items-center gap-2 py-1.5">
      {eligible ? (
        <Check size={14} className="text-ok shrink-0" />
      ) : (
        <X size={13} className="text-muted-2 shrink-0" />
      )}
      <span className={`text-meta ${eligible ? "text-ink-2 font-medium" : "text-muted"}`}>{label}</span>
    </div>
  );
}

export function EnveloppesCard({ fund }: { fund: FundDetailHF }) {
  const allNull =
    fund.pea_eligible == null &&
    fund.per_eligible == null &&
    fund.av_lux_eligible == null &&
    fund.av_fr_eligible == null &&
    fund.pea_pme_eligible == null &&
    fund.cto_eligible == null;

  return (
    <Card className="px-6 py-5">
      <h3 className="text-label uppercase tracking-widest text-muted font-semibold mb-4">Éligibilités</h3>
      {allNull ? (
        <p className="text-meta text-muted text-center py-4">Éligibilités non renseignées</p>
      ) : (
        <div className="grid grid-cols-2 gap-x-8 gap-y-0.5">
          <EnvRow label="PEA"           eligible={fund.pea_eligible} />
          <EnvRow label="PEA-PME"       eligible={fund.pea_pme_eligible} />
          <EnvRow label="PER"           eligible={fund.per_eligible} />
          <EnvRow label="CTO"           eligible={fund.cto_eligible} />
          <EnvRow label="AV France"     eligible={fund.av_fr_eligible} />
          <EnvRow label="AV Luxembourg" eligible={fund.av_lux_eligible} />
        </div>
      )}
    </Card>
  );
}
