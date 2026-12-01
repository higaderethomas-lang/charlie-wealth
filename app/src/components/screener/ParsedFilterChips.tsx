"use client";

import { Tag } from "@/components/ui/Tag";
import { chipsFromFilters, type SearchChip } from "@/lib/searchChips";
import { estHorsPanneau } from "@/lib/screenerParams";
import type { ParsedFilters } from "@/lib/types";

// Ce que la phrase a compris, en puces effaçables. Les libellés sont DÉRIVÉS des
// filtres (cf. lib/searchChips) : une puce n'existe que parce qu'un filtre existe,
// et son « × » retire ce filtre. Jamais de libellés produits par le modèle à côté
// des filtres : le « × » n'ôterait que l'étiquette.

interface ParsedFilterChipsProps {
  filters: ParsedFilters;
  onRemoveChip: (chip: SearchChip) => void;
  /**
   * Ne montrer que les filtres qu'aucune case du panneau ne porte (cf.
   * `CLES_HORS_PANNEAU`). Pour l'écran de RÉGLAGES, où les familles disent déjà le
   * reste : tout répéter en puces au-dessus d'elles serait la redondance du principe 4.
   * Par défaut faux — l'écran de résultat n'a pas de familles sous les yeux, il les
   * montre toutes.
   */
  seulementHorsPanneau?: boolean;
}

export function ParsedFilterChips({ filters, onRemoveChip, seulementHorsPanneau = false }: ParsedFilterChipsProps) {
  const toutes = chipsFromFilters(filters);
  const chips = seulementHorsPanneau
    ? toutes.filter((c) => c.keys.some((k) => estHorsPanneau(k)))
    : toutes;
  if (chips.length === 0) return null;

  return (
    <div className="flex items-center gap-2 overflow-x-auto pb-1 pr-3 scrollbar-none">
      {chips.map((chip) => (
        <Tag
          key={`${chip.keys.join(",")}:${chip.label}`}
          label={chip.label}
          onRemove={() => onRemoveChip(chip)}
          className="shrink-0"
        />
      ))}
    </div>
  );
}
