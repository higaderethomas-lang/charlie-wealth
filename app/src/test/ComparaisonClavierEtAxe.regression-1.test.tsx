import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ComparisonModal, moisTicks } from "@/components/screener/ComparisonModal";
import { SelectionProvider } from "@/components/SelectionProvider";

// Parcours : /recherche/resultat → cocher deux lignes → « Comparer ».

describe("Fenêtre de comparaison : le clavier", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({ data: [] }) }),
    ));
  });
  afterEach(() => vi.unstubAllGlobals());

  const ouvrir = (onClose: () => void) =>
    render(
      <SelectionProvider>
        <ComparisonModal onClose={onClose} />
      </SelectionProvider>,
    );

  it("🛑 Échap ferme la fenêtre", () => {
    // Elle était la seule fenêtre du produit à ne pas reprendre `lib/dialogKeyboard` :
    // ni `role="dialog"`, ni piège à focus, ni écouteur clavier. Le panneau d'aide,
    // lui, se fermait bien — l'incohérence était interne à l'app.
    const onClose = vi.fn();
    ouvrir(onClose);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("🛑 la croix de fermeture porte un nom accessible", () => {
    // `<button class="text-muted…"><X/></button>` : ni texte, ni aria-label. Au
    // lecteur d'écran, le seul bouton de sortie s'annonçait « bouton ».
    ouvrir(vi.fn());
    const croix = screen.getByRole("button", { name: "Fermer" });
    fireEvent.click(croix);
    expect(croix).toBeTruthy();
  });

  it("la fenêtre s'annonce comme telle et nomme son titre", () => {
    ouvrir(vi.fn());
    const dialogue = screen.getByRole("dialog");
    expect(dialogue.getAttribute("aria-modal")).toBe("true");
    expect(dialogue.getAttribute("aria-labelledby")).toBe("comparaison-titre");
    expect(document.getElementById("comparaison-titre")).toBeTruthy();
  });
});

describe("Axe des dates du graphe de comparaison", () => {
  // Relevé : « … 4/26, 6/26, 6/26, 7/26, 7/26, 8/26 » — étiquettes dupliquées et
  // espacement irrégulier sur le dernier tiers. L'axe était espacé en PIXELS sur
  // un axe de catégories, donc en nombre de points : les séances manquent
  // inégalement et deux repères voisins tombaient dans le même mois.
  const seances = (debut: string, mois: number): string[] => {
    const out: string[] = [];
    const d = new Date(debut);
    for (let m = 0; m < mois; m++) {
      // Densité volontairement inégale : 2 séances certains mois, 20 d'autres.
      const n = m % 3 === 0 ? 2 : 20;
      for (let j = 1; j <= n; j++) {
        out.push(
          `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(j).padStart(2, "0")}`,
        );
      }
      d.setUTCMonth(d.getUTCMonth() + 1);
    }
    return out;
  };

  it("🛑 aucun mois n'apparaît deux fois", () => {
    const ticks = moisTicks(seances("2023-09-01", 36));
    const mois = ticks.map((t) => t.slice(0, 7));
    expect(new Set(mois).size).toBe(mois.length);
  });

  it("l'écart entre deux repères est constant EN MOIS", () => {
    const ticks = moisTicks(seances("2023-09-01", 36));
    const rang = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7));
    const ecarts = ticks.slice(1).map((t, i) => rang(t) - rang(ticks[i]));
    expect(new Set(ecarts).size).toBe(1);
  });

  it("une série courte garde tous ses mois", () => {
    expect(moisTicks(["2026-01-05", "2026-01-30", "2026-02-02"])).toEqual([
      "2026-01-05", "2026-02-02",
    ]);
    expect(moisTicks([])).toEqual([]);
  });
});
