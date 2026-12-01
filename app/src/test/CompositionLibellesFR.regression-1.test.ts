import { describe, it, expect } from "vitest";

// Régression : la carte « Composition du portefeuille » de la fiche fonds
// affichait ses ventilations en anglais — « Information Technology 43,0 % »,
// « United States 95,3 % », « Netherlands », « Brazil » — à quelques lignes de
// la carte Caractéristiques qui, elle, disait « Zone géographique : Monde ».
// La même fiche parlait donc deux langues.
//
// Les deux tables de traduction sont câblées partout : /api/portfolio/lookthrough,
// lib/fundExposure (portefeuille), lib/pdf/pdfData (exports), et cette carte. Le
// champ `region_normalized` ne suffit pas : les ventilations aussi se traduisent.
// Cas réel : /fonds/FR0010315770.
//
// La fusion des doublons est le vrai piège : les sources mélangent plusieurs
// taxonomies, et deux libellés distincts se rabattent souvent sur le même
// français. Traduire sans fusionner afficherait deux fois « Technologie ».

import { translateBreakdown, normalizeBreakdown } from "@/lib/breakdown";
import { canonicalSector, frGeoLabel } from "@/lib/lookthrough";

describe("libellés français des ventilations de la fiche fonds", () => {
  it("traduit les secteurs anglais affichés sur FR0010315770", () => {
    const bruts = [
      { label: "Information Technology", weight: 0.43 },
      { label: "Consumer Discretionary", weight: 0.183 },
      { label: "Financials", weight: 0.074 },
      { label: "Industrials", weight: 0.068 },
      { label: "Health Care", weight: 0.065 },
      { label: "Consumer Staples", weight: 0.057 },
      { label: "Energy", weight: 0.041 },
      { label: "Communication Services", weight: 0.036 },
    ];
    expect(translateBreakdown(bruts, canonicalSector).map((x) => x.label)).toEqual([
      "Technologie", "Consommation cyclique", "Services financiers", "Industrie",
      "Santé", "Consommation défensive", "Énergie", "Communication",
    ]);
  });

  it("traduit les pays anglais affichés sur FR0010315770", () => {
    const bruts = [
      { label: "United States", weight: 0.953 },
      { label: "France", weight: 0.032 },
      { label: "Ireland", weight: 0.005 },
      { label: "Canada", weight: 0.001 },
      { label: "Israel", weight: 0.001 },
      { label: "Belgium", weight: 0.0004 },
      { label: "Brazil", weight: 0.0003 },
      { label: "Netherlands", weight: 0.0002 },
    ];
    expect(translateBreakdown(bruts, frGeoLabel).map((x) => x.label)).toEqual([
      "États-Unis", "France", "Irlande", "Canada", "Israël", "Belgique",
      "Brésil", "Pays-Bas",
    ]);
  });

  it("FUSIONNE deux taxonomies qui donnent le même secteur français", () => {
    // Morningstar dit « Technology », GICS « Information Technology ». Sans
    // fusion : deux lignes « Technologie » et deux parts au camembert.
    const fusionne = translateBreakdown(
      [
        { label: "Technology", weight: 0.2 },
        { label: "Information Technology", weight: 0.25 },
        { label: "Energy", weight: 0.1 },
      ],
      canonicalSector,
    );
    expect(fusionne).toHaveLength(2);
    expect(fusionne[0]).toEqual({ label: "Technologie", weight: 0.45 });
  });

  it("écarte les artefacts d'enricher plutôt que de les afficher comme secteur", () => {
    // canonicalSector rend null sur un ISIN collé en guise de secteur.
    const items = translateBreakdown(
      [
        { label: "FR0010315770", weight: 0.3 },
        { label: "unknown", weight: 0.1 },
        { label: "Energy", weight: 0.6 },
      ],
      canonicalSector,
    );
    expect(items).toEqual([{ label: "Énergie", weight: 0.6 }]);
  });

  it("renvoie le reliquat traduit en FIN de liste, pas en tête", () => {
    // « Other » traduit en « Autres » doit tomber dans les libellés résiduels de
    // normalizeBreakdown — sinon un reliquat de 30 % passerait pour le 1er poste.
    const affiche = normalizeBreakdown(
      translateBreakdown(
        [
          { label: "Other", weight: 0.3 },
          { label: "United States", weight: 0.7 },
        ],
        frGeoLabel,
      ),
    );
    expect(affiche.map((x) => x.label)).toEqual(["États-Unis", "Autres"]);
  });

  it("laisse passer un libellé déjà français ou inconnu sans le perdre", () => {
    expect(translateBreakdown([{ label: "Immobilier", weight: 1 }], canonicalSector))
      .toEqual([{ label: "Immobilier", weight: 1 }]);
    // Pays absent de la table : conservé tel quel plutôt qu'effacé.
    expect(translateBreakdown([{ label: "Malta", weight: 1 }], frGeoLabel))
      .toEqual([{ label: "Malta", weight: 1 }]);
  });

  it("ne touche pas aux poids : le total est conservé", () => {
    const bruts = [
      { label: "Technology", weight: 0.2 },
      { label: "Information Technology", weight: 0.25 },
      { label: "Health Care", weight: 0.55 },
    ];
    const somme = (xs: { weight: number }[]) => xs.reduce((s, x) => s + x.weight, 0);
    expect(somme(translateBreakdown(bruts, canonicalSector))).toBeCloseTo(somme(bruts), 10);
  });

  it("rend une liste vide sur une entrée vide", () => {
    expect(translateBreakdown([], canonicalSector)).toEqual([]);
  });
});
