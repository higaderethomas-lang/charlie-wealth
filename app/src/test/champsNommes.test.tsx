import { describe, it, expect, vi } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";

// Chaque champ de saisie a un nom accessible, vérifié sur le DOM rendu plutôt
// qu'en lisant le code.
//
// Le motif à éviter est toujours le même : un libellé bien visible, posé dans un `p` ou
// un `span` à côté du champ, donc jamais rattaché à lui. À l'œil tout va bien ;
// au lecteur d'écran, la page annonce « zone de saisie » vingt fois de suite.
// Les deux poignées du curseur SRI sont le cas extrême : ni libellé, ni texte
// d'invite, deux curseurs strictement indiscernables.
//
// La charte l'interdit explicitement : un texte d'invite n'est pas un libellé,
// il disparaît à la première frappe.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

import { BrandProvider } from "@/components/BrandProvider";
import { CabinetProvider } from "@/components/CabinetProvider";
import { ClientProfileForm } from "@/components/profile/ClientProfileForm";
import { FilterFamilies } from "@/components/screener/FilterFamilies";

/**
 * Le nom accessible d'un contrôle, dans l'ordre où un lecteur d'écran le
 * cherche. On ne compte PAS le `placeholder` : c'est précisément le raccourci
 * qu'on refuse.
 */
function nomAccessible(el: Element): string {
  const aria = el.getAttribute("aria-label");
  if (aria?.trim()) return aria.trim();
  const par = el.getAttribute("aria-labelledby");
  if (par) {
    const cible = el.ownerDocument.getElementById(par);
    if (cible?.textContent?.trim()) return cible.textContent.trim();
  }
  const id = el.getAttribute("id");
  if (id) {
    const lab = el.ownerDocument.querySelector(`label[for="${id}"]`);
    if (lab?.textContent?.trim()) return lab.textContent.trim();
  }
  const englobant = el.closest("label");
  if (englobant?.textContent?.trim()) return englobant.textContent.trim();
  return "";
}

/** Tous les champs anonymes d'un arbre rendu, décrits pour le message d'échec. */
function anonymes(racine: HTMLElement): string[] {
  return [...racine.querySelectorAll("input,textarea,select")]
    .filter((e) => (e as HTMLInputElement).type !== "hidden")
    .filter((e) => !nomAccessible(e))
    .map((e) => {
      const t = (e as HTMLInputElement).type;
      const ph = (e as HTMLInputElement).placeholder;
      return `<${e.tagName.toLowerCase()}${t ? `[${t}]` : ""}>${ph ? ` placeholder="${ph}"` : ""}`;
    });
}

/** Déplie tout : la moitié des champs dorment dans des rubriques repliées. */
function toutDeplier(racine: HTMLElement) {
  for (let passe = 0; passe < 4; passe++) {
    const replies = [...racine.querySelectorAll('button[aria-expanded="false"]')];
    if (replies.length === 0) break;
    replies.forEach((b) => fireEvent.click(b));
  }
}

describe("aucun champ de saisie n'est anonyme", () => {
  it("le profil client nomme tous ses champs", () => {
    const { container } = render(
      <BrandProvider>
        <CabinetProvider>
          <ClientProfileForm onChange={vi.fn()} />
        </CabinetProvider>
      </BrandProvider>,
    );
    toutDeplier(container);
    // Garde de la garde : sans dépliage, il n'y a presque rien à vérifier. Le
    // seuil est bas parce que ce formulaire se règle surtout à la puce (âge,
    // montant et dépôt de fichier sont ses seuls vrais champs).
    expect(container.querySelectorAll("input,select,textarea").length).toBeGreaterThan(2);
    expect(anonymes(container), "champs sans nom accessible").toEqual([]);
  });

  it("les six familles de filtres nomment tous leurs champs", () => {
    const { container } = render(
      <BrandProvider>
        <CabinetProvider>
          <FilterFamilies filters={{}} onChange={vi.fn()} variant="page" />
        </CabinetProvider>
      </BrandProvider>,
    );
    toutDeplier(container);
    expect(container.querySelectorAll("input,select,textarea").length).toBeGreaterThan(8);
    expect(anonymes(container), "champs sans nom accessible").toEqual([]);
  });

  it("les deux poignées du curseur de risque se distinguent", () => {
    // Le cas qui a motivé la garde : deux `input[type=range]` superposés sur la
    // même piste. Des noms identiques les rendraient à nouveau indiscernables.
    const { container } = render(
      <BrandProvider>
        <CabinetProvider>
          <FilterFamilies filters={{}} onChange={vi.fn()} variant="page" />
        </CabinetProvider>
      </BrandProvider>,
    );
    toutDeplier(container);
    const curseurs = [...container.querySelectorAll('input[type="range"]')];
    expect(curseurs.length).toBeGreaterThanOrEqual(2);
    const noms = curseurs.map(nomAccessible);
    expect(new Set(noms).size, `noms en double : ${noms.join(" / ")}`).toBe(noms.length);
  });

  it("attrape bien un champ anonyme qu'on lui présente", () => {
    // Sans ceci, un `nomAccessible` cassé rendrait les tests ci-dessus verts sur
    // un produit fautif.
    const { container } = render(
      <div>
        <input placeholder="anonyme" />
        <label>
          Nommé <input />
        </label>
      </div>,
    );
    expect(anonymes(container)).toEqual(['<input[text]> placeholder="anonyme"']);
  });
});

describe("un texte d'invite ne tient pas lieu de libellé", () => {
  it("le champ d'ajout de fonds garde son nom une fois rempli", async () => {
    // Le nerf : le placeholder disparaît à la première frappe. Si c'était le
    // seul nom, le champ devient anonyme au moment précis où il porte une
    // valeur — c'est-à-dire quand le nom compte le plus.
    const { FundAdder } = await import("@/components/portfolio/FundAdder");
    const { container } = render(
      <FundAdder
        onAdd={vi.fn()}
        existing={new Set<string>()}
        placeholder="Rechercher un fonds : ISIN ou nom"
      />,
    );
    const champ = container.querySelector("input")!;
    expect(nomAccessible(champ)).toBeTruthy();
    fireEvent.change(champ, { target: { value: "IE00B4L5Y983" } });
    expect(nomAccessible(champ), "le nom ne doit pas dépendre du placeholder").toBeTruthy();
    expect(screen.queryByPlaceholderText("Rechercher un fonds : ISIN ou nom")).toBeTruthy();
  });
});
