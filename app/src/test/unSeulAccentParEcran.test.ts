import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// « Jamais deux `primary` côte à côte » et « `accent` (clay) : CTA à charger de
// chaleur (RARE, VOLONTAIRE) ». Ce sont deux règles de `design.md` §4, et rien
// ne les tenait.
//
// Ce qu'elles ont coûté : les cinq ateliers fabriquaient chacun leurs boutons
// d'action en `variant="accent"`, un par bloc. Frais en affichait TROIS
// identiques (zone de demande, portefeuille, réglages), Portefeuille trois
// « Construire », Recherche deux « Rechercher ». À 375 px, les trois pavés clay
// de Frais tenaient dans un seul écran. `design.md` décrivait même le symptôme
// (« sur Frais trois de ces pavés clay éteints s'empilaient au premier coup
// d'œil ») : le défaut n'est pas qu'ils soient ÉTEINTS, c'est qu'ils soient TROIS.
//
// LA RÈGLE QUE CETTE GARDE TIENT. L'accent d'un bouton est réservé au LANCEMENT
// d'un travail depuis une zone de demande. Les raccourcis qui lancent le même
// calcul depuis plus bas dans la page sont des actions secondaires (`outline`) :
// ils rendent le même service sans disputer l'attention.
//
// Corollaire : un atelier ne fabrique JAMAIS son propre bouton d'accent. Le seul
// qu'il porte lui vient de la primitive `PromptBox`.

const SRC = join(__dirname, "..");
const lire = (p: string) => readFileSync(join(SRC, p), "utf8");

/** Les onglets de travail, ceux qui montent le gabarit `Workbench`. */
const ATELIERS = [
  "components/screener/RechercheAtelier.tsx",
  "components/portfolio/StudioInputs.tsx",
];

/**
 * Les SEULS endroits du produit autorisés à poser un bouton d'accent.
 *
 * Ajouter une ligne ici est une décision de design, pas un contournement : la
 * question à se poser est « est-ce le lancement d'un travail depuis une zone de
 * demande ? ». Si la réponse est non, le bouton est `primary` (action
 * principale de l'écran), `outline` ou `ghost` (action secondaire).
 */
const ACCENTS_AUTORISES = new Map([
  [
    "components/ui/PromptBox.tsx",
    "la zone de demande elle-même, source unique du bouton de lancement des cinq ateliers",
  ],
  [
    "app/(app)/recherche/resultat/page.tsx",
    "relancer la recherche depuis l'écran résultat : même action que sur l'atelier, donc même couleur",
  ],
]);

describe("un seul bouton d'accent par écran", () => {
  it("aucun atelier ne fabrique son propre bouton d'accent", () => {
    const fautifs = ATELIERS.filter((f) => lire(f).includes('variant="accent"'));
    expect(
      fautifs,
      `ces ateliers posent un bouton d'accent alors que le seul autorisé leur vient de PromptBox :\n  ${fautifs.join("\n  ")}`,
    ).toEqual([]);
  });

  it("l'accent ne se pose que là où la charte l'autorise", () => {
    // Balayage du produit entier : on ne veut pas seulement que les ateliers
    // soient propres aujourd'hui, on veut savoir si l'accent réapparaît AILLEURS.
    const trouves = fichiersAvecAccent();
    const inattendus = trouves.filter((f) => !ACCENTS_AUTORISES.has(f));
    expect(
      inattendus,
      `bouton d'accent hors des deux emplacements prévus :\n  ${inattendus.join("\n  ")}\n` +
        `Si c'est volontaire, l'ajouter à ACCENTS_AUTORISES avec la raison.`,
    ).toEqual([]);
  });

  it("les emplacements autorisés le sont encore (la liste ne se périme pas en silence)", () => {
    // Sans ce sens-là, la liste survivrait à la disparition de ce qu'elle
    // décrit : on croirait garder une règle qui ne s'applique plus à rien.
    const trouves = new Set(fichiersAvecAccent());
    const disparus = [...ACCENTS_AUTORISES.keys()].filter((f) => !trouves.has(f));
    expect(
      disparus,
      `ces emplacements n'ont plus de bouton d'accent, la liste est à jour ? :\n  ${disparus.join("\n  ")}`,
    ).toEqual([]);
  });
});

describe("une barre flottante réserve sa place", () => {
  // La barre de sélection du screener est `fixed`, donc hors du flux : elle se
  // posait sur ce que la page finit par écrire tout en bas, et le compteur de
  // page (« 1 / 16 ») passait dessous dès qu'une sélection était active.
  //
  // ⚠️ CE QUE CETTE GARDE NE FAIT PAS. Elle vérifie que l'espaceur EXISTE, pas
  // qu'il a la bonne hauteur : un recouvrement est géométrique et ne se mesure
  // qu'au navigateur, sur une page réellement défilée. Elle attrape la régression franche — quelqu'un retire
  // l'espaceur en trouvant qu'il ne sert à rien — pas un décalage de quelques
  // pixels.
  it("la barre de sélection rend un espaceur à la hauteur de sa barre fixe", () => {
    const src = lire("components/screener/SelectionBar.tsx");
    expect(src, "la barre n'est plus `fixed` : cette garde n'a plus d'objet").toMatch(/fixed bottom-/);
    expect(
      src,
      "la barre est `fixed` mais ne réserve plus sa hauteur dans le flux : ce qui est écrit en bas de page repassera dessous",
    ).toMatch(/aria-hidden[^>]*className="h-\[/);
  });
});

/** Chemins (relatifs à `src`) des fichiers d'interface qui posent un bouton d'accent. */
function fichiersAvecAccent(): string[] {
  const { execSync } = require("node:child_process") as typeof import("node:child_process");
  // `grep -rl` plutôt qu'un parcours maison : le dépôt en a déjà l'usage dans
  // d'autres gardes, et il ne descend pas dans `node_modules` depuis `src`.
  const sortie = execSync(
    `grep -rl 'variant="accent"' components app --include='*.tsx' || true`,
    { cwd: SRC, encoding: "utf8" },
  );
  return sortie.split("\n").map((l) => l.trim()).filter(Boolean).sort();
}
