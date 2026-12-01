import React from "react";

/**
 * Coquille de page standard — calquée sur l'accueil (la référence). Zone
 * scrollable sur fond crème, padding px-4/8 py-10, contenu centré à 1040px.
 * Toutes les pages « contenu » l'utilisent : même largeur, mêmes marges,
 * une seule source (pas une version par page).
 */
export function PageShell({
  children,
  className = "",
  maxWidth = "1040px",
}: {
  children: React.ReactNode;
  className?: string;
  maxWidth?: string;
}) {
  return (
    <div className="h-full overflow-y-auto bg-cream px-4 sm:px-8 py-10">
      <div className={`mx-auto ${className}`} style={{ maxWidth }}>{children}</div>
    </div>
  );
}

