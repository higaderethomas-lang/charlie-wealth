"use client";

import { useEffect, useRef, type RefObject } from "react";

// Clavier des fenêtres à voile. Source unique pour toutes les fenêtres portant
// `role="dialog"` : chacune retient le focus et se ferme à Échap. Sans cela, une
// fenêtre qui s'annonce `aria-modal="true"` (la visite guidée, par exemple, qui
// s'ouvre sur le premier écran d'un nouveau visiteur) laisserait la tabulation
// parcourir la page DERRIÈRE elle : pour qui navigue au clavier ou au lecteur
// d'écran, la fenêtre serait inatteignable alors même qu'elle prétend bloquer le
// reste de la page.
//
// Deux comportements, séparés pour ne pas forcer le second là où il nuirait :
//   - `onClose` sur Échap : toute fenêtre doit se fermer au clavier ;
//   - `trap` : n'a de sens que si la fenêtre promet `aria-modal="true"`. Un
//     panneau non modal (le guide contextuel) ne doit PAS piéger le focus, sans
//     quoi on enferme l'utilisateur dans un panneau qu'il n'a pas demandé.

/**
 * L'élément est-il réellement rendu ? `checkVisibility()` est la réponse exacte
 * du navigateur (elle tient compte des ancêtres masqués, de `content-visibility`
 * et de `visibility`). Le repli sert aux environnements sans mise en page, où
 * l'implémentation précédente — `offsetParent !== null` — renvoyait toujours
 * « masqué » : le piège à focus y devenait inerte, et donc invérifiable par un
 * test. Un garde-fou qu'on ne peut pas tester finit par ne plus fonctionner
 * sans que personne le voie.
 */
function estVisible(el: HTMLElement): boolean {
  if (typeof el.checkVisibility === "function") return el.checkVisibility();
  if (el.closest("[hidden]")) return false;
  const s = getComputedStyle(el);
  return s.display !== "none" && s.visibility !== "hidden";
}

/** Éléments réellement atteignables au clavier dans le conteneur. */
function focusables(root: HTMLElement | null): HTMLElement[] {
  if (!root) return [];
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
    ),
  ).filter(estVisible);
}

/**
 * Les fenêtres qui piègent le focus, dans leur ordre d'ouverture. La DERNIÈRE gouverne.
 *
 * 🛑 SANS CETTE PILE, DEUX FENÊTRES MODALES OUVERTES EN MÊME TEMPS FIGENT L'ONGLET.
 * Le garde `focusin` ci-dessous ramène le focus dans SA carte dès qu'il en sort. Deux
 * gardes actifs se le reprennent l'un à l'autre, chacun déclenchant le `focusin` qui
 * réveille l'autre : la récursion ne s'arrête jamais, et le navigateur tombe sur un
 * dépassement de pile. Pas une hypothèse — c'est reproductible, et cela se manifeste
 * par un `RangeError: Maximum call stack size exceeded` intermittent dans la suite de
 * tests, sans jamais faire rougir un test.
 *
 * En production, il suffit que deux fenêtres se superposent : une fenêtre de quota qui
 * s'ouvre parce qu'une requête est revenue en 429 pendant que le mur de contact est levé.
 * `design.md` interdit déjà d'en montrer deux à la fois, mais une règle d'écriture ne
 * protège pas d'un empilement produit par le RÉSEAU. Le garde-fou doit tenir tout seul.
 *
 * La pile n'accueille QUE les fenêtres qui piègent : un panneau non modal (le guide
 * contextuel) ne prend le focus à personne, il n'a rien à gouverner.
 */
const pilePieges: symbol[] = [];

export function useDialogKeyboard({
  open,
  card,
  onClose,
  trap = true,
}: {
  open: boolean;
  /** Conteneur de la fenêtre. Doit porter `tabIndex={-1}` pour recevoir le focus. */
  card: RefObject<HTMLElement | null>;
  onClose: () => void;
  /** `false` pour un panneau non modal : Échap ferme, mais le focus circule. */
  trap?: boolean;
}): void {
  // La fermeture passe par une référence tenue à jour : l'écouteur n'est posé
  // qu'à l'ouverture (le reposer à chaque rendu redonnerait le focus au
  // conteneur à chaque frappe), mais il appelle toujours la version courante —
  // donc jamais une fermeture qui aurait capturé un état périmé.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;

    // On note d'où l'on vient pour y ramener le focus à la fermeture : sans ça,
    // le focus retombe sur le document et l'utilisateur repart du haut de page.
    const origin = document.activeElement as HTMLElement | null;

    // Prise de la main sur le focus, avant d'entrer dedans : la dernière fenêtre ouverte
    // gouverne (cf. `pilePieges`). Les fenêtres du dessous restent montées et gardent
    // leurs écouteurs, mais se taisent tant qu'elles ne sont pas revenues au sommet.
    const jeton = Symbol("piège");
    if (trap) pilePieges.push(jeton);
    /** Cette fenêtre est-elle celle qui gouverne le focus ? */
    const gouverne = () => pilePieges[pilePieges.length - 1] === jeton;

    // Le focus entre sur le conteneur, pas sur le premier bouton : un lecteur
    // d'écran doit entendre le titre et le corps avant les actions.
    if (trap) card.current?.focus();

    function onKey(ev: KeyboardEvent) {
      if (ev.key === "Escape") {
        // Échap ferme la fenêtre du DESSUS, pas toute la pile d'un coup.
        if (trap && !gouverne()) return;
        onCloseRef.current();
        return;
      }
      if (!trap || ev.key !== "Tab" || !gouverne()) return;
      const list = focusables(card.current);
      if (list.length === 0) return;
      const first = list[0];
      const last = list[list.length - 1];
      const active = document.activeElement as HTMLElement | null;
      // Hors carte (ou sur la carte elle-même) : on rentre par le bon bout.
      if (!active || !card.current?.contains(active) || active === card.current) {
        ev.preventDefault();
        (ev.shiftKey ? last : first).focus();
        return;
      }
      if (!ev.shiftKey && active === last) {
        ev.preventDefault();
        first.focus();
      } else if (ev.shiftKey && active === first) {
        ev.preventDefault();
        last.focus();
      }
    }

    /**
     * Le focus REPART-IL de la carte alors que la fenêtre est ouverte ? On le ramène.
     *
     * 🛑 CE N'EST PAS UNE CEINTURE DE PLUS SUR LE PIÈGE À TABULATION, C'EST L'AUTRE
     * MOITIÉ DU PIÈGE. Celui-ci n'écoute que `Tab` : il retient le focus qui circule,
     * il ne peut rien contre un focus DÉPLACÉ par du code.
     *
     * Cas du mur de contact. Les trois écrans qui
     * produisent un résultat (frais, portefeuille, analyse) font la même chose au clic :
     * ils signalent le geste — ce qui lève le mur — PUIS naviguent vers la page de
     * résultat. Le mur est monté au layout : il survit à cette navigation, son effet
     * d'ouverture ne rejoue pas, et le focus que le routeur pose sur le contenu de la
     * nouvelle page arrive APRÈS celui que la carte s'était donné. Il gagne.
     *
     * Sans ce garde, sur le chemin que tout le monde suit, le focus resterait sur le
     * résultat, derrière un voile opaque. Au lecteur d'écran, la fenêtre ne serait pas
     * annoncée et le résultat que le mur doit masquer continuerait de se lire — l'écran
     * serait muré à l'œil, pas à l'oreille. Rien de tout cela ne se voit à la souris :
     * ouvrir le mur SANS navigation (rechargement direct) place bien le focus.
     *
     * `focusin` bouillonne, donc un `focus()` appelé par n'importe qui passe ici.
     */
    function onFocusIn(ev: FocusEvent) {
      // `gouverne()` est ce qui empêche deux gardes de se reprendre le focus à l'infini
      // (cf. `pilePieges`) : une fenêtre du dessous laisse passer.
      if (!trap || !gouverne()) return;
      const carte = card.current;
      if (!carte) return;
      const cible = ev.target as Node | null;
      if (cible && carte.contains(cible)) return;
      carte.focus();
    }

    window.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      window.removeEventListener("keydown", onKey);
      // Retiré AVANT de rendre le focus à son origine : sinon le garde le reprendrait
      // aussitôt, et fermer la fenêtre laisserait le focus dans une carte démontée.
      document.removeEventListener("focusin", onFocusIn);
      // Retiré par IDENTITÉ, pas dépilé : une fenêtre du dessous peut se fermer avant
      // celle du dessus (une requête qui aboutit pendant qu'un mur est levé), et un
      // `pop()` retirerait alors le jeton de quelqu'un d'autre.
      const i = pilePieges.indexOf(jeton);
      if (i !== -1) pilePieges.splice(i, 1);
      origin?.focus?.();
    };
  }, [open, trap, card]);
}
