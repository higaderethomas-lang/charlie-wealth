// Les deux façons de titrer, et il n'y en a que deux.
//
// Elles vivaient à trois endroits : `SectionLabel` sous `components/portfolio/`
// alors que le cabinet et les simulateurs l'importaient déjà, `CardTitle` et
// `SubLabel` déclarés en privé dans `FeeResults.tsx`. Trois graphies pour deux
// rôles, et aucune à l'endroit où la charte dit de chercher une primitive.

import React from "react";

/** Nom de la carte. Un seul mot fort, jamais de sous-titre décoratif. */
export function CardTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-title text-ink font-semibold">
      {children}
    </h2>
  );
}

/**
 * Intitulé d'un groupe DANS un écran ou une carte (composition, frais,
 * performance). Typographie unique et courte, partagée par « construire »,
 * « analyser », les simulateurs et le cabinet, pour un rendu identique.
 *
 * `spaced` porte le rythme entre deux groupes qui se suivent. À couper quand le
 * parent gère déjà l'espacement, sinon le libellé décroche : dans une ligne en
 * `flex items-center`, un `pt-3` sur le seul titre le désaligne du contrôle
 * qui lui fait face.
 *
 * 🛑 `h3`, PAS `h2`. C'est un intitulé de groupe DANS une carte, donc subordonné
 * au `CardTitle` ci-dessus, qui est un `h2` — et il rendait pourtant le même
 * niveau, à 10 px contre 18. Un lecteur d'écran annonçait donc « ALLER PLUS
 * LOIN » au même rang que le titre de la page, et l'outline d'un écran de
 * résultat descendait 28 px, 22 px, puis 10 px sans changer de niveau. La
 * hiérarchie sémantique suit la hiérarchie visuelle : h1 page, h2 carte,
 * h3 groupe.
 */
export function SectionLabel({
  children,
  spaced = true,
  className = "",
}: {
  children: React.ReactNode;
  spaced?: boolean;
  className?: string;
}) {
  return (
    <h3
      className={`text-caption uppercase tracking-widest text-muted font-semibold ${
        spaced ? "pt-3 first:pt-0" : ""
      } ${className}`}
    >
      {children}
    </h3>
  );
}
