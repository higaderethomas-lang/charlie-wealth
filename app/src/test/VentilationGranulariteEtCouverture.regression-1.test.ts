import { describe, it, expect } from "vitest";
import {
  unifyGeoRows, topSlices, canonicalSector, weightedExposure,
  OTHER_LABEL, type ExpoRow,
} from "@/lib/lookthrough";
import { aggregateExposure } from "@/lib/presentationExtras";
import { sliceColors } from "@/lib/pptx/theme";

// Trois défauts d'une même carte « Répartition géographique / sectorielle »,
// sur /portefeuille/resultat et sur la page résultat
// de l'analyse de portefeuille.

describe("Une seule granularité géographique par camembert", () => {
  // La source ventile un fonds à UN niveau, mais pas le même d'un fonds à l'autre.
  // Agrégés tels quels, un pays et la région qui le contient se retrouvaient côte
  // à côte dans la même légende : « États-Unis 46,8 % » ET « Amériques 3,8 % ».
  it("🛑 un pays et sa super-région ne cohabitent plus dans la même légende", () => {
    const rows: ExpoRow[] = [
      { isin: "A", key: "US", label: "United States", weight: 0.8 },
      { isin: "A", key: "EU", label: "Europe Developed", weight: 0.2 },
      { isin: "B", key: "AMERICAS", label: "Americas", weight: 0.6 },
      { isin: "B", key: "GREATER EUROPE", label: "Greater Europe", weight: 0.4 },
    ];
    const out = weightedExposure(unifyGeoRows(rows), { A: 0.5, B: 0.5 });
    // « Americas » ne se subdivise pas : tout le panier redescend au continent,
    // et les États-Unis s'y fondent au lieu de concurrencer leur propre région.
    expect(out.map((e) => e.label).sort()).toEqual(["Amériques", "Europe"]);
    expect(out.find((e) => e.label === "Amériques")!.weight).toBe(70);
    expect(out.find((e) => e.label === "Europe")!.weight).toBe(30);
  });

  it("garde le niveau le plus FIN quand toutes les lignes savent l'exprimer", () => {
    const rows: ExpoRow[] = [
      { isin: "A", key: "US", label: "United States", weight: 0.7 },
      { isin: "A", key: "JP", label: "Japon", weight: 0.3 },
    ];
    expect(weightedExposure(unifyGeoRows(rows), { A: 1 })).toEqual([
      { label: "États-Unis", weight: 70 },
      { label: "Japon", weight: 30 },
    ]);
  });

  it("descend au niveau des grandes régions quand un fonds n'a que celui-là", () => {
    const rows: ExpoRow[] = [
      { isin: "A", key: "US", label: "United States", weight: 1 },
      { isin: "B", key: "EU", label: "Europe Developed", weight: 1 },
    ];
    const out = weightedExposure(unifyGeoRows(rows), { A: 0.5, B: 0.5 });
    expect(out.map((e) => e.label).sort()).toEqual(["Amérique du Nord", "Europe développée"]);
  });

  it("« Monde » et « Liquidités » ne rabattent pas tout le camembert", () => {
    // Elles ne se subdivisent ni ne se remontent : les laisser peser sur le choix
    // du niveau ferait perdre le détail pays pour 2 % de liquidités.
    const rows: ExpoRow[] = [
      { isin: "A", key: "US", label: "United States", weight: 0.9 },
      { isin: "A", key: "CASH", label: "Cash", weight: 0.1 },
    ];
    expect(weightedExposure(unifyGeoRows(rows), { A: 1 })).toEqual([
      { label: "États-Unis", weight: 90 },
      { label: "Liquidités", weight: 10 },
    ]);
  });

  it("une part nulle ne décide pas du niveau", () => {
    const rows: ExpoRow[] = [
      { isin: "A", key: "US", label: "United States", weight: 0.6 },
      { isin: "A", key: "FR", label: "France", weight: 0.4 },
      { isin: "A", key: "AMERICAS", label: "Americas", weight: 0 },
    ];
    const out = weightedExposure(unifyGeoRows(rows), { A: 1 });
    expect(out.map((e) => e.label)).toEqual(["États-Unis", "France"]);
  });
});

describe("Un seul reliquat, en français", () => {
  it("🛑 « Other » et « Autre » ne sortent plus comme des secteurs", () => {
    expect(canonicalSector("Other")).toBe(OTHER_LABEL);
    expect(canonicalSector("Autre")).toBe(OTHER_LABEL);
    expect(canonicalSector("n/a")).toBe(OTHER_LABEL);
    // Un vrai secteur ne se rabat pas.
    expect(canonicalSector("Technology")).toBe("Technologie");
  });

  it("🛑 le reliquat de la source rejoint celui de la troncature", () => {
    // Sinon la légende porte deux parts grises du même nom, et le reliquat de la
    // source occupe une des cinq places réservées aux secteurs qui disent quelque chose.
    const expo = [
      { label: "Technologie", weight: 30 },
      { label: OTHER_LABEL, weight: 20 },
      { label: "Santé", weight: 15 },
      { label: "Industrie", weight: 12 },
      { label: "Énergie", weight: 10 },
      { label: "Immobilier", weight: 8 },
      { label: "Matériaux", weight: 5 },
    ];
    const out = topSlices(expo, 5);
    expect(out.filter((e) => e.label === OTHER_LABEL)).toHaveLength(1);
    expect(out.map((e) => e.label)).toEqual([
      "Technologie", "Santé", "Industrie", "Énergie", "Immobilier", OTHER_LABEL,
    ]);
    // 20 (source) + 5 (traîne tronquée)
    expect(out.at(-1)!.weight).toBe(25);
    expect(out.reduce((s, e) => s + e.weight, 0)).toBe(100);
  });
});

describe("Couverture partielle : on renormalise, ou on ne montre pas", () => {
  // 🛑 CE QUI EST TRANCHÉ, ET QUI NE SE REDÉCOUVRE PAS TOUT SEUL.
  //
  // Six parts totalisant 89,2 % tracées sur un cercle FERMÉ affirment décrire un
  // tout. Ajouter une part « Non ventilé » pour fermer l'anneau serait juste
  // arithmétiquement, mais design.md §7 dit « ne jamais exposer la complétude/COUVERTURE des données en UI
  // (décision ferme) : on enrichit ou on masque côté backend ». Une part nommée
  // d'après ce qui manque est une exposition de couverture, si exacte soit-elle.
  // La règle retenue est binaire : « masquer sous un seuil (conforme à la
  // charte) ».
  //
  // Donc, et c'est ce que ces tests figent :
  //   - au-dessus du seuil, les parts se renormalisent sur ce qui est CONNU et
  //     somment à 100 % : l'anneau est complet parce qu'il ne prétend décrire
  //     que la partie ventilée, pas parce qu'on a bouché le trou ;
  //   - en dessous, PortfolioExposure ne trace rien du tout ;
  //   - aucune part, aucun ratio, aucun avertissement ne nomme jamais le manque.
  //
  // Ne pas « corriger » ces tests en réintroduisant une part de reliquat : ce
  // serait contrevenir à design.md §7.

  it("🛑 la ventilation partielle d'un fonds se renormalise, sans part de reliquat", () => {
    // Cas mesuré : la géo de IE0002XZSHO1 ne somme qu'à 78,5 %.
    const rows = {
      geo: [
        { isin: "A", key: "US", label: "États-Unis", weight: 0.695 },
        { isin: "A", key: "JP", label: "Japon", weight: 0.055 },
        { isin: "A", key: "CA", label: "Canada", weight: 0.035 },
      ],
      sectors: [] as ExpoRow[],
    };
    const out = aggregateExposure(rows, [{ isin: "A", weight: 100 }]);
    expect(Math.round(out.geo.reduce((s, e) => s + e.weight, 0))).toBe(100);
    expect(out.geo.map((e) => e.label)).toEqual(["États-Unis", "Japon", "Canada"]);
    // 0,695 / 0,785 : la part rapportée à ce qui est ventilé, pas à l'encours.
    expect(out.geo[0].weight).toBeCloseTo(88.5, 1);
  });

  it("🛑 aucune part ne porte jamais un nom de manque", () => {
    const rows = {
      geo: [{ isin: "A", key: "FR", label: "France", weight: 1 }],
      sectors: [] as ExpoRow[],
    };
    // B est la moitié du portefeuille et n'a aucune géo. La carte reste sur ce
    // qu'elle connaît ; c'est le seuil de couverture, en amont, qui juge si elle
    // a le droit d'être tracée.
    const out = aggregateExposure(rows, [{ isin: "A", weight: 50 }, { isin: "B", weight: 50 }]);
    expect(out.geo).toEqual([{ label: "France", weight: 100 }]);
    const labels = [...out.geo, ...out.sectors].map((e) => e.label);
    expect(labels.some((l) => /non ventil|couvert|manquant|inconnu/i.test(l))).toBe(false);
  });

  it("une couverture complète somme aussi à 100 %", () => {
    const rows = {
      geo: [
        { isin: "A", key: "FR", label: "France", weight: 0.6 },
        { isin: "A", key: "DE", label: "Allemagne", weight: 0.4 },
      ],
      sectors: [] as ExpoRow[],
    };
    const out = aggregateExposure(rows, [{ isin: "A", weight: 100 }]);
    expect(out.geo).toEqual([
      { label: "France", weight: 60 },
      { label: "Allemagne", weight: 40 },
    ]);
  });

  it("le reliquat du deck reste neutre, et lui seul", () => {
    // « Autres » sort de l'échelle d'accent (`ramp()` fonce avec la taille : le
    // reliquat y prendrait la teinte la plus soutenue de la page). Les vraies
    // zones, elles, gardent chacune la leur.
    const couleurs = sliceColors(["Europe développée", "Amérique du Nord", OTHER_LABEL]);
    expect(couleurs[0]).not.toBe(couleurs[2]);
    expect(couleurs[1]).not.toBe(couleurs[2]);
    expect(couleurs[0]).not.toBe(couleurs[1]);
  });
});
