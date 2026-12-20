import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { AllocationReport } from "@/components/portfolio/AllocationReport";
import { buildPresentation } from "@/lib/allocationRationale";
import type { AllocationResult, AllocationLine } from "@/lib/optimizer";

function line(over: Partial<AllocationLine> & { isin: string }): AllocationLine {
  return {
    name: over.isin, assetClass: "actions", category: "Actions Monde", weight: 10,
    sri: 4, sfdr: 8, ter: 0.01, rating: null, expectedReturn: 0.08, volatility: 0.12, ...over,
  };
}

const RESULT: AllocationResult = {
  lines: [
    line({ isin: "LU1135865084", name: "Amundi S&P 500 ETF", category: "Actions USA", weight: 33.4, assetClass: "actions", sri: 5, rating: 5 }),
    line({ isin: "LU1164219682", name: "AXA WF Euro Credit TR", category: "Oblig. Crédit", weight: 30, assetClass: "obligations", sri: 3 }),
    line({ isin: "FR0013267663", name: "Hugau Moneterme", category: "Monétaire", weight: 10, assetClass: "monetaire", sri: 1 }),
    line({ isin: "LU1897556517", name: "Groupama Global Disruption", category: "Actions Disruption", weight: 26.6, assetClass: "actions", sri: 5, sfdr: 9 }),
  ],
  method: "sharpe" as const,
  expectedReturn: 0.119, volatility: 0.109, sharpe: 0.92, weightedSri: 3.7,
  classWeights: { actions: 60, obligations: 30, monetaire: 10 },
  diversification: { effectiveHoldings: 3.4, averageCorrelation: 0.3, averageCorrelationRobust: 0.3, assetClasses: 3 },
  notes: [],
};

describe("AllocationReport", () => {
  const presentation = buildPresentation(RESULT, {
    contractName: "Cardif ELITE",
    universeSize: 1400,
    advisorName: "Charlie Gestion Privée",
  });

  it("affiche le tableau détaillé, la distribution du risque et les mentions repliées", () => {
    render(<AllocationReport presentation={presentation} />);
    // Le hero (titre/KPI) et la répartition par classe vivent désormais dans
    // PortfolioSummary / AllocationClassBars : plus ici.
    expect(screen.getByText("Détail des supports")).toBeTruthy();
    expect(screen.getByText(/Mentions/)).toBeTruthy();
    // Déplacées hors d'AllocationReport : hero (KPI), répartition par classe
    // et distribution du risque vivent désormais dans leurs propres composants.
    expect(screen.queryByText("Distribution du risque")).toBeNull();
    expect(screen.queryByText("Contexte et objectifs")).toBeNull();
    expect(screen.queryByText("Répartition par classe d'actifs")).toBeNull();
    // Réservées au PDF client : absentes de la restitution écran.
    expect(screen.queryByText("Analyse et justification par support")).toBeNull();
    expect(screen.queryByText("Nos convictions de gestion")).toBeNull();
  });

  it("liste chaque support avec son ISIN dans le tableau", () => {
    render(<AllocationReport presentation={presentation} />);
    expect(screen.getByText("LU1135865084")).toBeTruthy();
    expect(screen.getByText("Amundi S&P 500 ETF")).toBeTruthy();
    expect(screen.getByText("AXA WF Euro Credit TR")).toBeTruthy();
  });

  it("ne crashe pas quand des champs optionnels sont nuls", () => {
    const bare = buildPresentation(
      { ...RESULT, weightedSri: null, lines: RESULT.lines.map((l) => ({ ...l, sri: null, ter: null, category: null })) },
      { contractName: "X" },
    );
    expect(() => render(<AllocationReport presentation={bare} />)).not.toThrow();
  });

  it("rend chaque nom de fonds en lien vers sa fiche /fonds/[isin]", () => {
    render(<AllocationReport presentation={presentation} />);
    const link = screen.getByRole("link", { name: "Amundi S&P 500 ETF" }) as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("/fonds/LU1135865084");
  });

  it("affiche la colonne Notation : étoiles si noté, tiret sinon", () => {
    render(<AllocationReport presentation={presentation} />);
    expect(screen.getByText("Notation")).toBeTruthy();
    expect(screen.getByText("★★★★★")).toBeTruthy(); // Amundi, rating 5
    // Les fonds non notés affichent un tiret dans la colonne.
    expect(screen.getAllByText("-").length).toBeGreaterThan(0);
  });

  it("affiche l'en-tête de colonne Frais (et plus TER)", () => {
    render(<AllocationReport presentation={presentation} />);
    expect(screen.getByText("Frais")).toBeTruthy();
    expect(screen.queryByText("TER")).toBeNull();
  });

  it("signale les exclusions non vérifiables : astérisque sur la ligne + renvoi sous le tableau", () => {
    const marked = buildPresentation(
      {
        ...RESULT,
        lines: RESULT.lines.map((l) =>
          l.isin === "LU1135865084" ? { ...l, exclusionsUnverified: true } : l,
        ),
      },
      { contractName: "X" },
    );
    render(<AllocationReport presentation={marked} />);
    expect(screen.getByTitle(/Exclusions demandées non vérifiables/)).toBeTruthy();
    expect(screen.getByText(/à contrôler dans le DIC avant souscription/)).toBeTruthy();
  });

  it("aucun renvoi quand aucune ligne n'est marquée", () => {
    render(<AllocationReport presentation={presentation} />);
    expect(screen.queryByText(/à contrôler dans le DIC/)).toBeNull();
  });

  it("montre le bouton de retrait seulement si onRemoveLine est fourni, et le déclenche avec l'ISIN", () => {
    const onRemove = vi.fn();
    const { rerender } = render(<AllocationReport presentation={presentation} />);
    expect(screen.queryByLabelText(/Retirer Amundi/)).toBeNull();
    rerender(<AllocationReport presentation={presentation} onRemoveLine={onRemove} />);
    fireEvent.click(screen.getByLabelText("Retirer Amundi S&P 500 ETF du portefeuille"));
    expect(onRemove).toHaveBeenCalledWith("LU1135865084");
  });
});

// Régression : le poids éditable était un champ contrôlé branché
// directement sur `l.weight`, qui remontait 0 à chaque état intermédiaire de
// saisie. Or `buildPresentation` écarte du tableau les lignes à poids nul (cf.
// dernier test ci-dessous) : la ligne en cours d'édition disparaissait sous les
// doigts, le champ était démonté et la saisie ne pouvait plus être terminée.
describe("AllocationReport — poids éditable", () => {
  const presentation = buildPresentation(RESULT, {
    contractName: "Cardif ELITE",
    universeSize: 1400,
    advisorName: "Charlie Gestion Privée",
  });
  const champ = () => screen.getByLabelText("Poids de Amundi S&P 500 ETF");

  it("n'est un champ que si onWeightChange est fourni", () => {
    const { rerender } = render(<AllocationReport presentation={presentation} />);
    expect(screen.queryByLabelText(/Poids de/)).toBeNull();
    rerender(<AllocationReport presentation={presentation} onWeightChange={vi.fn()} />);
    expect(champ()).toBeTruthy();
  });

  it("remonte le pourcentage saisi, borné à 100", () => {
    const onWeight = vi.fn();
    render(<AllocationReport presentation={presentation} onWeightChange={onWeight} />);
    fireEvent.change(champ(), { target: { value: "42" } });
    expect(onWeight).toHaveBeenCalledWith("LU1135865084", 42);
    fireEvent.change(champ(), { target: { value: "180" } });
    expect(onWeight).toHaveBeenLastCalledWith("LU1135865084", 100);
  });

  it("vider la case pour retaper ne remonte pas un poids nul", () => {
    const onWeight = vi.fn();
    render(<AllocationReport presentation={presentation} onWeightChange={onWeight} />);
    fireEvent.change(champ(), { target: { value: "" } });
    expect(onWeight).not.toHaveBeenCalled();
    expect(champ()).toBeTruthy(); // la ligne est toujours là, le champ garde le focus
  });

  it("saisir « 0,5 » en commençant par le zéro ne remonte que la valeur finale", () => {
    const onWeight = vi.fn();
    render(<AllocationReport presentation={presentation} onWeightChange={onWeight} />);
    fireEvent.change(champ(), { target: { value: "0" } });
    expect(onWeight).not.toHaveBeenCalled();
    fireEvent.change(champ(), { target: { value: "0.5" } });
    expect(onWeight).toHaveBeenCalledExactlyOnceWith("LU1135865084", 0.5);
  });

  it("le zéro assumé est transmis à la sortie du champ", () => {
    const onWeight = vi.fn();
    render(<AllocationReport presentation={presentation} onWeightChange={onWeight} />);
    fireEvent.change(champ(), { target: { value: "0" } });
    fireEvent.blur(champ());
    expect(onWeight).toHaveBeenCalledExactlyOnceWith("LU1135865084", 0);
  });

  it("une case laissée vide à la sortie du champ ne change rien", () => {
    const onWeight = vi.fn();
    render(<AllocationReport presentation={presentation} onWeightChange={onWeight} />);
    fireEvent.change(champ(), { target: { value: "" } });
    fireEvent.blur(champ());
    expect(onWeight).not.toHaveBeenCalled();
    expect((champ() as HTMLInputElement).value).toBe("33,4"); // revenu à la valeur réelle
  });

  // Le champ était un `input[type=number]` : la virgule, séparateur décimal de tout le
  // produit, vidait la case au lieu de s'écrire. Le poids était le SEUL nombre de l'app
  // qu'il fallait taper à l'anglaise.
  it("accepte la virgule décimale, et l'affiche", () => {
    const onWeight = vi.fn();
    render(<AllocationReport presentation={presentation} onWeightChange={onWeight} />);
    expect((champ() as HTMLInputElement).value).toBe("33,4");
    fireEvent.change(champ(), { target: { value: "23,8" } });
    expect(onWeight).toHaveBeenCalledWith("LU1135865084", 23.8);
    expect((champ() as HTMLInputElement).value).toBe("23,8");
  });

  it("refuse une frappe qui n'est pas un nombre, sans vider la case", () => {
    // Plus de validation native depuis le passage en `type=text` : c'est le composant qui
    // tient la porte, sinon un « e » (notation exponentielle, admise par les navigateurs)
    // remonterait un NaN au parent.
    const onWeight = vi.fn();
    render(<AllocationReport presentation={presentation} onWeightChange={onWeight} />);
    fireEvent.change(champ(), { target: { value: "12e" } });
    expect(onWeight).not.toHaveBeenCalled();
    expect((champ() as HTMLInputElement).value).toBe("33,4");
  });

  it("ce qui rendait la saisie impossible : une ligne à 0 % sort du tableau", () => {
    const zero = buildPresentation(
      { ...RESULT, lines: RESULT.lines.map((l, i) => (i === 0 ? { ...l, weight: 0 } : l)) },
      { contractName: "Cardif ELITE", universeSize: 1400, advisorName: "Charlie Gestion Privée" },
    );
    render(<AllocationReport presentation={zero} onWeightChange={vi.fn()} />);
    expect(screen.queryByLabelText("Poids de Amundi S&P 500 ETF")).toBeNull();
  });

  // Le résultat se lit POCHE PAR POCHE : une ligne d'en-tête par classe
  // d'actifs, puis ses supports. Les deux supports actions encadraient la poche
  // obligataire dans l'ordre brut des lignes ; ils se suivent désormais.
  it("range les supports poche par poche, dans l'ordre de la répartition, avec le poids de chaque poche", () => {
    render(<AllocationReport presentation={presentation} />);
    const lignes = screen.getAllByRole("row").slice(1).map((r) => r.textContent ?? "");
    expect(lignes).toHaveLength(7);
    expect(lignes[0]).toContain("Actions");
    expect(lignes[0]).toContain("60,0 %");
    expect(lignes[1]).toContain("Amundi S&P 500 ETF");
    expect(lignes[2]).toContain("Groupama Global Disruption");
    expect(lignes[3]).toContain("Obligations / Crédit");
    expect(lignes[3]).toContain("30,0 %");
    expect(lignes[4]).toContain("AXA WF Euro Credit TR");
    expect(lignes[5]).toContain("Monétaire");
    expect(lignes[5]).toContain("10,0 %");
    expect(lignes[6]).toContain("Hugau Moneterme");
    // L'en-tête de poche porte la classe : la redire sur chaque ligne serait
    // une redondance.
    expect(screen.queryByText("Catégorie")).toBeNull();
  });

  it("ne réordonne pas les poches pendant la saisie d'un poids", () => {
    const inverse = (classWeights: AllocationResult["classWeights"]) =>
      buildPresentation({ ...RESULT, classWeights }, { contractName: "Cardif ELITE" });
    const { rerender } = render(<AllocationReport presentation={presentation} onWeightChange={vi.fn()} />);
    const poches = () =>
      screen.getAllByRole("rowheader").map((h) => h.textContent ?? "");
    expect(poches()).toEqual(["Actions", "Obligations / Crédit", "Monétaire"]);

    // La saisie d'un poids fait passer les obligations devant : tant que le
    // champ a le focus, l'ordre tient, sinon la ligne fuirait sous les doigts.
    const champAxa = screen.getByLabelText("Poids de AXA WF Euro Credit TR");
    fireEvent.focus(champAxa);
    rerender(
      <AllocationReport
        presentation={inverse({ obligations: 70, actions: 20, monetaire: 10 })}
        onWeightChange={vi.fn()}
      />,
    );
    expect(poches()).toEqual(["Actions", "Obligations / Crédit", "Monétaire"]);
    // Le poids de la poche, lui, suit en direct.
    expect(screen.getAllByRole("row")[4].textContent).toContain("70,0 %");

    fireEvent.blur(champAxa);
    expect(poches()).toEqual(["Obligations / Crédit", "Actions", "Monétaire"]);
  });

  it("fonds euros du contrat : pas de lien vers une fiche, pas de code affiché comme un ISIN", () => {
    const avecEuro = buildPresentation(
      { ...RESULT, lines: [...RESULT.lines, line({ isin: "FE_1ABC", name: "Euro Plus (ACM Vie)", assetClass: "fonds_euros", weight: 20 })] },
      { contractName: "Options Vie (ACM Vie)", universeSize: 300 },
    );
    render(<AllocationReport presentation={avecEuro} />);
    const nom = screen.getByText("Euro Plus (ACM Vie)");
    expect(nom.closest("a")).toBeNull();
    expect(screen.queryByText("FE_1ABC")).toBeNull();
  });
});
