"use client";

import React, { useState } from "react";
import { Card } from "@/components/ui/Card";
import { ChevronDown, ChevronRight } from "@/components/ui/icons";

// Primitives des grands formulaires de saisie (profil client, portefeuille).
// Partagées et non recopiées : les deux blocs de l'atelier se lisent comme deux
// moitiés du même écran, ce qui ne tient que s'ils sont faits de la même chose.
// Une divergence d'un pixel entre deux copies suffirait à faire passer l'un
// pour l'accessoire de l'autre.

/** Champ nommé : intitulé discret au-dessus, aide facultative en dessous. */
export function FieldGroup({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <p className="text-label font-medium text-muted uppercase tracking-widest">{label}</p>
      {children}
      {hint && <p className="text-caption text-muted-2 leading-snug">{hint}</p>}
    </div>
  );
}

/**
 * Rangée de choix.
 *
 * DEUX FORMES, ET LA BASCULE EST LE SUJET. À partir de `sm`, une seule ligne
 * qui défile : la place ne manque presque jamais, et le retour à la ligne y
 * laisserait une option longue seule sur sa ligne, ce qui rend les blocs
 * inégaux. Un dégradé de bord droit signale ce qui reste à faire défiler.
 *
 * 🛑 SOUS `sm`, LES OPTIONS REVIENNENT À LA LIGNE. Le rail était posé à toutes
 * les largeurs, dégradé compris. Sur un téléphone, la rangée tombe à 274px
 * utiles : le questionnaire du portefeuille y cachait jusqu'à 362px d'options
 * derrière un bord — plus de la moitié des choix de « Classes d'actifs » ou de
 * « Zones géographiques » invisibles, sur vingt-deux rangées. Le défilement
 * horizontal masqué (`scrollbar-none`) n'annonce rien, et un questionnaire dont
 * on ne voit pas les réponses ne se remplit pas : le conseiller choisit parmi
 * les trois premières et croit avoir tout vu. Le retour à la ligne grandit la
 * carte, ce qui est exactement ce qu'un écran étroit permet et qu'un écran
 * large ne veut pas.
 */
export function ChipRow({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative">
      <div className="flex flex-wrap gap-2 sm:flex-nowrap sm:overflow-x-auto sm:scrollbar-none sm:pb-0.5 sm:pr-2">
        {children}
      </div>
      {/* Le dégradé annonce un défilement : il n'a de sens que là où il y en a
          un. Laissé visible en mobile, il posait un voile sur la dernière
          option de chaque ligne, sans plus rien à faire défiler derrière. */}
      <div className="hidden sm:block pointer-events-none absolute -right-5 top-0 bottom-0 w-12 bg-gradient-to-l from-paper via-paper/70 to-transparent" />
    </div>
  );
}

/**
 * Section repliable : en-tête cliquable, corps masquable. Repliée par défaut,
 * toutes sans exception, pour que le formulaire ne ressemble pas à une liste de
 * courses : on n'ouvre que la catégorie utile. Un écran qui s'ouvre sur une
 * section déjà dépliée pousse le reste sous la ligne de flottaison et laisse
 * croire que c'est là qu'il faut commencer.
 *
 * `filled` allume une pastille sur l'en-tête replié : sans elle, un réglage posé
 * puis replié devenait invisible, et le conseiller relançait un calcul sans
 * comprendre d'où venait la contrainte.
 */
export function SectionCard({
  title,
  defaultOpen = false,
  filled = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  filled?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Card className="overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center gap-3 px-5 py-4 text-left hover:bg-paper-2/60 transition-colors"
      >
        {open ? (
          <ChevronDown size={16} className="text-muted shrink-0" />
        ) : (
          <ChevronRight size={16} className="text-muted shrink-0" />
        )}
        <span className="flex-1 text-caption uppercase tracking-[0.08em] text-muted font-semibold">
          {title}
        </span>
        {!open && filled && (
          <span
            className="w-1.5 h-1.5 rounded-full bg-accent shrink-0"
            aria-label="réglages posés dans cette section"
          />
        )}
      </button>
      {/* `pt-3` : l'en-tête se teinte au survol, et cette teinte s'arrête net au
          bas du bouton. Sans respiration, elle venait toucher la première carte
          du contenu — deux surfaces collées, dont l'une change de couleur sous
          la souris, se lisent comme un seul bloc qui déborde. */}
      {open && <div className="px-5 pt-3 pb-5 space-y-5">{children}</div>}
    </Card>
  );
}

/** Champ de saisie standard des formulaires de l'atelier. */
export const formInputCls =
  "w-full border border-line-field rounded-lg px-3 py-2 text-body bg-paper text-ink placeholder:text-muted focus:outline-none focus:border-brown/50 transition-colors";
