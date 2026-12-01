import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { PromptBox } from "@/components/ui/PromptBox";

// Avertissement d'hydratation possible dans les journaux du serveur de développement :
//
//   « A tree hydrated but some attributes of the server rendered HTML didn't
//     match the client properties »
//   + style={{minHeight:64}}   (ce que React croit avoir posé)
//   - style={{min-height:"64px"}}  (ce qu'il a trouvé dans le DOM)
//
// La zone de demande grandit avec le texte. Le faire en écrivant
// `el.style.height` À CÔTÉ de React, sur un champ dont React possède déjà
// l'attribut `style` (il y pose `minHeight`), rend le nœud divergent : React compare
// cet attribut ENTIER.
//
// L'avertissement n'apparaît pas à chaque chargement (c'est la nature d'une course)
// et ne se reproduit pas à froid. Ce test ne tient donc pas
// l'avertissement lui-même mais sa CAUSE, qui est vérifiable : la hauteur passe
// par un état React, et rien n'écrit dans le style du champ hors de son contrôle.

/** Hauteur de contenu simulée : jsdom ne dispose aucun texte, `scrollHeight` y vaut 0. */
function simulerContenu(px: number) {
  Object.defineProperty(HTMLTextAreaElement.prototype, "scrollHeight", {
    configurable: true,
    get() {
      // `auto` = la mesure en cours ; le reste du temps le champ est contraint.
      return this.style.height === "auto" ? px : 0;
    },
  });
}

function poser(props: Partial<React.ComponentProps<typeof PromptBox>> = {}) {
  return render(
    <PromptBox
      value=""
      onChange={vi.fn()}
      onSubmit={vi.fn()}
      placeholder="Un exemple."
      action="Analyser"
      ariaLabel="Décrire la demande"
      {...props}
    />,
  );
}

const champ = () => screen.getByLabelText("Décrire la demande") as HTMLTextAreaElement;

afterEach(() => {
  // @ts-expect-error — on retire la propriété simulée entre deux tests.
  delete HTMLTextAreaElement.prototype.scrollHeight;
});

describe("la hauteur de la zone de demande reste sous le contrôle de React", () => {
  it("sans mesure exploitable, le champ ne porte QUE son plancher", () => {
    // Le cas du rendu serveur, et de tout conteneur masqué : rien à mesurer.
    // Écrire « height: 0 » écraserait le plancher — et divergerait du HTML rendu.
    poser();
    expect(champ().style.minHeight).toBe("64px");
    expect(champ().style.height).toBe("");
  });

  it("le contenu mesuré devient la hauteur, posée par React", () => {
    simulerContenu(120);
    const { rerender } = poser();
    rerender(
      <PromptBox
        value="deux lignes de demande"
        onChange={vi.fn()}
        onSubmit={vi.fn()}
        placeholder="Un exemple."
        action="Analyser"
        ariaLabel="Décrire la demande"
      />,
    );
    expect(champ().style.height).toBe("120px");
    expect(champ().style.minHeight).toBe("64px");
  });

  it("la hauteur est plafonnée : une demande de dix lignes ne pousse pas le bouton dehors", () => {
    simulerContenu(900);
    const { rerender } = poser();
    rerender(
      <PromptBox
        value={"ligne\n".repeat(20)}
        onChange={vi.fn()}
        onSubmit={vi.fn()}
        placeholder="Un exemple."
        action="Analyser"
        ariaLabel="Décrire la demande"
      />,
    );
    expect(champ().style.height).toBe("320px");
  });

  it("la mesure rend le champ tel qu'elle l'a trouvé", () => {
    // Le nerf du défaut : `height: auto` ne doit pas SURVIVRE à la mesure. S'il
    // restait, le DOM porterait une valeur que React n'a jamais écrite.
    simulerContenu(120);
    poser({ value: "un texte" });
    expect(champ().style.height).not.toBe("auto");
  });

  it("le plancher reste réglable par l'appelant", () => {
    poser({ minHeight: 52 });
    expect(champ().style.minHeight).toBe("52px");
  });
});
