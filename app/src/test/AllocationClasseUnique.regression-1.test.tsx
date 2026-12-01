import { describe, it, expect } from "vitest";

// Le tableau « Détail des supports » et les graphes de la MÊME page racontent la
// même chose. Si la colonne Catégorie montrait `category`, le champ brut du
// référentiel, pendant que la pastille de couleur juste à sa gauche et le
// camembert « Répartition par classe d'actifs » agrègent `assetClass`, on
// verrait par exemple Xtrackers Euro Stoxx 50 (LU0274211217) affiché
// « Multi-Actifs » à côté d'une pastille Actions, et compté dans les actions du
// graphe. Un conseiller qui présente cet écran se ferait reprendre sur la ligne
// qu'il montre du doigt.
//
// La colonne lit la même taxonomie que les graphes (CLASS_LABEL) ;
// `category` ne sert plus que de repli si la classe manque.

import { render, screen } from "@testing-library/react";
import { AllocationReport } from "@/components/portfolio/AllocationReport";
import { CLASS_LABEL } from "@/lib/allocationRationale";
import type { AllocationPresentation } from "@/lib/allocationRationale";

function presentationAvec(
  lignes: { isin: string; name: string; assetClass: string; category: string | null }[],
): AllocationPresentation {
  return {
    table: lignes.map((l) => ({
      ...l,
      weight: 100 / lignes.length,
      sri: 4,
      sfdr: 6,
      rating: null,
      ter: 0.002,
    })),
    riskBuckets: [],
    sfdrChips: [],
    disclaimers: [],
  } as unknown as AllocationPresentation;
}

describe("classe d'actif du tableau des supports", () => {
  it("montre la classe des graphes, pas la catégorie brute qui la contredit", () => {
    render(
      <AllocationReport
        presentation={presentationAvec([
          {
            isin: "LU0274211217",
            name: "Xtrackers Euro Stoxx 50 UCITS ETF",
            assetClass: "actions",
            category: "Multi-Actifs",
          },
          {
            isin: "LU0335044896",
            name: "Xtrackers II EUR Overnight Rate Swap UCITS ETF",
            assetClass: "monetaire",
            category: "Multi-Actifs",
          },
        ])}
      />,
    );
    expect(screen.getByText(CLASS_LABEL.actions)).toBeTruthy();
    expect(screen.getByText(CLASS_LABEL.monetaire)).toBeTruthy();
    // La catégorie brute ne doit plus apparaître : c'est elle qui contredisait
    // la pastille de la même ligne et le camembert de la même page.
    expect(screen.queryByText("Multi-Actifs")).toBeNull();
  });

  it("retombe sur la catégorie brute quand la classe est inconnue", () => {
    // Mieux vaut un libellé imparfait qu'une case vide : la ligne existe, elle a
    // un poids, le conseiller doit pouvoir la nommer.
    render(
      <AllocationReport
        presentation={presentationAvec([
          {
            isin: "XS0000000000",
            name: "Produit structuré maison",
            assetClass: "inconnu",
            category: "Structuré",
          },
        ])}
      />,
    );
    expect(screen.getByText("Structuré")).toBeTruthy();
  });

  it("range le support sous « Autres » quand ni la classe ni la catégorie ne sont connues", () => {
    // Le tableau se lit poche par poche (en-tête de classe, puis ses supports) :
    // la ligne garde une poche, la même que le graphe de répartition donne aux
    // classes sans libellé.
    render(
      <AllocationReport
        presentation={presentationAvec([
          { isin: "XS0000000001", name: "Support sans classe", assetClass: "", category: null },
        ])}
      />,
    );
    expect(screen.getByRole("rowheader", { name: "Autres" })).toBeTruthy();
  });
});
