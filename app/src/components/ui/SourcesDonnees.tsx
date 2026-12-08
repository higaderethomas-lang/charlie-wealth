"use client";

import { useEffect, useState } from "react";
import { Card } from "@/components/ui/Card";

/** Liste « groupe : source et date », ou lignes simples. */
export function SourcesListe({ lignes }: { lignes: (string | { groupe: string; texte: string })[] }) {
  return (
    <ul className="mt-3 space-y-1.5 text-body-sm text-ink-2">
      {lignes.map((l) =>
        typeof l === "string" ? (
          <li key={l}>{l}</li>
        ) : (
          <li key={l.groupe} className="flex flex-wrap gap-x-2">
            <span className="text-ink font-medium">{l.groupe}</span>
            <span>{l.texte}</span>
          </li>
        ),
      )}
    </ul>
  );
}

/** Carte « Sources des données » d'un ensemble de fonds, lue sur le serveur. */
export function SourcesPortefeuille({ isins }: { isins: string[] }) {
  const cle = [...new Set(isins)].sort().join(",");
  const [lignes, setLignes] = useState<string[] | null>(null);

  useEffect(() => {
    let vivant = true;
    if (!cle) return;
    fetch("/api/provenance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isins: cle.split(",") }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((d: { lignes?: string[] } | null) => {
        if (vivant) setLignes(d?.lignes ?? null);
      });
    return () => {
      vivant = false;
    };
  }, [cle]);

  if (!lignes || lignes.length === 0) return null;
  return (
    <Card className="px-6 py-5">
      <h3 className="text-label uppercase tracking-widest text-muted font-semibold">Sources des données</h3>
      <SourcesListe lignes={lignes} />
    </Card>
  );
}
