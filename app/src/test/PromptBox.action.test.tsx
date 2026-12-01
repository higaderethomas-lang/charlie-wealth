import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PromptBox } from "@/components/ui/PromptBox";

// Zone vide : le bouton reste VIF et renvoie au champ.
//
// Grisé, il ne dit pas « écrivez d'abord » : il se lit comme un élément mort, et
// sur l'onglet Frais trois de ces pavés clay éteints s'empilaient au premier
// coup d'œil. La couverture publique avait déjà tranché dans l'autre sens pour
// la même raison ; ces gardes tiennent les deux écrans sur la même règle.

function poser(props: Partial<React.ComponentProps<typeof PromptBox>> = {}) {
  const onSubmit = vi.fn();
  render(
    <PromptBox
      value=""
      onChange={() => {}}
      onSubmit={onSubmit}
      action="Calculer"
      ariaLabel="Décrire la situation"
      placeholder="Un exemple."
      {...props}
    />,
  );
  return { onSubmit, bouton: screen.getByRole("button", { name: /Calculer/ }) };
}

describe("PromptBox — action à vide", () => {
  it("le bouton reste actif quand la zone est vide", () => {
    const { bouton } = poser();
    expect(bouton).not.toBeDisabled();
  });

  it("un clic à vide met le curseur dans la zone, sans rien lancer", () => {
    const { onSubmit, bouton } = poser();
    fireEvent.click(bouton);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByLabelText("Décrire la situation"));
  });

  it("lance dès qu'il y a une phrase", () => {
    const { onSubmit, bouton } = poser({ value: "300 k€ sur 10 ans." });
    fireEvent.click(bouton);
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("une phrase d'espaces ne lance rien", () => {
    const { onSubmit, bouton } = poser({ value: "   " });
    fireEvent.click(bouton);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("`disabled` de l'appelant désactive toujours", () => {
    // L'écran, lui, sait pourquoi il refuse (quota atteint, ligne non
    // référencée). Ce refus-là garde son bouton éteint.
    const { onSubmit, bouton } = poser({ disabled: true, value: "300 k€." });
    expect(bouton).toBeDisabled();
    fireEvent.click(bouton);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
