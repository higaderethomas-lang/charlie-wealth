import { describe, it, expect } from "vitest";
import { keepAllowed, ENUMS, LABELS } from "@/lib/screenerParams";
import { sanitizeParsedFilters } from "@/lib/claude";

// ─── Sécurité : filtres interpolés dans une expression PostgREST ─────────────
//
// exclude_sector, exclude_region et labels sont les SEULS filtres dont la valeur
// est interpolée dans une expression PostgREST `or=` plutôt que passée comme
// valeur de .in()/.eq() :
//
//   sector.is.null,sector.not.in.(${exclSectors.join(",")})
//   region_normalized.is.null,region_normalized.not.in.(${exclRegions.join(",")})
//   labels.cs.["${l}"]
//
// Le chemin LLM les filtrait depuis toujours. Le chemin HTTP direct
// (/api/funds?exclude_sector=…) ne filtrait rien : arr() découpait sur la virgule
// et le reste partait verbatim. Une valeur choisie y injectait ses propres
// conditions dans le groupe or= — neutralisation de filtre, ou oracle booléen sur
// des colonnes non exposées en lisant le nombre de résultats.
//
// Les deux chemins lisent désormais la même liste. Ce test verrouille les trois
// propriétés qui comptent : la liste est fermée, les métacaractères de la
// grammaire or= n'y survivent pas, et les deux chemins restent d'accord.

describe("keepAllowed — vocabulaire fermé des filtres", () => {
  it("laisse passer les valeurs légitimes, telles quelles et dans l'ordre", () => {
    expect(keepAllowed(["Technologie", "Santé"], ENUMS.sector)).toEqual([
      "Technologie",
      "Santé",
    ]);
    expect(keepAllowed(["usa", "china"], ENUMS.region)).toEqual(["usa", "china"]);
    expect(keepAllowed(["isr", "finansol"], LABELS)).toEqual(["isr", "finansol"]);
  });

  it("écarte toute valeur inconnue", () => {
    expect(keepAllowed(["Mars", "Technologie"], ENUMS.sector)).toEqual(["Technologie"]);
    expect(keepAllowed(["mars"], ENUMS.region)).toEqual([]);
    expect(keepAllowed(["greenwashing"], LABELS)).toEqual([]);
  });

  it("la casse et les espaces ne suffisent pas à passer (comparaison stricte)", () => {
    expect(keepAllowed(["technologie", " Technologie", "TECHNOLOGIE"], ENUMS.sector)).toEqual([]);
  });

  // Le cœur du correctif : aucune charge d'injection ne doit survivre au filtre.
  const CHARGES = [
    'isr"],data_completeness.gte.0,x.eq.',      // neutralise le groupe or=
    "Technologie),data_completeness.gte.0",     // sort du in(...)
    "usa),ter.lte.99,region_normalized.in.(",   // réécrit la clause
    "a,b",                                       // virgule = séparateur de conditions
    'x"]',                                       // ferme le littéral jsonb
    "*",
    "",
  ];

  it.each(CHARGES)("écarte la charge %j sur les trois filtres interpolés", (charge) => {
    expect(keepAllowed([charge], ENUMS.sector)).toEqual([]);
    expect(keepAllowed([charge], ENUMS.region)).toEqual([]);
    expect(keepAllowed([charge], LABELS)).toEqual([]);
  });

  it("aucune valeur du vocabulaire ne porte de métacaractère de la grammaire or=", () => {
    const toutes = [...Object.values(ENUMS).flat(), ...LABELS];
    for (const v of toutes) {
      expect(v, `valeur de vocabulaire dangereuse : ${v}`).not.toMatch(/[,()"[\]]/);
    }
  });
});

describe("les deux chemins d'écriture partagent le même vocabulaire", () => {
  it("le chemin LLM écarte ce que le chemin HTTP écarte", () => {
    const sortieLlm = sanitizeParsedFilters({
      exclude_sectors: ["Technologie", 'x"],ter.lte.99'],
      exclude_regions: ["usa", "mars"],
      labels: ["isr", "inventé"],
    });
    expect(sortieLlm.exclude_sectors).toEqual(["Technologie"]);
    expect(sortieLlm.exclude_regions).toEqual(["usa"]);
    expect(sortieLlm.labels).toEqual(["isr"]);

    // Et réciproquement : même entrée, même sortie, par le chemin HTTP.
    expect(keepAllowed(["Technologie", 'x"],ter.lte.99'], ENUMS.sector)).toEqual(["Technologie"]);
    expect(keepAllowed(["usa", "mars"], ENUMS.region)).toEqual(["usa"]);
    expect(keepAllowed(["isr", "inventé"], LABELS)).toEqual(["isr"]);
  });
});
