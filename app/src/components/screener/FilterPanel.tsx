"use client";

import { X, SlidersHorizontal } from "@/components/ui/icons";
import { Btn } from "@/components/ui/Btn";
import type { ParsedFilters } from "@/lib/types";
import { FilterFamilies } from "./FilterFamilies";

// Tiroir de réglages du tableau de résultats : l'habillage, pas la matière. Les
// six familles et leurs ~24 réglages vivent dans `FilterFamilies`, partagés avec
// le bloc « Filtres » de l'atelier de recherche. Ce fichier ne porte plus que la
// coquille — en-tête, zone défilante, pied collant.

// Réexporté ici parce que le tri des assureurs partenaires a toujours été lu
// depuis ce module (garde nommée `filterPanelPartners.test.ts`).
export { orderInsurersByPartners } from "./FilterFamilies";

interface FilterPanelProps {
  filters: ParsedFilters;
  onChange: (f: ParsedFilters) => void;
  onApply: () => void;
  onReset: () => void;
  onClose: () => void;
  // Libellé du bouton primaire du pied. « Appliquer » dans le screener (on reste
  // sur place) ; « Rechercher » quand le panneau s'ouvre depuis un atelier.
  applyLabel?: string;
  // Largeur du panneau sur ≥ md. 300px en colonne du screener ; élargi quand il
  // s'ouvre en tiroir par-dessus, où il y a plus de place à gauche.
  mdWidthClass?: string;
}

export function FilterPanel({
  filters, onChange, onApply, onReset, onClose, applyLabel = "Rechercher",
  mdWidthClass = "md:w-[300px]",
}: FilterPanelProps) {
  return (
    <div className={`c-slide-in-l flex flex-col shrink-0 bg-cream border border-line overflow-hidden fixed inset-0 z-[60] w-full rounded-none md:static md:z-auto md:inset-auto ${mdWidthClass} md:rounded-xl`}>
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-line shrink-0">
        <div className="flex items-center gap-2">
          <SlidersHorizontal size={14} className="text-muted" strokeWidth={1.7} />
          <span className="text-body font-semibold text-ink">Ajuster les filtres</span>
        </div>
        <button
          onClick={onClose}
          aria-label="Fermer les filtres"
          className="w-7 h-7 flex items-center justify-center rounded-lg border border-line text-muted hover:text-ink hover:bg-paper-2 transition-colors"
        >
          <X size={13} />
        </button>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto px-5">
        <FilterFamilies filters={filters} onChange={onChange} variant="panel" />
      </div>

      {/* Sticky footer */}
      <div className="px-5 py-3.5 border-t border-line flex gap-2 shrink-0 bg-cream">
        <Btn variant="ghost" size="sm" onClick={onReset} className="flex-1">
          Réinitialiser
        </Btn>
        <Btn variant="primary" size="sm" onClick={onApply} className="flex-1">
          {applyLabel}
        </Btn>
      </div>
    </div>
  );
}
