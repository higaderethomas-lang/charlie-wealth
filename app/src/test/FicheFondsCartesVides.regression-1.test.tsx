import { describe, it, expect } from "vitest";

// Volatilité 1A et Sharpe 1A ne sont pas dans la carte RISQUE (ils sont dans le
// bandeau KPI), ce qui la vide pour les fonds sans SRI ni perte maximale (une
// action individuelle, typiquement, comme NOKIA FI0009000681). Elle ne doit pas
// basculer alors sur son état vide et écrire « Données de risque non disponibles »
// sous un bandeau qui affiche « VOLATILITÉ 1A 45,0 % » : la page se contredirait.
//
// Une carte qui n'a rien à ajouter au bandeau ne l'annonce pas : elle disparaît
// (design.md principe 2, « un élément qui ne sert à rien = on le supprime »).
// Le parent est un `flex flex-col gap-4`, un enfant `null` n'y laisse pas de vide.

import { render } from "@testing-library/react";
import { RisqueCard } from "@/app/(app)/fonds/[isin]/RisqueCard";
import { FeesCard } from "@/app/(app)/fonds/[isin]/FeesCard";
import { KpiStrip } from "@/app/(app)/fonds/[isin]/KpiStrip";
import type { FundDetailHF } from "@/lib/types";

const fonds = (o: Partial<FundDetailHF>) => ({ isin: "XS0000000000", ...o }) as FundDetailHF;

describe("carte Risque", () => {
  it("disparaît quand elle n'a rien que le bandeau ne porte déjà", () => {
    // Le cas NOKIA : volatilité et Sharpe connus (donc au bandeau), mais ni SRI
    // ni perte maximale. La carte n'a rien à dire de plus.
    const { container } = render(
      <RisqueCard fund={fonds({ volatility_1y: 0.45, sharpe_1y: 1.2 })} />,
    );
    expect(container.textContent).toBe("");
  });

  it("n'annonce jamais une absence de risque sous un bandeau qui en montre", () => {
    const { container } = render(
      <RisqueCard fund={fonds({ volatility_1y: 0.45 })} />,
    );
    expect(container.textContent).not.toContain("non disponible");
  });

  it("reste affichée dès qu'elle porte le SRI", () => {
    const { container } = render(<RisqueCard fund={fonds({ risk_score: 4 })} />);
    expect(container.textContent).toContain("Risque");
    expect(container.textContent).toContain("4/7");
  });

  it("reste affichée pour la seule perte maximale", () => {
    const { container } = render(<RisqueCard fund={fonds({ max_drawdown_1y: -0.064 })} />);
    expect(container.textContent).toContain("Perte max. 1A");
  });

  it("ne redit ni la volatilité 1 an ni le Sharpe 1 an du bandeau", () => {
    const { container } = render(
      <RisqueCard fund={fonds({ risk_score: 4, volatility_1y: 0.109, sharpe_1y: 1.71 })} />,
    );
    expect(container.textContent).not.toContain("Volatilité 1A");
    expect(container.textContent).not.toContain("Sharpe 1A");
  });

  it("garde les millésimes 3 ans, que le bandeau ne porte pas", () => {
    const { container } = render(
      <RisqueCard fund={fonds({ risk_score: 4, volatility_3y: 0.12, track_record_years: 5 })} />,
    );
    expect(container.textContent).toContain("Volatilité 3A");
  });
});

describe("carte Frais", () => {
  // Régression : une ancienneté inconnue valait 0 an et masquait volatilité, perte
  // max. et Sharpe à 3 ans, alors que le bandeau, lui, laisse passer l'inconnu.
  it("ancienneté inconnue : garde les millésimes 3 ans, comme le bandeau", () => {
    const { container } = render(
      <RisqueCard fund={fonds({ risk_score: 4, volatility_3y: 12.1, sharpe_3y: 1.43, track_record_years: null })} />,
    );
    expect(container.textContent).toContain("Volatilité 3A");
    expect(container.textContent).toContain("Sharpe 3A");
  });

  it("fonds de moins de 3 ans : pas de millésime 3 ans", () => {
    const { container } = render(
      <RisqueCard fund={fonds({ risk_score: 4, volatility_3y: 12.1, track_record_years: 1.5 })} />,
    );
    expect(container.textContent).not.toContain("Volatilité 3A");
  });

  it("disparaît quand seuls les frais courants sont connus", () => {
    // Ils sont au bandeau : la carte n'aurait qu'à les répéter.
    const { container } = render(<FeesCard fund={fonds({ ongoing_charges: 0.002 })} />);
    expect(container.textContent).toBe("");
  });

  it("reste affichée dès qu'un frais de détail est connu", () => {
    const { container } = render(<FeesCard fund={fonds({ entry_fee_max: 0 })} />);
    expect(container.textContent).toContain("Frais d'entrée max");
  });

  it("ne redit pas les frais courants du bandeau", () => {
    const { container } = render(
      <FeesCard fund={fonds({ ongoing_charges: 0.002, entry_fee_max: 0.01 })} />,
    );
    expect(container.textContent).not.toContain("Frais courants");
  });
});

// Le bandeau KPI ne doit pas se réduire à des tirets : TOUTES ses tuiles sont
// conditionnelles, « Frais courants » et « Volatilité 1A » comprises. Sur un fonds
// peu renseigné (DOUZE FORETS, FR0000000000), deux cadres contenant chacun un tiret
// n'auraient rien à lire, et exposeraient un trou de données que design.md §7
// interdit de montrer.
//
// 🛑 Le cas touche aussi la règle ci-dessus : la carte Risque disparaît au motif
// que « volatilité et Sharpe sont dans le bandeau ». Quand le bandeau n'en montre
// aucune, la carte ne doit pas s'effacer pour un bandeau qui ne porte qu'un tiret.
describe("bandeau KPI", () => {
  it("ne pose pas de tuile pour une valeur qu'on n'a pas", () => {
    const { container } = render(<KpiStrip fund={fonds({ track_record_years: 11.9 })} />);
    expect(container.textContent).toBe("");
  });

  it("garde les tuiles renseignées et laisse tomber les autres", () => {
    const { container } = render(
      <KpiStrip fund={fonds({ ongoing_charges: 0.12, track_record_years: 11.9 })} />,
    );
    expect(container.textContent).toContain("Frais courants");
    expect(container.textContent).not.toContain("Volatilité");
  });

  it("affiche des frais nuls, qui sont une valeur et non une absence", () => {
    const { container } = render(<KpiStrip fund={fonds({ ongoing_charges: 0 })} />);
    expect(container.textContent).toContain("Frais courants");
    expect(container.textContent).not.toBe("");
  });

  // Une SCPI (Corum Origin, 13,2 %) n'a pas de « Frais courants » : ce sont des frais
  // de gestion prélevés sur les loyers, pas un TER.
  it("dit « Frais de gestion » pour une SCPI, comme le screener dit « Gestion »", () => {
    const { container } = render(
      <KpiStrip fund={fonds({ product_type: "scpi", ongoing_charges: 13.2 })} />,
    );
    expect(container.textContent).toContain("Frais de gestion");
    expect(container.textContent).not.toContain("Frais courants");
  });
});
