"use client";

import { Chip } from "@/components/ui/Chip";

/** Filtre par assureur en un clic : une pastille par assureur de la vue, plusieurs à la fois. */
export function PastillesAssureurs({
  assureurs,
  choisis,
  onChange,
}: {
  assureurs: string[];
  choisis: string[];
  onChange(next: string[]): void;
}) {
  if (assureurs.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Assureurs">
      <span className="text-meta text-muted mr-1">Assureurs</span>
      {assureurs.map((a) => {
        const actif = choisis.includes(a);
        return (
          <Chip
            key={a}
            active={actif}
            aria-pressed={actif}
            onClick={() => onChange(actif ? choisis.filter((c) => c !== a) : [...choisis, a])}
          >
            {a}
          </Chip>
        );
      })}
      {choisis.length > 0 && (
        <button
          type="button"
          onClick={() => onChange([])}
          className="text-meta text-accent font-medium underline underline-offset-2 ml-1"
        >
          Tout effacer
        </button>
      )}
    </div>
  );
}
