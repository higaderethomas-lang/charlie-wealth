import React from "react";

// Grille de spécifications : des paires label → valeur réparties sur 2 colonnes
// (à partir de sm), pour qu'une carte pleine largeur remplisse densément sa ligne
// au lieu d'étirer une seule colonne étroite avec un grand vide au milieu.
//
// Les séparateurs sont des `border-top` (pas -bottom) et on retire celui de la
// PREMIÈRE rangée : filet entre les lignes uniquement, jamais de trait résiduel
// sous la dernière (quel que soit le nombre de lignes, pair ou impair). La 1re
// rangée = enfant 1 (toujours) + enfant 2 (à sm : la cellule droite en 2 colonnes).
export function SpecGrid({ children }: { children: React.ReactNode }) {
  return (
    <dl className="grid grid-cols-1 sm:grid-cols-2 sm:gap-x-10 [&>*:first-child]:border-t-0 sm:[&>*:nth-child(2)]:border-t-0">
      {children}
    </dl>
  );
}

type Tone = "default" | "muted" | "warn" | "accent" | "ok";

const TONE_CLS: Record<Tone, string> = {
  default: "text-ink-2",
  muted: "text-muted-2",
  warn: "text-warn",
  accent: "text-accent",
  ok: "text-ok",
};

// Une ligne label → valeur. `wide` la fait courir sur les deux colonnes (utile
// pour une valeur riche : puces, étoiles…). Rien n'est rendu si la valeur est vide.
export function SpecRow({
  label,
  value,
  tone = "default",
  mono = false,
  wide = false,
}: {
  label: string;
  value: React.ReactNode;
  tone?: Tone;
  mono?: boolean;
  wide?: boolean;
}) {
  if (value == null || value === "") return null;
  return (
    <div
      className={`flex items-baseline justify-between gap-4 py-2.5 border-t border-line-soft ${
        wide ? "sm:col-span-2" : ""
      }`}
    >
      <dt className="text-meta text-muted">{label}</dt>
      <dd className={`text-meta text-right font-medium ${mono ? "font-mono" : ""} ${TONE_CLS[tone]}`}>
        {value}
      </dd>
    </div>
  );
}
