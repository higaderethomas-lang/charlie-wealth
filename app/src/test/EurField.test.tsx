import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { render, fireEvent } from "@testing-library/react";
import { EurField } from "@/components/ui/EurField";

// Source unique du champ montant. Trois composants le rendaient différemment :
// les simulateurs affichaient « 250 000 », les frais et le profil client
// « 250000 » — alors que leur placeholder montrait « ex : 50 000 ». Le champ
// promettait un format qu'il refusait ensuite d'appliquer.
//
// Le comportement testé ici est celui que les 111 champs euro des simulateurs
// avaient déjà ; ces tests le figent pour les six autres qui l'adoptent.

/** Espace fine insécable de fr-FR ramenée à une espace simple. */
function espaces(s: string): string {
  return s.replace(/[\s  ]/g, " ");
}

function monter(initial: number | null = null) {
  const vu = { v: initial as number | null | undefined };
  function Hote() {
    const [v, setV] = useState<number | null | undefined>(initial);
    vu.v = v;
    return <EurField value={v} onChange={setV} placeholder="ex : 50 000" />;
  }
  const { container } = render(<Hote />);
  const input = container.querySelector("input")!;
  return { input, lire: () => vu.v };
}

describe("EurField", () => {
  it("affiche les milliers séparés", () => {
    const { input } = monter(250_000);
    expect(espaces(input.value)).toBe("250 000");
  });

  it("rend un champ vide pour null et undefined", () => {
    expect(monter(null).input.value).toBe("");
  });

  it("ne stocke qu'un nombre, jamais la chaîne formatée", () => {
    const { input, lire } = monter(null);
    fireEvent.change(input, { target: { value: "250000" } });
    expect(lire()).toBe(250_000);
    expect(espaces(input.value)).toBe("250 000");
  });

  it("écarte tout ce qui n'est pas un chiffre, y compris à la colle", () => {
    // Coller « 250 000 € » depuis un relevé doit marcher.
    const { input, lire } = monter(null);
    fireEvent.change(input, { target: { value: "250 000 €" } });
    expect(lire()).toBe(250_000);
    fireEvent.change(input, { target: { value: "abc" } });
    expect(lire()).toBeUndefined();
  });

  it("rend undefined quand on vide le champ", () => {
    const { input, lire } = monter(50_000);
    fireEvent.change(input, { target: { value: "" } });
    expect(lire()).toBeUndefined();
    expect(input.value).toBe("");
  });

  it("garde le curseur sur le chiffre frappé, pas à la fin", () => {
    // Le nerf du champ : reformater à chaque frappe renverrait le curseur en
    // fin de champ, et corriger un montant en son milieu deviendrait impossible.
    const { input } = monter(250_000);
    input.setSelectionRange(2, 2); // « 25|0 000 »
    // Insérer « 9 » à l'index 2 donne « 2590 000 », curseur juste après le 9.
    fireEvent.change(input, { target: { value: "2590 000", selectionStart: 3 } });
    expect(espaces(input.value)).toBe("2 590 000");
    // Trois chiffres avant le curseur (« 2 5 9 ») → position juste après le 9.
    expect(input.selectionStart).toBe(4);
  });

  it("n'est pas un input numérique, mais garde le pavé numérique", () => {
    // `type=number` refuse les séparateurs de milliers et ajoute des flèches qui
    // n'ont pas de sens sur un montant à six chiffres.
    const { input } = monter(1000);
    expect(input.type).toBe("text");
    expect(input.inputMode).toBe("numeric");
  });

  it("prévient quand on quitte le champ", () => {
    const onBlur = vi.fn();
    const { container } = render(<EurField value={1000} onChange={() => {}} onBlur={onBlur} />);
    fireEvent.blur(container.querySelector("input")!);
    expect(onBlur).toHaveBeenCalledOnce();
  });
});
