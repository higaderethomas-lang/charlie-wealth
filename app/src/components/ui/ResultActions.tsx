"use client";

// Barre d'actions d'une page de résultat. Place UNIQUE des exports, en haut à droite,
// sur tous les écrans qui produisent quelque chose à emporter.
//
// POURQUOI UNE PLACE UNIQUE. Des exports posés là où chaque bloc finit (en bas de page,
// au tiers, en tête) obligent un conseiller qui vient d'obtenir un résultat à chercher son
// bouton à chaque fois ailleurs, parfois en déroulant toute la page. Règle produit : haut
// à droite, partout, visible dès qu'il y a un résultat.
//
// CE QUE ÇA SERT AUSSI. C'est l'export qui demande les coordonnées (cf. `useEmport`). Un
// bouton qu'on ne voit qu'après avoir déroulé quatre écrans ne se clique pas, et ce qui ne
// se clique pas ne capte personne.
//
// ⚠️ CE COMPOSANT NE REND QUE LA PLACE. Les libellés, les variantes et l'ordre restent
// à l'appelant : « Exporter (client) » puis « Exporter (cabinet) » n'a de sens que sur les
// frais. Ce qui est partagé, c'est où ça se trouve — pas ce qu'il y a dedans.

export function ResultActions({
  children,
  erreur,
  confirmation,
}: {
  children: React.ReactNode;
  /** Message d'échec d'export, rendu sous les boutons plutôt qu'ailleurs sur la page. */
  erreur?: string | null;
  /**
   * Ce que l'export vient de faire. La barre ne parlait qu'en cas d'ÉCHEC : un
   * export réussi ne changeait rien à l'écran, et l'envoi par mail qui l'accompagne
   * (cf. `useEmport`) restait invisible pour qui venait de cliquer. Même place que
   * l'échec, une ligne, pas de fenêtre.
   */
  confirmation?: string | null;
}) {
  return (
    // `justify-end` sur toute la largeur : les actions se calent à droite du contenu, à la
    // même abscisse que les valeurs des tableaux en dessous. `flex-wrap` parce que deux
    // exports côte à côte ne tiennent pas sur un téléphone — ils passent à la ligne
    // plutôt que de déborder ou de rétrécir.
    <div className="mb-4">
      <div className="flex flex-wrap items-center justify-end gap-2">{children}</div>
      {erreur && <p className="text-caption text-danger mt-1 text-right">{erreur}</p>}
      {/* L'échec prime : une tentative qui vient d'échouer ne se double pas d'un
          « c'est parti » resté de la précédente. */}
      {!erreur && confirmation && (
        <p role="status" className="text-caption text-ok mt-1 text-right">{confirmation}</p>
      )}
    </div>
  );
}
