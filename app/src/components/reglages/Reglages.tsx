"use client";

import { useState } from "react";
import { PageShell } from "@/components/ui/Page";
import { DepotFonds } from "@/components/reglages/DepotFonds";
import { CleIa } from "@/components/reglages/CleIa";
import { EtatBase } from "@/components/reglages/EtatBase";

/** Écran Réglages : trois cartes. Une écriture dans la base fait relire « Ma base ». */
export function Reglages() {
  const [versionBase, setVersionBase] = useState(0);
  return (
    <PageShell>
      <div className="space-y-5">
        <DepotFonds onEcrit={() => setVersionBase((v) => v + 1)} />
        <CleIa />
        <EtatBase version={versionBase} />
      </div>
    </PageShell>
  );
}
