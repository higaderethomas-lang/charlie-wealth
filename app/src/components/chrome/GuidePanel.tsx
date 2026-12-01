"use client";

import { useRef } from "react";
import { usePathname } from "next/navigation";
import { X } from "@/components/ui/icons";
import { guideForPath } from "@/lib/pageGuide";
import { ouvrirVisite } from "@/lib/tour";
import { useDialogKeyboard } from "@/lib/dialogKeyboard";

// Panneau « Charlie » : remplace l'ancien chatbot par une explication contextuelle
// de la page courante (ce qu'elle contient, comment l'exploiter pleinement). Le
// contenu suit la navigation via usePathname() ; la sélection vit dans lib/pageGuide.

interface GuidePanelProps {
  open: boolean;
  onClose: () => void;
}

export function GuidePanel({ open, onClose }: GuidePanelProps) {
  const pathname = usePathname();
  const guide = guideForPath(pathname ?? "/");
  const card = useRef<HTMLDivElement>(null);

  // Échap ferme le panneau. PAS de piège à focus : ce panneau est volontairement
  // NON modal (aucun voile, la page reste utilisable derrière). Y enfermer la
  // tabulation retiendrait l'utilisateur dans une aide qu'il n'a pas demandée —
  // c'est aussi pourquoi il ne porte pas `aria-modal`.
  useDialogKeyboard({ open, card, onClose, trap: false });

  if (!open) return null;

  return (
    <div
      ref={card}
      className="c-pop fixed right-2 md:right-4 z-50 w-[360px] max-w-[calc(100vw-1rem)] bg-cream border border-line rounded-xl shadow-[0_12px_40px_oklch(0.22_0_0_/_0.18)] flex flex-col overflow-hidden"
      style={{ top: "62px", maxHeight: "min(78vh, 620px)" }}
      role="dialog"
      aria-label={`Guide de la page ${guide.title}`}
    >
      {/* Header — sans séparateur, aligné sur l'ancien panneau */}
      <div className="flex items-start justify-between px-5 pt-4 pb-2 shrink-0">
        <div>
          <span className="text-caption uppercase tracking-widest text-muted font-semibold">
            Charlie · Guide
          </span>
          <h2 className="text-body-lg text-ink leading-tight mt-0.5">
            {guide.title}
          </h2>
        </div>
        <button
          onClick={onClose}
          aria-label="Fermer le guide"
          className="text-muted hover:text-ink transition-colors mt-0.5"
        >
          <X size={14} />
        </button>
      </div>

      {/* Contenu défilant */}
      <div className="flex-1 overflow-y-auto px-5 pb-5 pt-1 min-h-0">
        <p className="text-body text-ink-2 leading-relaxed">{guide.intro}</p>

        {guide.sections.map((section) => (
          <div key={section.heading} className="mt-5">
            <h3 className="text-caption uppercase tracking-widest text-muted font-semibold mb-2.5">
              {section.heading}
            </h3>
            <ul className="flex flex-col gap-2.5">
              {section.items.map((item, i) => (
                <li key={i} className="flex gap-2.5 text-body text-ink leading-relaxed">
                  <span
                    className="mt-2 h-1 w-1 shrink-0 rounded-full bg-accent"
                    aria-hidden="true"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {/* Pied : la visite guidée à la demande (elle ne s'ouvre plus seule sur
          mobile ni sur une fiche atteinte en direct), et la remontée volontaire
          d'un problème ou d'une idée. */}
      <div className="shrink-0 border-t border-line-soft px-5 py-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <button
          type="button"
          onClick={() => {
            onClose();
            ouvrirVisite();
          }}
          data-track="Voir la visite guidée"
          className="text-meta text-muted hover:text-ink transition-colors"
        >
          Voir la visite guidée
        </button>
      </div>
    </div>
  );
}
