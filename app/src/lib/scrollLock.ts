"use client";

import { useEffect } from "react";

// Verrou de défilement pour les fenêtres au premier plan.
//
// Sept surfaces flottantes du produit (visite guidée, fenêtre cabinets, remontée
// de problème, crédits épuisés, comparaison, aperçu de fonds, panneau de filtres)
// laissaient la page défiler derrière elles. À la molette on voyait le contenu
// glisser sous le voile ; au doigt, le geste naturel déplaçait la page au lieu du
// contenu de la fenêtre.
//
// Deux pièges traités ici, et c'est pourquoi ce verrou est partagé plutôt que
// recopié dans chaque composant :
//
//  1. La barre de défilement. `overflow: hidden` sur le corps la fait disparaître,
//     et toute la mise en page saute de sa largeur vers la droite au moment de
//     l'ouverture. On compense par un padding équivalent. Sous macOS les barres
//     sont en surimpression (largeur 0) et rien ne bouge ; sous Windows et Linux
//     le saut est très visible.
//  2. Les fenêtres qui se superposent. Deux surfaces ouvertes en même temps, la
//     première refermée rendrait le défilement alors que la seconde est encore là.
//     Un compteur de module maintient le verrou tant qu'il reste une fenêtre.

let ouvertes = 0;
let overflowInitial = "";
let paddingInitial = "";

function verrouiller(): void {
  ouvertes += 1;
  if (ouvertes > 1) return; // déjà verrouillé par une fenêtre au-dessus

  const body = document.body;
  overflowInitial = body.style.overflow;
  paddingInitial = body.style.paddingRight;

  // Largeur réelle de la barre : 0 quand elle est en surimpression.
  const barre = window.innerWidth - document.documentElement.clientWidth;
  if (barre > 0) {
    const actuel = parseFloat(getComputedStyle(body).paddingRight) || 0;
    body.style.paddingRight = `${actuel + barre}px`;
  }
  body.style.overflow = "hidden";
}

function relacher(): void {
  ouvertes = Math.max(0, ouvertes - 1);
  if (ouvertes > 0) return; // une fenêtre reste ouverte

  document.body.style.overflow = overflowInitial;
  document.body.style.paddingRight = paddingInitial;
}

/**
 * Empêche la page de défiler tant que `actif` est vrai. Ne fait rien côté serveur.
 * Le nettoyage est garanti au démontage : une fenêtre qui disparaît sans repasser
 * par sa fermeture (changement de route, erreur de rendu) ne laisse pas la page
 * bloquée.
 */
export function useScrollLock(actif: boolean): void {
  useEffect(() => {
    if (!actif) return;
    verrouiller();
    return relacher;
  }, [actif]);
}

/** Remise à zéro du compteur. Réservée aux tests, jamais appelée par le produit. */
export function resetScrollLockForTests(): void {
  ouvertes = 0;
  overflowInitial = "";
  paddingInitial = "";
  document.body.style.overflow = "";
  document.body.style.paddingRight = "";
}
