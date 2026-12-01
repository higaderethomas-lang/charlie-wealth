"use client";

import React from "react";
import { chipClass } from "@/components/ui/controlStyles";

// Pastille d'option (choix unique dans une rangée) — style canonique de l'app :
// terracotta pleine quand active, contour discret sinon. Source unique pour tous
// les sélecteurs (profil, horizon, objectif, moteur de pondération, durée…) afin
// que les mêmes choix aient le même bouton partout.
//
// `chipClass` vit dans `controlStyles.ts`, un module SANS `"use client"` : une page
// rendue sur le serveur ne peut pas appeler une fonction exportée d'ici. Il reste
// réexporté pour que rien ne change côté appelants clients.
export { chipClass };

export function Chip({
  active,
  className = "",
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { active: boolean }) {
  return (
    <button type="button" className={`${chipClass(active)} ${className}`} {...props}>
      {children}
    </button>
  );
}
