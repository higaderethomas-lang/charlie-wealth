"use client";

import { useEffect, useRef, useState } from "react";
import { Btn } from "@/components/ui/Btn";
import { ArrowRight } from "@/components/ui/icons";
import { insecables } from "@/lib/format";

// Zone de demande en langage naturel : on décrit la situation en plein texte, un
// bouton lance la suite (identifier le simulateur, construire le portefeuille).
// Primitive PARTAGÉE — les deux parcours qui commencent par une phrase doivent
// commencer par le même objet, pas par deux cartes cousines.
//
// Plusieurs lignes, et pas un champ d'une ligne : le CGP décrit un dossier
// (« couple, 52 ans, 300 k€, horizon 10 ans, prudent »), pas un mot-clé. Entrée
// va donc à la ligne ; Cmd/Ctrl + Entrée lance, comme le bouton.

/**
 * Temps de lecture d'un exemple, puis fondu vers le suivant.
 *
 * Le défilement ne fait qu'un tour : il doit donc AVOIR LIEU pendant que le
 * conseiller regarde encore la zone. À 4,2 s par exemple, une liste de six
 * mettait une demi-minute à se montrer — passé les deux premiers, personne
 * n'était plus là pour voir les autres.
 */
const AFFICHAGE_MS = 3000;
/** Durée du fondu. Dans la fourchette sobre de la charte (180–220 ms). */
const FONDU_MS = 200;

/**
 * Fait défiler les exemples tant que la zone est vide et qu'on n'y écrit pas.
 *
 * **Un seul tour, pas une boucle.** Le défilement sert à montrer l'étendue de ce
 * que l'onglet sait lire ; une fois les exemples passés, il n'a plus rien à
 * dire. En boucle, il devient un mouvement permanent dans le coin de l'œil d'un
 * conseiller qui travaille dans le bloc du dessous, ce que la charte appelle une
 * animation décorative. On s'arrête donc sur le dernier exemple, qui reste
 * affiché comme un texte d'invite ordinaire.
 *
 * La rotation se fige aussi au focus et au premier caractère : un exemple qui
 * change pendant qu'on rédige déplace l'attention au pire moment. Elle ne
 * démarre pas du tout si le système demande moins d'animations, où un texte qui
 * bouge tout seul est exactement ce qu'on ne veut pas — l'exemple reste alors
 * fixe, il ne disparaît pas. Même règle que la couverture (`landing/hero.tsx`).
 */
function useExemple(exemples: string[], fige: boolean) {
  const [i, setI] = useState(0);
  const [visible, setVisible] = useState(true);
  const tourne = !fige && i < exemples.length - 1;

  useEffect(() => {
    // Figée en cours de fondu, la zone resterait vide : on rend l'exemple.
    if (!tourne) { setVisible(true); return; }
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    // Deux temps qui se rechaînent : l'effet se rejoue à chaque changement
    // d'indice, ce qui relance le cycle sans intervalle à maintenir.
    const sortie = setTimeout(() => setVisible(false), AFFICHAGE_MS);
    const entree = setTimeout(() => {
      setI((n) => n + 1);
      setVisible(true);
    }, AFFICHAGE_MS + FONDU_MS);
    return () => { clearTimeout(sortie); clearTimeout(entree); };
  }, [tourne, i]);

  return { exemple: exemples[i] ?? "", visible };
}

export function PromptBox({
  value,
  onChange,
  onSubmit,
  placeholder,
  action,
  busy = false,
  disabled = false,
  ariaLabel,
  actionAriaLabel,
  minHeight = 64,
  variant = "card",
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  /**
   * L'exemple affiché tant que la zone est vide. Plusieurs exemples défilent,
   * un par un, pour montrer l'étendue de ce que l'onglet sait lire (listes dans
   * `lib/promptExamples`). Un seul exemple reste fixe.
   */
  placeholder: string | string[];
  /** Libellé du bouton (verbe canonique : « Analyser », « Construire »). */
  action: string;
  busy?: boolean;
  disabled?: boolean;
  ariaLabel: string;
  /**
   * Nom accessible du bouton, quand le libellé seul ne suffit pas à le
   * distinguer. Un écran qui offre la même action à trois endroits annoncerait
   * sinon trois fois « Construire, bouton » sans dire depuis où.
   */
  actionAriaLabel?: string;
  /**
   * Hauteur au repos, en pixels. Trois lignes : de quoi lire l'exemple et voir
   * qu'on peut écrire une phrase, sans occuper un tiers de l'écran à vide. La
   * zone grandit ensuite avec le texte, c'est elle qui donne la place, pas le
   * plancher.
   */
  minHeight?: number;
  /**
   * « card » : la zone est l'objet principal de l'écran (Simulateurs).
   * « field » : elle vit DANS une carte (bloc 1 de l'atelier) — pas d'ombre ni
   * de second grand arrondi, sinon on lit une carte dans une carte.
   */
  variant?: "card" | "field";
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [focus, setFocus] = useState(false);
  const [hauteur, setHauteur] = useState<number>();
  const exemples = Array.isArray(placeholder) ? placeholder : [placeholder];
  const { exemple: brut, visible } = useExemple(exemples, focus || value.length > 0);
  // Insécables posés à l'affichage : « 41 % » ou un « ? » ne finissent plus seuls
  // en début de ligne, et les listes d'exemples restent lisibles par leurs lecteurs.
  const exemple = insecables(brut);

  /**
   * La zone grandit avec le texte jusqu'à un plafond, puis défile : une demande
   * de dix lignes ne doit pas repousser le bouton hors de l'écran.
   *
   * La hauteur mesurée repart dans un ÉTAT, elle n'est pas écrite dans
   * `el.style` : React possède déjà l'attribut `style` de ce champ (`minHeight`),
   * et il compare cet attribut, entier, à ce qu'il croit y avoir posé. Une
   * hauteur écrite à côté de lui rend ce nœud divergent — c'est le motif exact
   * des avertissements d'hydratation « attributes … didn't match ».
   *
   * Le temps de la mesure, le champ reprend sa hauteur naturelle : `scrollHeight`
   * ne rétrécit jamais tant qu'une hauteur fixe le contraint, et un texte
   * raccourci garderait la hauteur du texte long. L'aller-retour est synchrone,
   * avant repaint, et le DOM est rendu à React tel qu'il l'avait laissé.
   *
   * Mesure nulle (champ démonté, conteneur masqué, jsdom) : on ne pose rien
   * plutôt qu'une hauteur de zéro, qui écraserait le plancher.
   */
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const pose = el.style.height;
    el.style.height = "auto";
    const mesure = Math.min(el.scrollHeight, 320);
    el.style.height = pose;
    if (mesure > 0) setHauteur(mesure);
  }, [value]);

  // Zone vide : le bouton reste VIF et renvoie au champ, qui est ce qu'il reste
  // à faire. Grisé, il ne dit pas « écrivez d'abord », il se lit comme un
  // élément mort — et sur Frais, trois de ces pavés clay éteints s'empilaient
  // au premier coup d'œil. C'est la règle que la couverture publique applique
  // déjà (`landing/hero.tsx`), pour la même raison.
  const submit = () => {
    if (busy || disabled) return;
    if (!value.trim()) { ref.current?.focus(); return; }
    onSubmit();
  };

  return (
    <div
      className={
        variant === "card"
          ? "bg-paper rounded-2xl border border-line shadow-sm px-5 pt-4 pb-3 focus-within:border-accent/50 transition-colors"
          : "rounded-xl border border-line-field px-4 pt-3 pb-3 focus-within:border-accent/50 transition-colors"
      }
    >
      {/* L'exemple est peint PAR-DESSUS le champ, pas dans son attribut : un
          `placeholder` natif ne se fond pas, il saute d'un texte à l'autre.
          L'attribut reste posé (transparent) pour que le champ garde son texte
          d'invite là où on le lit vraiment : synthèse vocale, outils de test. */}
      <div className="relative">
        <textarea
          ref={ref}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              submit();
            }
          }}
          rows={1}
          style={{ minHeight, height: hauteur }}
          placeholder={exemple}
          aria-label={ariaLabel}
          className="w-full resize-none bg-transparent text-body-lg text-ink placeholder:text-transparent focus:outline-none"
        />
        {value.length === 0 && (
          <span
            aria-hidden
            className={`pointer-events-none absolute inset-x-0 top-0 text-body-lg text-muted transition ${visible ? "opacity-100" : "opacity-0 translate-y-1"}`}
            style={{ transitionDuration: `${FONDU_MS}ms` }}
          >
            {exemple}
          </span>
        )}
      </div>

      <div className="flex items-center justify-end mt-3">
        <Btn
          variant="accent"
          size="md"
          onClick={submit}
          loading={busy}
          disabled={disabled}
          aria-label={actionAriaLabel}
          className="gap-2 shrink-0"
        >
          {action}
          <ArrowRight size={15} />
        </Btn>
      </div>
    </div>
  );
}
