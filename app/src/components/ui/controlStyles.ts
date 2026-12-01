// Habillage des contrôles (bouton, pastille), isolé des composants qui les rendent.
//
// POURQUOI CE FICHIER EXISTE. `btnClass` vivait dans `Btn.tsx` et `chipClass` dans
// `Chip.tsx`, deux modules marqués `"use client"`. Une page rendue sur le SERVEUR ne
// peut pas appeler une fonction exportée par un module client : React lève
// « Attempted to call btnClass() from the server but btnClass is on the client » et la
// page rend 500 (cas de `/resultat/[token]`). Ni `tsc` ni les tests unitaires ne le
// voient — seul le rendu réel le montre.
//
// Ces fonctions ne sont que des chaînes de classes : elles n'ont aucune raison d'être
// clientes. Elles vivent donc ici, sans directive, et restent réexportées par `Btn` et
// `Chip` pour que les composants clients continuent de les importer là où ils l'ont
// toujours fait. Même intention que `inputStyles.ts`.

export type BtnVariant = "primary" | "ghost" | "outline" | "accent" | "accent-soft";
export type BtnSize = "sm" | "md" | "lg";

const variants: Record<BtnVariant, string> = {
  // CTA principal = encre sombre (style Charlie Prospection)
  primary: "bg-ink text-paper hover:bg-ink-strong border-transparent",
  ghost: "bg-transparent text-ink-2 hover:bg-paper-2 border-transparent",
  outline: "bg-paper text-ink border-line hover:bg-paper-2",
  // accent solide = vert de marque (CTA mis en avant, rare et volontaire)
  accent: "bg-brown text-paper hover:bg-brown-2 border-transparent",
  "accent-soft": "bg-accent-soft text-accent-ink border-accent/20 hover:bg-accent/20",
};

const sizes: Record<BtnSize, string> = {
  sm: "min-h-8 px-3 py-1.5 text-meta gap-1.5 rounded-md",
  md: "min-h-9 px-4 py-2 text-meta gap-2 rounded-lg",
  lg: "min-h-11 px-5 py-2.5 text-body-lg gap-2 rounded-lg",
};

const BASE =
  "inline-flex items-center justify-center font-medium border transition-colors duration-100 cursor-pointer active:translate-y-px disabled:opacity-40 disabled:cursor-not-allowed disabled:active:translate-y-0 select-none";

/**
 * Habillage du bouton, pour les rares cas où l'élément ne peut pas être un `<button>` :
 * un lien externe (`<a href>`), qu'on ne veut pas remplacer par un `window.open` juste
 * pour récupérer le style.
 */
export function btnClass(
  variant: BtnVariant = "outline",
  size: BtnSize = "md",
): string {
  return `${BASE} ${variants[variant]} ${sizes[size]}`;
}

/**
 * Habillage de la pastille, pour les cas où l'élément ne peut pas être un bouton
 * (pastille de navigation rendue en `<Link>`). Même apparence, sans dupliquer les classes.
 */
export function chipClass(
  active: boolean,
  opts: { aLaLigne?: boolean; invalide?: boolean } = {},
): string {
  // `aLaLigne` : la pastille d'un champ de formulaire (`ChoixPastilles`). Son libellé peut
  // passer sur deux lignes (« Conseiller en investissements financiers (CIF) » à 390 px,
  // qui sinon déborde de la fenêtre) et elle tient une cible tactile de 44 px. Une option
  // plutôt qu'une classe ajoutée par l'appelant : `whitespace-normal` posé à côté de
  // `whitespace-nowrap` laisserait l'ordre de la feuille de style décider.
  const rendu = opts.aLaLigne
    ? "min-h-11 whitespace-normal leading-snug text-left"
    : "shrink-0 whitespace-nowrap";
  return `inline-flex items-center ${rendu} px-3.5 py-2 rounded-lg text-meta font-medium border transition-all ${
    active
      ? "bg-brown text-paper border-brown shadow-sm"
      : // `invalide` REMPLACE le gris au lieu de s'y ajouter : deux couleurs de bordure sur
        // la même pastille, c'est l'ordre de la feuille qui tranche, et le gris gagnait.
        opts.invalide
        ? "bg-paper text-ink-2 border-danger hover:text-ink"
        : "bg-paper text-ink-2 border-line hover:border-brown/30 hover:text-ink"
  }`;
}
