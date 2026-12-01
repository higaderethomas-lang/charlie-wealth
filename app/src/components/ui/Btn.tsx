"use client";

import React from "react";
import { btnClass, type BtnSize, type BtnVariant } from "@/components/ui/controlStyles";

// Toujours rendu en <button> : pour une navigation, utiliser <Link> (avec
// `chipClass` de Chip pour une pastille). Ne pas rétablir de prop `href`/`as`
// ici sans implémenter le rendu correspondant, sinon l'appelant croit produire
// un lien et obtient un bouton inerte.
//
// `btnClass` vit dans `controlStyles.ts`, un module SANS `"use client"` : une page
// rendue sur le serveur ne peut pas appeler une fonction exportée d'ici, elle lève
// « Attempted to call btnClass() from the server » et rend 500. Il reste réexporté ici
// pour que rien ne change côté appelants clients.
export { btnClass };

interface BtnProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: BtnVariant;
  size?: BtnSize;
  loading?: boolean;
}

export function Btn({
  variant = "outline",
  size = "md",
  loading = false,
  children,
  className = "",
  disabled,
  ...props
}: BtnProps) {
  return (
    <button
      className={`${btnClass(variant, size)} ${className}`}
      disabled={disabled || loading}
      {...props}
    >
      {loading ? (
        <span className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
      ) : null}
      {children}
    </button>
  );
}
