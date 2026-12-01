"use client";

import { useState } from "react";
import { pct, perfNetteClient, CONTRACT_FEE_DEFAULTS, CONTRACT_FEE_LABELS } from "@/lib/format";
import type { FundDetailHF } from "@/lib/types";
import { Card } from "@/components/ui/Card";
import { Select } from "@/components/ui/Select";

// Enveloppes proposées, dans l'ordre d'affichage du sélecteur.
const ENVELOPES = ["AV-FR", "AV-LUX", "PER", "PEA", "PEA-PME", "CTO"] as const;

// Choisit l'enveloppe par défaut selon l'éligibilité du fonds (la plus courante
// d'abord). Fallback AV-FR (cas le plus fréquent en distribution CGP).
function defaultEnvelope(fund: FundDetailHF): string {
  if (fund.av_fr_eligible) return "AV-FR";
  if (fund.av_lux_eligible) return "AV-LUX";
  if (fund.per_eligible) return "PER";
  if (fund.pea_eligible) return "PEA";
  if (fund.pea_pme_eligible) return "PEA-PME";
  if (fund.cto_eligible) return "CTO";
  return "AV-FR";
}

// Bloc de période : le net contrat (chiffre client) mis en avant, le brut du
// fonds en secondaire. Trois blocs côte à côte remplissent la largeur de la carte.
function NetBlock({ label, gross, fee }: { label: string; gross: number | null; fee: number }) {
  const net = perfNetteClient(gross, fee);
  return (
    <div className="rounded-xl border border-line-soft p-4">
      <p className="text-label text-muted mb-2">{label}</p>
      <p className={`text-title font-mono font-medium leading-none ${net == null ? "text-muted-2" : net < 0 ? "text-warn" : "text-ink"}`}>
        {net == null ? "-" : pct(net, true)}
      </p>
      <p className="text-caption text-muted-2 mt-1.5 font-mono">
        Brut {gross == null ? "-" : pct(gross, true)}
      </p>
    </div>
  );
}

export function PerfNetteCard({ fund }: { fund: FundDetailHF }) {
  const [env, setEnv] = useState<string>(() => defaultEnvelope(fund));

  // Rien à montrer sans aucune performance (on masque, sans le signaler).
  if (fund.performance_1y == null && fund.performance_3y == null && fund.performance_5y == null) {
    return null;
  }

  const fee = CONTRACT_FEE_DEFAULTS[env] ?? 0;

  return (
    <Card className="px-6 py-5">
      <h3 className="text-label uppercase tracking-widest text-muted font-semibold mb-4">
        Performance nette pour le client
      </h3>

      <div className="flex items-center gap-2 mb-4">
        <label htmlFor="env-select" className="text-label text-muted">Enveloppe</label>
        <Select
          id="env-select"
          value={env}
          onChange={(e) => setEnv(e.target.value)}
        >
          {ENVELOPES.map((e) => (
            <option key={e} value={e}>{CONTRACT_FEE_LABELS[e]}</option>
          ))}
        </Select>
        <span className="text-label text-muted-2 font-mono">
          {fee > 0 ? `− ${pct(fee)}/an` : "0 %/an"}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <NetBlock label="1 an"              gross={fund.performance_1y} fee={fee} />
        <NetBlock label="3 ans (annualisé)" gross={fund.performance_3y} fee={fee} />
        <NetBlock label="5 ans (annualisé)" gross={fund.performance_5y} fee={fee} />
      </div>
    </Card>
  );
}
