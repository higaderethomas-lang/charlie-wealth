import React from "react";
import { PageShell } from "@/components/ui/Page";
import { Btn } from "@/components/ui/Btn";
import { PourCommencer } from "@/components/PourCommencer";

// Le gabarit des onglets de travail — source UNIQUE de la forme, pas un modèle
// qu'on recopie. Recherche, Portefeuille, Simulateurs, Frais et Partenaires
// s'ouvrent exactement pareil :
//
//   1. le titre, seul, en premier ;
//   2. la zone de demande en plein texte (`PromptBox` variante `card`) ;
//   3. les blocs de l'onglet, à `mt-10`, tous repliés.
//
// La forme vivait en cinq copies : cinq `h2` avec les mêmes classes, cinq
// `mt-10 space-y-5`. Une divergence d'un pixel entre deux copies suffit à faire
// croire qu'on a changé de produit — c'est justement ce que le gabarit doit
// empêcher. Passer par ici est donc obligatoire pour un onglet de travail ;
// un écran de second rang (résultat, fiche) ne l'utilise pas.

/**
 * Titre d'onglet : « Trouver le bon **portefeuille**. »
 *
 * `lead` porte la partie invariable, `word` le mot en accent vert, et le point
 * final est posé ici pour qu'aucun appelant ne l'oublie. Frais est le seul à
 * s'écarter du « bon » (« Trouver le vrai coût. »), d'où `lead` paramétrable —
 * la typographie, elle, ne se paramètre pas.
 *
 * `h2` et non `h1` : le `h1` de la page est le nom de l'onglet, porté par la
 * Topbar. Deux `h1` frères annonceraient deux pages.
 */
// Pas exporté, et c'est le sujet : personne ne l'importe, et le laisser sortir
// d'ici offrirait le titre sans le gabarit — soit exactement la copie à la main
// que `Workbench` existe pour empêcher. On passe par `Workbench`, ou par rien.
function WorkbenchTitle({ lead = "Trouver le bon", word }: { lead?: string; word: string }) {
  return (
    // Ni `leading-` ni `tracking-` posés ici : `text-display` et
    // `text-display-lg` portent déjà les leurs (1,15 / -0,015em et
    // 1,08 / -0,021em). Les écraser à la main faisait respirer le titre des cinq
    // ateliers autrement que les titres de fiche, pour un seul niveau typographique.
    <h2 className="text-display sm:text-display-lg text-ink mb-8">
      {lead}{" "}
      <em className="not-italic" style={{ color: "var(--color-accent)" }}>
        {word}
      </em>
      .
    </h2>
  );
}

/**
 * En-tête d'un bloc de l'onglet : son titre à gauche, l'action de l'écran à
 * droite. On lance depuis là où on vient de régler, sans redescendre en pied
 * de page.
 *
 * `h3` : le titre de l'écran est le grand titre au-dessus. Deux `h2` frères
 * mettraient « Profil client » au même rang que « Trouver le bon portefeuille »,
 * et un lecteur d'écran annoncerait une page à plusieurs titres de même niveau
 * au lieu d'un titre et ses sections.
 */
export function BlockHeader({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    // `min-h-9` : la hauteur d'un bouton `md`, réservée même quand le bloc n'a
    // pas d'action. Sans elle, un en-tête sans bouton retombe à 20px et tout ce
    // qu'il coiffe remonte de 16px — le catalogue des simulateurs ne s'alignait
    // plus sur les rubriques des autres onglets, ce que le gabarit existe
    // précisément pour empêcher.
    // `flex-wrap` : l'en-tête peut porter plus qu'un bouton (l'onglet Frais y
    // pose le rail des sources, à gauche de « Calculer »). Sur une carte étroite,
    // titre et actions passent alors l'un sous l'autre au lieu de se compresser
    // jusqu'à déborder. Sans rien à faire passer à la ligne, rien ne bouge.
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 mb-5 min-h-9">
      <h3 className="text-body-lg text-ink font-semibold">{title}</h3>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 shrink-0">{children}</div>
    </div>
  );
}

export function Workbench({
  lead,
  word,
  prompt,
  under,
  onReset,
  children,
}: {
  /** Partie invariable du titre. Défaut « Trouver le bon ». */
  lead?: string;
  /** Le mot en accent vert : support, portefeuille, simulateur, coût, partenaire. */
  word: string;
  /** La zone de demande. Toujours une `PromptBox` en variante `card`. */
  prompt: React.ReactNode;
  /**
   * Ce qui commente la demande : erreur de lecture, ce que la phrase a retenu,
   * état. Collé sous la zone, avant la respiration qui ouvre les blocs.
   */
  under?: React.ReactNode;
  /**
   * Repartir de zéro. Passé UNIQUEMENT quand l'onglet porte un travail —
   * un bouton qui n'a rien à effacer occupe la place sans rien promettre.
   *
   * Tout circule et rien ne se perd : on quitte l'onglet, on revient, on
   * modifie un réglage et on relance sans ressaisir. Il faut donc un geste
   * EXPLICITE pour dire « autre sujet », et c'est celui-ci. Il vit à côté du
   * titre, au même endroit sur les cinq onglets : c'est ce que `Workbench`
   * existe pour garantir.
   *
   * « Réinitialiser » et non « Effacer » : la charte réserve « Effacer » au
   * vidage d'un champ de saisie (§ vocabulaire). Ici on remet un écran entier
   * à ses valeurs par défaut, ce qui n'est aucun des trois autres verbes.
   */
  onReset?: () => void;
  /** Les blocs de l'onglet. Espacement et marge du haut posés ici. */
  children?: React.ReactNode;
}) {
  return (
    <PageShell>
      {/* Base sans fonds déposés : les trois premières étapes, au-dessus de tout. */}
      <PourCommencer />
      {/* `items-start` : le bouton s'aligne sur la PREMIÈRE ligne du titre, qui
          passe à deux lignes en écran étroit. Centré, il descendait au milieu
          d'un titre de deux lignes et ne coiffait plus rien. */}
      <div className="flex items-start justify-between gap-4">
        <WorkbenchTitle lead={lead} word={word} />
        {onReset && (
          <Btn variant="ghost" size="sm" onClick={onReset} className="shrink-0 mt-1">
            Réinitialiser
          </Btn>
        )}
      </div>
      {prompt}
      {under}
      {children && <div className="mt-10 space-y-5">{children}</div>}
    </PageShell>
  );
}
