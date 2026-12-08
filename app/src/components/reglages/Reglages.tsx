"use client";

import { HistoriqueVl } from "./HistoriqueVl";
import { useState } from "react";
import { PageShell } from "@/components/ui/Page";
import { DepotFonds } from "@/components/reglages/DepotFonds";
import { CleIa } from "@/components/reglages/CleIa";
import { EtatBase } from "@/components/reglages/EtatBase";
import { Sauvegarde } from "@/components/reglages/Sauvegarde";
import { Version } from "@/components/reglages/Version";

/** Écran Réglages. Une écriture dans la base fait relire « Ma base » et « Sauvegarde ». */
export function Reglages() {
  const [versionBase, setVersionBase] = useState(0);
  return (
    <PageShell>
      <div className="space-y-5">
        <DepotFonds onEcrit={() => setVersionBase((v) => v + 1)} />
        <CleIa />
        <HistoriqueVl />
        <EtatBase version={versionBase} />
        <Sauvegarde version={versionBase} onEcrit={() => setVersionBase((v) => v + 1)} />
        <Version />
      </div>
    </PageShell>
  );
}
