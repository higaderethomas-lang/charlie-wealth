"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  X, ArrowLeft, ArrowRight, Check,
  Search, TrendingUp, Shield, HelpCircle, Sigma, Calculator,
} from "@/components/ui/icons";
import {
  TOUR_OPEN_EVENT,
  TOUR_STEPS,
  isTourDone,
  markTourDone,
  setVisiteAffichee,
  visiteSpontaneePermise,
  type TourStep,
} from "@/lib/tour";
import { useScrollLock } from "@/lib/scrollLock";
import { useDialogKeyboard } from "@/lib/dialogKeyboard";

// Icône par étape — gardée hors du module de données (lib/tour) pour que
// celui-ci reste pur et testable. Une icône par onglet, la même que dans le
// rail : c'est ce qui permet de reconnaître l'onglet une fois la visite fermée.
function StepIcon({ stepKey, size = 20 }: { stepKey: TourStep["key"]; size?: number }) {
  switch (stepKey) {
    case "recherche": return <Search size={size} strokeWidth={1.7} />;
    case "portefeuille": return <TrendingUp size={size} strokeWidth={1.7} />;
    case "simulateurs": return <Sigma size={size} strokeWidth={1.7} />;
    case "frais": return <Calculator size={size} strokeWidth={1.7} />;
    case "partenaires": return <Shield size={size} strokeWidth={1.7} />;
    case "aide":      return <HelpCircle size={size} strokeWidth={1.7} />;
  }
}

// Petite visite de bienvenue. Présente chaque onglet en une phrase, se ferme à
// tout moment. Spontanée une seule fois, à l'entrée dans l'outil sur écran
// large ; rouverte à la demande depuis le panneau d'aide.
export function WelcomeTour() {
  const [open, setOpen] = useState(false);
  // La page ne défile plus derrière la fenêtre (cf. lib/scrollLock).
  useScrollLock(open);
  const [i, setI] = useState(0);
  const card = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const steps = TOUR_STEPS;

  // Ouverture différée d'un cran pour laisser l'app peindre derrière le voile.
  // Spontanée seulement à l'entrée dans l'outil et sur écran large
  // (`visiteSpontaneePermise`) : sur une fiche atteinte depuis un moteur, ou sur
  // mobile, elle serait un interstitiel. La largeur est relue au moment
  // d'ouvrir, pas au montage.
  useEffect(() => {
    if (isTourDone()) return;
    if (!visiteSpontaneePermise(pathname, window.innerWidth)) return;
    const t = setTimeout(() => {
      if (!visiteSpontaneePermise(pathname, window.innerWidth)) return;
      setI(0);
      setOpen(true);
    }, 450);
    return () => clearTimeout(t);
  }, [pathname]);

  // À la demande (panneau d'aide) : partout, sur toute largeur, même déjà vue.
  useEffect(() => {
    function onDemande() {
      setI(0);
      setOpen(true);
    }
    window.addEventListener(TOUR_OPEN_EVENT, onDemande);
    return () => window.removeEventListener(TOUR_OPEN_EVENT, onDemande);
  }, []);

  // Signale à l'invitation qu'une fenêtre est déjà au premier plan.
  useEffect(() => {
    setVisiteAffichee(open);
    return () => setVisiteAffichee(false);
  }, [open]);

  function finish() {
    markTourDone();
    setOpen(false);
  }

  // Échap, piège à focus et restitution du focus : source unique (lib/dialogKeyboard).
  // La fenêtre promet `aria-modal="true"` ; sans piège, la tabulation partait
  // dans la page derrière le voile et la visite restait inatteignable au clavier.
  useDialogKeyboard({ open, card, onClose: finish });

  // Les flèches restent ici : elles pilotent les étapes, pas la fenêtre.
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "ArrowRight") setI((v) => Math.min(v + 1, steps.length - 1));
      else if (e.key === "ArrowLeft") setI((v) => Math.max(v - 1, 0));
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, steps.length]);

  if (!open) return null;

  const step = steps[i];
  const first = i === 0;
  const last = i === steps.length - 1;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Visite guidée"
    >
      <div className="absolute inset-0 bg-ink/20" onClick={finish} />

      <div
        ref={card}
        tabIndex={-1}
        className="c-pop relative w-full max-w-[380px] bg-paper border border-line rounded-2xl shadow-xl p-6 outline-none"
      >
        {/* Zone de 32px autour d'une croix qui en fait 15 : la cible tactile
            respecte la charte sans grossir l'icône. */}
        <button
          onClick={finish}
          aria-label="Fermer la visite"
          className="absolute top-1.5 right-1.5 w-8 h-8 flex items-center justify-center rounded-lg text-muted hover:text-ink hover:bg-paper-2 transition-colors"
        >
          <X size={15} />
        </button>

        {/* Étape : numéro discret + icône de l'onglet */}
        <div className="flex items-center gap-3 mb-4">
          <div className="w-11 h-11 shrink-0 rounded-lg bg-accent-soft text-accent-ink flex items-center justify-center">
            <StepIcon stepKey={step.key} />
          </div>
          <span
            className="text-caption text-muted-2 tabular-nums"
            style={{ fontFamily: "var(--font-mono)" }}
          >
            {i + 1} / {steps.length}
          </span>
        </div>

        {/* Pas de bandeau « Bienvenue » sur la première étape : « 1 / 6 » juste
            au-dessus dit déjà qu'on démarre, et empiler bandeau + titre + texte
            est le premier réflexe à couper (design.md, hiérarchie). */}
        {/* `text-title`, comme les trois autres fenêtres du produit. Elle portait
            `text-subhead font-semibold` : un titre de fenêtre écrit au niveau
            « sous-titre », rattrapé par du gras. Deux tailles pour un même niveau, et
            `design.md` hiérarchise par la taille et la couleur, pas par le gras. */}
        <h2 className="text-title text-ink">
          {step.title}
        </h2>

        {/* Corps en text-body/ink-2 : c'est le contenu de la fenêtre, pas une
            légende. En text-meta/muted il tombait à 4,2:1 de contraste, sous le
            seuil AA. Pas de leading- par-dessus, la classe le porte déjà. */}
        <p className="text-body text-ink-2 mt-2">{step.body}</p>

        {/* Pastilles de progression, cliquables pour sauter à une étape. La
            pastille visible fait 6px ; le bouton qui la porte fait 24x32, le
            minimum atteignable au doigt (WCAG 2.5.8). Les cibles se touchent
            sans se chevaucher — d'où `w-6` plutôt qu'un padding à marge
            négative, qui aurait fait mordre chaque pastille sur ses voisines et
            envoyé le clic sur la mauvaise étape. Les marges négatives du
            conteneur rattrapent l'encombrement ajouté. */}
        <div className="flex items-center mt-3 -mb-2 -ml-1.5" role="tablist" aria-label="Étapes">
          {steps.map((s, idx) => (
            <button
              key={s.key}
              onClick={() => setI(idx)}
              aria-label={`Étape ${idx + 1} : ${s.title}`}
              aria-selected={idx === i}
              role="tab"
              className="h-8 w-6 flex items-center justify-center group"
            >
              <span
                aria-hidden
                className={`block h-1.5 rounded-full transition-all ${
                  idx === i ? "w-5 bg-accent-ink" : "w-1.5 bg-line group-hover:bg-muted-2"
                }`}
              />
            </button>
          ))}
        </div>

        {/* Actions */}
        <div className="flex items-center justify-between mt-5">
          {last ? (
            <span />
          ) : (
            <button
              onClick={finish}
              className="text-meta text-muted hover:text-ink transition-colors py-2 -my-2 px-1 -mx-1"
            >
              Passer
            </button>
          )}

          <div className="flex items-center gap-2">
            {!first && (
              <button
                onClick={() => setI((v) => Math.max(v - 1, 0))}
                className="flex items-center gap-1 text-meta font-medium text-ink-2 hover:text-ink px-3 py-2 rounded-lg hover:bg-paper-2 transition-colors"
              >
                <ArrowLeft size={14} /> Précédent
              </button>
            )}

            {last ? (
              <button
                onClick={finish}
                className="flex items-center gap-1.5 bg-ink text-paper rounded-lg px-4 py-2 text-meta font-medium hover:bg-ink-strong transition-colors active:translate-y-px"
              >
                <Check size={14} /> Terminer
              </button>
            ) : (
              <button
                onClick={() => setI((v) => Math.min(v + 1, steps.length - 1))}
                className="flex items-center gap-1.5 bg-ink text-paper rounded-lg px-4 py-2 text-meta font-medium hover:bg-ink-strong transition-colors active:translate-y-px"
              >
                Suivant <ArrowRight size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
