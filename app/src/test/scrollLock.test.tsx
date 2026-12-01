import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render } from "@testing-library/react";
import { useScrollLock, resetScrollLockForTests } from "@/lib/scrollLock";

// Verrou de défilement partagé par les fenêtres au premier plan.
//
// Sept surfaces flottantes laissaient la page défiler derrière elles. Le verrou
// est partagé pour deux raisons qui sont précisément ce que ce test protège : le
// compteur (deux fenêtres superposées, la première refermée ne doit pas rendre le
// défilement) et la compensation de la barre (sans elle, toute la mise en page
// saute latéralement à l'ouverture, ce qui se voit sous Windows et Linux).

function Fenetre({ actif }: { actif: boolean }) {
  useScrollLock(actif);
  return null;
}

/** Simule une barre de défilement de `largeur` px (macOS rend 0, Windows ~15). */
function barreDe(largeur: number) {
  vi.spyOn(window, "innerWidth", "get").mockReturnValue(1000);
  vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1000 - largeur);
}

beforeEach(() => {
  resetScrollLockForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
  resetScrollLockForTests();
});

describe("une fenêtre ouverte bloque le défilement de la page", () => {
  it("bloque à l'ouverture et rend la main à la fermeture", () => {
    const { rerender } = render(<Fenetre actif={false} />);
    expect(document.body.style.overflow).toBe("");

    rerender(<Fenetre actif={true} />);
    expect(document.body.style.overflow).toBe("hidden");

    rerender(<Fenetre actif={false} />);
    expect(document.body.style.overflow).toBe("");
  });

  it("rend la main même si la fenêtre disparaît sans se refermer", () => {
    // Changement de route, erreur de rendu : la page ne doit pas rester bloquée.
    const { unmount } = render(<Fenetre actif={true} />);
    expect(document.body.style.overflow).toBe("hidden");
    unmount();
    expect(document.body.style.overflow).toBe("");
  });
});

describe("la mise en page ne saute pas à l'ouverture", () => {
  it("compense la largeur de la barre de défilement", () => {
    barreDe(15);
    const { unmount } = render(<Fenetre actif={true} />);
    expect(document.body.style.paddingRight).toBe("15px");
    unmount();
    expect(document.body.style.paddingRight).toBe("");
  });

  it("ne compense rien quand la barre est en surimpression", () => {
    // macOS : largeur 0, aucun padding à ajouter, sinon on décale pour rien.
    barreDe(0);
    render(<Fenetre actif={true} />);
    expect(document.body.style.paddingRight).toBe("");
  });

  it("s'ajoute au padding déjà posé sur le corps", () => {
    document.body.style.paddingRight = "8px";
    barreDe(15);
    const { unmount } = render(<Fenetre actif={true} />);
    expect(document.body.style.paddingRight).toBe("23px");
    unmount();
    expect(document.body.style.paddingRight).toBe("8px");
    document.body.style.paddingRight = "";
  });
});

describe("deux fenêtres superposées", () => {
  it("le défilement reste bloqué tant qu'il en reste une", () => {
    const a = render(<Fenetre actif={true} />);
    const b = render(<Fenetre actif={true} />);
    expect(document.body.style.overflow).toBe("hidden");

    // La première se referme : la seconde est toujours là.
    a.unmount();
    expect(document.body.style.overflow).toBe("hidden");

    b.unmount();
    expect(document.body.style.overflow).toBe("");
  });

  it("ne rétablit pas un état intermédiaire quand la seconde s'ouvre", () => {
    // Le verrou ne doit pas relire l'état du corps une fois déjà verrouillé,
    // sinon il mémoriserait « overflow: hidden » comme état d'origine et la page
    // resterait bloquée pour toujours après fermeture.
    const a = render(<Fenetre actif={true} />);
    const b = render(<Fenetre actif={true} />);
    b.unmount();
    a.unmount();
    expect(document.body.style.overflow).toBe("");
  });
});
