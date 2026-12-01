"use client";

import React from "react";
import { ChevronDown } from "@/components/ui/icons";

// Liste déroulante. Source UNIQUE de ce contrôle dans l'app.
//
// Huit `<select>` cohabitaient avec six habillages : sept laissaient l'`appearance`
// native, donc le chrome de l'OS (flèche système, padding système, hauteur
// système) au milieu d'une interface qui dessine tout le reste ; le huitième
// posait `appearance-none` et un chevron à lui. S'y ajoutaient deux rayons
// (`md`/`lg`), trois fonds (`paper`, `paper-2`, hérité), trois classes de texte,
// et un focus visible sur la moitié d'entre eux. Sur la fiche fonds, le sélecteur
// d'enveloppe se lisait comme un contrôle étranger collé dans la carte.
//
// Le chevron est dessiné ici, pas par l'OS : c'est ce qui permet à la hauteur et
// au rayon de suivre l'échelle de `Btn`.
//
// `sm` s'aligne sur `Btn sm` (min-h-8, rounded-md), `md` sur `Btn md` (min-h-9,
// rounded-lg). Ne pas ajouter de taille intermédiaire.

type SelectSize = "sm" | "md";

// `size` natif d'un `<select>` est un NOMBRE (le nombre de lignes visibles d'une
// liste ouverte) : on l'écarte pour reprendre le nom sur l'échelle de `Btn`.
// Personne n'utilise le `size` natif ici, et deux sens pour un même attribut
// piégeraient le prochain appelant.
interface SelectProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "size"> {
  size?: SelectSize;
  /** Occupe toute la largeur disponible (formulaires en colonne). */
  block?: boolean;
}

const sizes: Record<SelectSize, string> = {
  sm: "min-h-8 pl-2.5 pr-7 py-1 text-meta rounded-md",
  md: "min-h-9 pl-3 pr-8 py-1.5 text-body rounded-lg",
};

const BASE =
  "appearance-none border border-line bg-paper text-ink-2 font-medium cursor-pointer " +
  "transition-colors duration-100 hover:bg-paper-2 focus:outline-none focus:border-accent/50 " +
  "disabled:opacity-40 disabled:cursor-not-allowed";

export function Select({
  size = "sm",
  block = false,
  className = "",
  children,
  ...rest
}: SelectProps) {
  return (
    <span className={`relative inline-flex items-center ${block ? "w-full" : ""}`}>
      <select
        {...rest}
        className={`${BASE} ${sizes[size]} ${block ? "w-full" : ""} ${className}`}
      >
        {children}
      </select>
      {/* `pointer-events-none` : le chevron est un décor du contrôle, pas une
          cible. Sans cela, le clic pile dessus n'ouvre pas la liste. */}
      <ChevronDown
        size={size === "sm" ? 12 : 14}
        className="pointer-events-none absolute right-2.5 text-muted"
        aria-hidden
      />
    </span>
  );
}
