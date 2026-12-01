"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";

// Zone à défilement horizontal qui DIT qu'elle défile.
//
// 🛑 CE QUE ÇA RÉPARE. Les matrices de données du produit (comparateur de
// contrats, corrélations, perfs par horizon, ventilation des frais) font 700 à
// 900px. Sur un téléphone il en reste 358 : la colonne suivante est coupée net
// et rien ne dit qu'il y en a d'autres. Le lecteur croit que le tableau s'arrête
// là — sur un comparateur, c'est croire qu'on ne compare qu'un contrat. La barre
// de défilement native ne se montre pas au repos sur iOS, et `scrollbar-thin` ne
// règle que le cas des écrans à souris.
//
// 🛑 POURQUOI UN COMPOSANT ET PAS UNE CLASSE CSS. Deux tentatives sont tombées
// avant celle-ci :
//   • un `mask-image` fixe estompe le bord droit MÊME quand tout tient à
//     l'écran : il annonce alors un ailleurs qui n'existe pas, ce qui est pire
//     que pas de signal du tout ;
//   • la technique classique des ombres en `background-attachment: local` est
//     exacte (elle ne paraît qu'en cas de débordement, sans JavaScript) mais
//     elle peint le fond du CONTENEUR : les cellules d'un tableau, opaques,
//     passent par-dessus et on ne voit rien. C'est précisément le cas de tous
//     les usages visés ici.
// Reste la mesure. Elle est faite sur le défilement et sur le redimensionnement,
// jamais en boucle.
//
// Le fondu est la même grammaire que le bord droit des rangées de choix
// (`ChipRow`) : un voile couleur papier, pas une ombre ni une flèche. Il ne
// porte aucune information propre, d'où `aria-hidden` : ce qu'il annonce, le
// geste de défilement le donne déjà à qui utilise un clavier ou un lecteur
// d'écran.
export function ScrollX({
  className = "",
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  const [bords, setBords] = useState({ gauche: false, droite: false });

  const mesurer = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    // 2px de tolérance : les largeurs sont fractionnaires (zoom, densité
    // d'écran), et un reste d'un demi-pixel ferait clignoter le voile en fin
    // de course.
    const reste = el.scrollWidth - el.clientWidth - el.scrollLeft;
    setBords({ gauche: el.scrollLeft > 2, droite: reste > 2 });
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    mesurer();
    // Le contenu arrive souvent APRÈS le montage (une requête, un tableau qui
    // gagne une colonne) : sans observateur, le voile resterait sur l'état de
    // la première frame, c'est-à-dire absent.
    //
    // 🛑 `ResizeObserver` PEUT NE PAS EXISTER. jsdom ne l'implémente pas : appelé
    // sans garde, le constructeur lève dans l'effet de montage et fait tomber
    // tout composant qui rend un tableau — cinquante tests d'un coup. La mesure
    // initiale, elle, a déjà eu lieu ; sans observateur on perd seulement la
    // réactivité au redimensionnement, ce qui n'existe pas en test.
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(mesurer);
    ro.observe(el);
    for (const enfant of Array.from(el.children)) ro.observe(enfant);
    return () => ro.disconnect();
  }, [mesurer, children]);

  return (
    <div className="relative">
      <div ref={ref} onScroll={mesurer} className={`overflow-x-auto ${className}`} {...props}>
        {children}
      </div>
      {bords.gauche && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-paper via-paper/80 to-transparent"
        />
      )}
      {bords.droite && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-paper via-paper/80 to-transparent"
        />
      )}
    </div>
  );
}
