import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import { PromptBox } from "@/components/ui/PromptBox";

// La zone de demande fait défiler ses exemples pour montrer l'étendue de ce
// qu'elle sait lire. Deux garanties tiennent cette rotation utile plutôt que
// gênante, et ce sont elles qu'on protège ici :
//   • elle avance toute seule tant que la zone est vide ;
//   • elle se FIGE dès qu'on prend la main (focus, ou premier caractère) — un
//     exemple qui change pendant qu'on rédige déplace l'attention au pire
//     moment.

const EXEMPLES = ["Premier exemple.", "Deuxième exemple.", "Troisième exemple."];

/** Un tour complet : temps de lecture + fondu. Cf. PromptBox. */
const CYCLE_MS = 4400;

function poser(value = "") {
  return render(
    <PromptBox
      value={value}
      onChange={() => {}}
      onSubmit={() => {}}
      action="Analyser"
      ariaLabel="Décrire la situation"
      placeholder={EXEMPLES}
    />,
  );
}

/** Ce que le champ affiche vraiment comme invite. */
function invite() {
  return (screen.getByLabelText("Décrire la situation") as HTMLTextAreaElement).placeholder;
}

describe("PromptBox — rotation des exemples", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("part du premier exemple et passe au suivant", () => {
    poser();
    expect(invite()).toBe(EXEMPLES[0]);

    act(() => { vi.advanceTimersByTime(CYCLE_MS); });
    expect(invite()).toBe(EXEMPLES[1]);

    act(() => { vi.advanceTimersByTime(CYCLE_MS); });
    expect(invite()).toBe(EXEMPLES[2]);
  });

  it("s'arrête sur le dernier, sans reboucler", () => {
    poser();
    // Un `act` par tour : le cycle suivant n'est armé qu'une fois le précédent
    // rendu (l'effet se rechaîne sur l'indice), avancer d'un bloc n'enchaînerait
    // qu'un seul passage.
    for (let n = 0; n < EXEMPLES.length + 3; n++) {
      act(() => { vi.advanceTimersByTime(CYCLE_MS); });
    }
    // Le défilement a dit ce qu'il avait à dire. Reboucler indéfiniment ferait
    // bouger un texte en permanence pendant qu'on travaille dans le bloc du
    // dessous : la charte appelle ça une animation décorative.
    expect(invite()).toBe(EXEMPLES[EXEMPLES.length - 1]);
  });

  it("se fige au focus", () => {
    poser();
    fireEvent.focus(screen.getByLabelText("Décrire la situation"));
    for (let n = 0; n < 3; n++) act(() => { vi.advanceTimersByTime(CYCLE_MS); });
    expect(invite()).toBe(EXEMPLES[0]);
  });

  it("se fige dès qu'on a écrit", () => {
    poser("Couple de 52 ans");
    for (let n = 0; n < 3; n++) act(() => { vi.advanceTimersByTime(CYCLE_MS); });
    expect(invite()).toBe(EXEMPLES[0]);
  });

  it("un exemple unique ne bouge pas", () => {
    render(
      <PromptBox
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
        action="Analyser"
        ariaLabel="Décrire la situation"
        placeholder="Seul exemple."
      />,
    );
    for (let n = 0; n < 3; n++) act(() => { vi.advanceTimersByTime(CYCLE_MS); });
    expect(invite()).toBe("Seul exemple.");
  });

  it("l'exemple visible reste lisible quand la rotation se fige en plein fondu", () => {
    const { rerender } = poser();
    const champ = screen.getByLabelText("Décrire la situation");
    // Juste après le début du fondu de sortie, l'exemple est transparent.
    act(() => { vi.advanceTimersByTime(4300); });
    fireEvent.focus(champ);
    rerender(
      <PromptBox
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
        action="Analyser"
        ariaLabel="Décrire la situation"
        placeholder={EXEMPLES}
      />,
    );
    const peint = document.querySelector("span[aria-hidden]");
    expect(peint?.className).toContain("opacity-100");
  });
});
