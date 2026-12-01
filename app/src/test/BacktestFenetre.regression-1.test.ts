import { describe, it, expect } from "vitest";

// Régression : le back-test du portefeuille annonçait une profondeur que les
// données ne portaient pas. Le sélecteur ouvrait sur « 5 ans » et restait sur
// « 5 ans » quoi qu'on clique ; le graphe, lui, s'arrêtait à l'intersection des
// séries — 19 semaines dès qu'UN support est récent. Sur la même page, le même
// « 5 ans » donnait le MSCI World à +10,9 % dans cette carte et à +75,0 % dans
// « Historique des supports » juste dessous.
//
// Pire : la fenêtre de 19 semaines était annualisée sans un mot. +8,2 % en
// quatre mois ressortait en « Perf. annualisée +24,0 % » — un chiffre qu'un
// conseiller présente à son client.
// Cas réel : un portefeuille bridé par CYPANGA PANORAMA (FR001400T0I5),
// 19 semaines d'historique contre 275 aux cinq autres.
//
// Trois gardes : la maturité retenue ne dépasse jamais les données, la fenêtre
// réelle se dit en clair, et sous un an l'annualisation s'annonce comme une
// extrapolation.

import { dureeFenetre, maturiteAtteignable } from "@/components/portfolio/PortfolioBacktest";

describe("maturité réellement atteignable", () => {
  it("retient la plus longue période que l'historique remplit", () => {
    expect(maturiteAtteignable(5.3)).toBe(5);
    expect(maturiteAtteignable(11)).toBe(10);
    expect(maturiteAtteignable(20)).toBe(15);
  });

  it("tolère un demi-an de marge : 4,6 ans valent la maturité 5 ans", () => {
    // Les grilles hebdomadaires ne tombent jamais pile sur l'anniversaire ;
    // refuser « 5 ans » à 4,7 ans d'historique serait faux dans l'autre sens.
    expect(maturiteAtteignable(4.6)).toBe(5);
    expect(maturiteAtteignable(4.4)).toBe(3);
  });

  it("rend null quand même la plus courte période dépasse les données", () => {
    // C'est le cas qui produisait le mensonge : 19 semaines sous une étiquette
    // « 5 ans ». Aucune période n'étant tenable, l'écran n'en propose aucune.
    expect(maturiteAtteignable(19 / 52)).toBeNull();
    expect(maturiteAtteignable(0.4)).toBeNull();
  });

  it("rend null tant que la sonde n'a pas répondu", () => {
    expect(maturiteAtteignable(null)).toBeNull();
  });
});

describe("durée de la fenêtre, dite comme un conseiller la dirait", () => {
  it("compte en mois sous deux ans", () => {
    expect(dureeFenetre(19)).toBe("4 mois");
    expect(dureeFenetre(52)).toBe("12 mois");
    expect(dureeFenetre(78)).toBe("18 mois");
  });

  it("bascule en années à partir de deux ans", () => {
    expect(dureeFenetre(104)).toBe("2 ans");
    expect(dureeFenetre(275)).toBe("5,3 ans");
  });

  it("ne rend jamais « 0 mois » sur une fenêtre minuscule", () => {
    expect(dureeFenetre(1)).toBe("1 mois");
    expect(dureeFenetre(0)).toBe("1 mois");
  });
});
