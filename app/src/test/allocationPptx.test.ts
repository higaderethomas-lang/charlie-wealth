// @vitest-environment node
import { describe, it, expect } from "vitest";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildAllocationDeck } from "@/lib/allocationPptx";
import { buildPresentation } from "@/lib/allocationRationale";
import type { AllocationResult, AllocationLine } from "@/lib/optimizer";

function line(over: Partial<AllocationLine> & { isin: string }): AllocationLine {
  return {
    name: over.isin, assetClass: "actions", category: "Actions Monde", weight: 10,
    sri: 4, sfdr: 8, ter: 0.01, expectedReturn: 0.08, volatility: 0.12, ...over,
  };
}

const RESULT: AllocationResult = {
  lines: [
    line({ isin: "LU1135865084", name: "Amundi S&P 500 UCITS ETF", category: "Actions USA", weight: 33.4, assetClass: "actions", sri: 5, sfdr: 6, ter: 0.0015 }),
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

describe("buildAllocationDeck", () => {
  it("génère un fichier PowerPoint valide (.pptx = ZIP, signature PK)", async () => {
    const presentation = buildPresentation(RESULT, {
      contractName: "Cardif Elite Lux",
      universeSize: 1400,
      asOfLabel: "Juillet 2026",
      advisorName: "Charlie Gestion Privée",
    });
    const pptx = buildAllocationDeck(presentation);
    const buf = (await pptx.write({ outputType: "nodebuffer" })) as Buffer;

    expect(buf.length).toBeGreaterThan(2000);
    // .pptx est une archive ZIP → commence par « PK\x03\x04 ».
    expect(buf[0]).toBe(0x50); // P
    expect(buf[1]).toBe(0x4b); // K

    if (process.env.DEMO) {
      const outDir = resolve(process.cwd(), "..", "..");
      writeFileSync(resolve(outDir, "Demo_Allocation_Charlie.pptx"), buf);
    }
  }, 30_000);

  it("gère les champs optionnels nuls sans planter", async () => {
    const presentation = buildPresentation(
      { ...RESULT, weightedSri: null, lines: RESULT.lines.map((l) => ({ ...l, sri: null, ter: null, category: null })) },
      { contractName: "X" },
    );
    const pptx = buildAllocationDeck(presentation);
    const buf = (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
    expect(buf[0]).toBe(0x50);
  }, 30_000);
});

// ─── Extras de l'atelier : toutes les sections optionnelles présentes ─────────

import JSZip from "jszip";
import type { PresentationExtras } from "@/lib/presentationExtras";

const EXTRAS: PresentationExtras = {
  exposure: {
    geo: [
      { label: "États-Unis", weight: 40 },
      { label: "France", weight: 35 },
      { label: "Autres", weight: 25 },
    ],
    sectors: [
      { label: "Technologie", weight: 30 },
      { label: "Industrie", weight: 25 },
      { label: "Autres", weight: 45 },
    ],
  },
  goals: [
    {
      label: "Retraite", targetEur: 100_000, years: 10, initialEur: 50_000,
      monthlyEur: 200, priorityLabel: "Vital", requiredReturn: 0.031, successProb: 0.82,
    },
    {
      label: "Études des enfants", targetEur: 60_000, years: 6, initialEur: 5_000,
      monthlyEur: 100, priorityLabel: "Important", requiredReturn: null, successProb: null,
    },
  ],
  correlation: {
    names: ["Amundi S&P 500 UCITS ETF", "AXA WF Euro Credit TR", "Hugau Moneterme"],
    matrix: [
      [1, 0.24, null],
      [0.24, 1, -0.05],
      [null, -0.05, 1],
    ],
  },
  projection: { amountEur: 100_000, monthlyEur: 500, spreadMonths: 10, horizonYears: 8, projectedEur: 145_000 },
  backtest: {
    periodLabel: "Juin 2021 à Juin 2026",
    benchmarkLabel: "MSCI World",
    curve: Array.from({ length: 60 }, (_, i) => ({
      d: `${2021 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}-01`,
      p: 100 + i * 0.8,
      b: 100 + i * 0.6,
    })),
    portfolio: { total_return: 0.48, annual_return: 0.081, volatility: 0.11, sharpe: 0.7, max_drawdown: -0.18 },
    benchmark: { total_return: 0.36, annual_return: 0.063, volatility: 0.13, sharpe: 0.5, max_drawdown: -0.22 },
  },
  effectiveHoldings: 3.4,
  avgTer: 0.009,
};

describe("buildAllocationDeck avec extras (sections de l'atelier)", () => {
  it("intègre répartitions, projets, corrélation et back-test, sans aucun tiret de ponctuation", async () => {
    const presentation = {
      ...buildPresentation(RESULT, {
        contractName: "Cardif Elite Lux",
        asOfLabel: "Juillet 2026",
        advisorName: "Charlie Gestion Privée",
      }),
      extras: EXTRAS,
    };
    const pptx = buildAllocationDeck(presentation);
    const buf = (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
    expect(buf[0]).toBe(0x50);

    // Textes de toutes les slides (balises <a:t>).
    const zip = await JSZip.loadAsync(buf);
    const slideNames = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
    const texts: string[] = [];
    for (const name of slideNames) {
      const xml = await zip.files[name].async("string");
      for (const m of xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)) texts.push(m[1]);
    }
    const all = texts.join("\n");

    // Les nouvelles sections sont là.
    expect(all).toContain("Répartition géographique");
    expect(all).toContain("Répartition sectorielle");
    expect(all).toContain("Retraite");
    expect(all).toContain("hors de portée");
    expect(all).toContain("MSCI World");
    expect(all).toContain("performances passées");

    // 🛑 AUCUN SOMMAIRE : une page de titres numérotés dont le seul contenu est la
    // liste des pages suivantes. Un deck de dix slides se feuillette ; annoncer son
    // ordre de lecture est du décoratif au sens du principe 1 de design.md.
    expect(all).not.toContain("Sommaire");

    // 🛑 LA MATRICE DE CORRÉLATION FIGURE AU DECK : des graphes et des données
    // montrées plutôt que des pages creuses. C'est elle qui justifie une
    // allocation à six lignes plutôt qu'à deux. Elle est présentée en grille
    // colorée, avec une phrase de lecture en note.
    expect(all).toContain("Corrélation des supports");
    expect(all).toContain("plus les deux supports évoluent ensemble");

    // « Historique » et non « Comportement passé » : un titre nomme, il ne
    // commente pas.
    expect(all).not.toContain("Comportement passé");
    expect(all).toContain("Historique");
    expect(all).not.toMatch(/\d\d · [A-ZÉ]/);
    // Aucun démarchage Charlie dans un deck remis au client final, y compris sur
    // les decks teintés à la marque d'un cabinet : pas de bandeau d'acquisition ni
    // de lien de rendez-vous. La garde ne cite pas un seul fournisseur d'agenda :
    // un test qui n'interdirait qu'un nom laisserait revenir le même bandeau sous
    // un autre.
    expect(all).not.toMatch(/calendly|calendar\.google|charliewealth\.fr\/rdv/i);
    expect(all).not.toContain("Envie d'en faire autant");
    // Le plan de versements complet est dit par le bandeau de projection :
    // capital étalé + mensualités. Séparateur de milliers laissé libre :
    // toLocaleString émet une espace fine insécable selon la version d'ICU.
    expect(all).toMatch(/investis sur 10 mois \+ 500 € par mois ≈ 145.000 € à 8 ans/);

    // Aucun tiret de ponctuation dans les textes : ni cadratin, ni demi-cadratin,
    // ni « - » isolé (les traits d'union de mots composés restent permis).
    expect(all).not.toMatch(/[—–]/);
    expect(all).not.toMatch(/(^|\s)-(\s|$)/m);

    if (process.env.DEMO) {
      const outDir = resolve(process.cwd(), "..", "..");
      writeFileSync(resolve(outDir, "Demo_Allocation_Charlie_Extras.pptx"), buf);
    }
  }, 30_000);
});

// ─── imageAspect : le logo ne se déforme plus ────────────────────────────────
// Régression : le logo carré du cabinet, forcé dans une boîte 1,2 × 0,62 avec
// un `sizing: contain` ignoré au rendu, sortait étiré sur la couverture.

import { imageAspect } from "@/lib/pptx/chrome";

describe("imageAspect", () => {
  // PNG 3 × 1 pixel, généré pour le test.
  const PNG_3x1 =
    "image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAABCAIAAACUgoPjAAAADklEQVR4nGPUsElgAAMABfwAxms8QDYAAAAASUVORK5CYII=";
  // PNG 1 × 1 (transparent).
  const PNG_1x1 =
    "image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

  it("lit le ratio réel d'un PNG (3 × 1 → 3, 1 × 1 → 1)", () => {
    expect(imageAspect(PNG_3x1)).toBeCloseTo(3, 6);
    expect(imageAspect(PNG_1x1)).toBeCloseTo(1, 6);
  });

  it("accepte le préfixe data: complet", () => {
    expect(imageAspect("data:" + PNG_3x1)).toBeCloseTo(3, 6);
  });

  it("rend un ratio neutre (1) sur une image illisible", () => {
    expect(imageAspect("image/png;base64,cGFzdW5laW1hZ2U=")).toBe(1);
    expect(imageAspect("n'importe quoi")).toBe(1);
  });
});

// ─── Graphisme de la charte : fond papier, serif, wordmark ───────────────────

describe("buildAllocationDeck — graphisme de la charte", () => {
  it("chaque slide porte le papier de la charte et les titres sont en Cambria", async () => {
    // Cambria, pas Didot : Didot n'existe que sur macOS, et un titre substitué
    // sur un poste Windows décale tout ce qui est dimensionné en dur autour de
    // lui (pastilles du sommaire, rangées de chiffres). Cambria est fournie
    // avec Office sur Windows ET Mac — mêmes largeurs partout.
    const presentation = buildPresentation(RESULT, { contractName: "Cardif Elite Lux" });
    const buf = (await buildAllocationDeck(presentation).write({ outputType: "nodebuffer" })) as Buffer;
    const zip = await JSZip.loadAsync(buf);
    const names = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
    for (const name of names) {
      const xml = await zip.files[name].async("string");
      const bg = xml.match(/<p:bg>([\s\S]*?)<\/p:bg>/);
      expect(bg, `${name} sans fond`).not.toBeNull();
      // Un aplat de la charte, jamais une image (un dégradé importé d'un modèle
      // externe pèse 1,3 Mo par deck).
      expect(bg![1], `${name} : fond en image`).not.toMatch(/<a:blip/);
      expect(bg![1].toUpperCase(), `${name} : fond hors charte`).toContain("F7F8F9");
    }
    const all = await slidesXml(buf);
    expect(all).toContain('typeface="Cambria"');
    expect(all).not.toContain('typeface="Didot"');
  }, 30_000);

  it("le wordmark du conseiller n'apparaît sur les slides de contenu que s'il est fourni", async () => {
    const avec = buildPresentation(RESULT, { contractName: "X", advisorName: "Charlie Gestion Privée" });
    const bufAvec = (await buildAllocationDeck(avec).write({ outputType: "nodebuffer" })) as Buffer;
    const zipAvec = await JSZip.loadAsync(bufAvec);
    const sommaireAvec = await zipAvec.files["ppt/slides/slide2.xml"].async("string");
    expect(sommaireAvec).toMatch(/i="1"/); // wordmark en italique

    const sans = buildPresentation(RESULT, { contractName: "X" });
    const bufSans = (await buildAllocationDeck(sans).write({ outputType: "nodebuffer" })) as Buffer;
    const zipSans = await JSZip.loadAsync(bufSans);
    const sommaireSans = await zipSans.files["ppt/slides/slide2.xml"].async("string");
    expect(sommaireSans).not.toMatch(/i="1"/);
  }, 30_000);
});

// ─── L'anneau d'allocation ne touche pas les chiffres clés ───────────────────
// Régression : cadre de 4,1″ posé à 1,77″ → bas à 5,87″, sous le filet des
// chiffres clés (5,62″). L'anneau venait toucher la ligne du bas de la slide.

describe("buildAllocationDeck — slide Allocation cible", () => {
  it("le cadre du donut s'arrête au-dessus de la rangée de chiffres (5,62 po)", async () => {
    const presentation = buildPresentation(RESULT, { contractName: "Cardif Elite Lux" });
    const buf = (await buildAllocationDeck(presentation).write({ outputType: "nodebuffer" })) as Buffer;
    const zip = await JSZip.loadAsync(buf);
    const names = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));

    let checked = false;
    for (const name of names) {
      const xml = await zip.files[name].async("string");
      // La slide cible est la seule à porter ce titre ET un graphique natif
      // (le sommaire cite aussi « Allocation cible », mais sans graphique).
      if (!xml.includes("Allocation cible") || !xml.includes("<p:graphicFrame>")) continue;
      const m = xml.match(/<p:graphicFrame>[\s\S]*?<a:off[^>]*y="(\d+)"[^>]*\/>\s*<a:ext[^>]*cy="(\d+)"/);
      expect(m).toBeTruthy();
      const EMU = 914400;
      const bottom = (Number(m![1]) + Number(m![2])) / EMU;
      expect(bottom).toBeLessThanOrEqual(5.62);
      checked = true;
    }
    expect(checked).toBe(true);
  }, 30_000);
});

// ─── Exclusions non vérifiables : le document remis au client le dit ─────────

describe("buildAllocationDeck — exclusions non vérifiables", () => {
  it("marque le support d'un astérisque et pose le renvoi en pied de slide", async () => {
    const presentation = buildPresentation(
      {
        ...RESULT,
        lines: RESULT.lines.map((l) =>
          l.isin === "LU1135865084" ? { ...l, exclusionsUnverified: true } : l,
        ),
      },
      { contractName: "Cardif Elite Lux" },
    );
    const buf = (await buildAllocationDeck(presentation).write({ outputType: "nodebuffer" })) as Buffer;
    const all = await slidesXml(buf);
    expect(all).toContain("Amundi S&amp;P 500 UCITS ETF *");
    expect(all).toContain("pas pu vérifier les exclusions demandées");
  }, 30_000);

  it("aucun renvoi quand aucune ligne n'est marquée", async () => {
    const presentation = buildPresentation(RESULT, { contractName: "Cardif Elite Lux" });
    const buf = (await buildAllocationDeck(presentation).write({ outputType: "nodebuffer" })) as Buffer;
    const all = await slidesXml(buf);
    expect(all).not.toContain("pas pu vérifier les exclusions");
  }, 30_000);
});

// ─── Marque du cabinet : le deck prend la couleur passée ──────────────────────

async function slidesXml(buf: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buf);
  const names = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
  const parts = await Promise.all(names.map((n) => zip.files[n].async("string")));
  return parts.join("\n");
}

describe("buildAllocationDeck — couleur de marque", () => {
  const pres = () => buildPresentation(RESULT, { contractName: "X", advisorName: "Cabinet" });

  it("teinte le deck à la couleur du cabinet quand un accent est fourni", async () => {
    const buf = (await buildAllocationDeck(pres(), undefined, "#2a5067").write({ outputType: "nodebuffer" })) as Buffer;
    expect((await slidesXml(buf)).toLowerCase()).toContain("2a5067");
  }, 30_000);

  it("garde le vert Charlie par défaut (sans marque)", async () => {
    const buf = (await buildAllocationDeck(pres()).write({ outputType: "nodebuffer" })) as Buffer;
    expect((await slidesXml(buf)).toLowerCase()).toContain("15715a");
  }, 30_000);

  it("ignore un accent invalide et retombe sur le défaut", async () => {
    const buf = (await buildAllocationDeck(pres(), undefined, "pas-une-couleur").write({ outputType: "nodebuffer" })) as Buffer;
    expect((await slidesXml(buf)).toLowerCase()).toContain("15715a");
  }, 30_000);
});

// ─── Aucune tuile « n.c. » dans une rangée de chiffres clés ───────────────────
// La synthèse ne pose pas trois tuiles quoi qu'il arrive : elle afficherait
// « n.c. » en pleine page devant un client. Dans une
// CELLULE de tableau, « n.c. » informe (la case existe, on ne sait pas) ; en
// chiffre clé, elle n'annonce qu'un trou. La règle vit dans `statRow`, donc
// elle vaut pour les quatre decks.

describe("buildAllocationDeck — chiffres clés inconnus", () => {
  const EXTRAS_VIDES: PresentationExtras = {
    exposure: null, goals: [], correlation: null, projection: null, backtest: null,
    effectiveHoldings: null, avgTer: null,
  };

  const avecExtras = (extras: PresentationExtras) => {
    const p = buildPresentation(RESULT, { contractName: "Cardif Elite Lux" });
    return { ...p, extras };
  };

  it("retire les tuiles inconnues au lieu d'imprimer « n.c. »", async () => {
    const buf = (await buildAllocationDeck(avecExtras(EXTRAS_VIDES)).write({ outputType: "nodebuffer" })) as Buffer;
    const xml = await slidesXml(buf);
    // Les intitulés disparaissent avec les tuiles : aucune trace de la rangée.
    expect(xml).not.toContain("FRAIS COURANTS MOYENS / AN");
    expect(xml).not.toContain("LIGNES EFFECTIVES");
  }, 30_000);

  it("garde les tuiles renseignées (le filtre ne vide pas la rangée)", async () => {
    const pres = avecExtras({ ...EXTRAS_VIDES, avgTer: 0.0085, effectiveHoldings: 3.4 });
    const xml = await slidesXml((await buildAllocationDeck(pres).write({ outputType: "nodebuffer" })) as Buffer);
    expect(xml).toContain("FRAIS COURANTS MOYENS / AN");
    expect(xml).toContain("LIGNES EFFECTIVES");
    // La projection, elle, reste inconnue : sa tuile ne doit pas s'imprimer.
    expect(xml).not.toContain("PROJECTION");
  }, 30_000);
});

// ─── Réglages de document du cabinet (« Mon cabinet » → Documents) ────────────

/** Nombre de slides du deck. */
async function slideCount(buf: Buffer): Promise<number> {
  const zip = await JSZip.loadAsync(buf);
  return Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).length;
}

const COMPLET = () => ({
  ...buildPresentation(RESULT, {
    contractName: "Cardif Elite Lux",
    asOfLabel: "Juillet 2026",
    advisorName: "Charlie Gestion Privée",
  }),
  extras: EXTRAS,
});

describe("buildAllocationDeck — réglages de document du cabinet", () => {
  it("sans réglage, le document est celui d'avant (mentions par défaut)", async () => {
    const buf = (await buildAllocationDeck(COMPLET()).write({ outputType: "nodebuffer" })) as Buffer;
    const xml = await slidesXml(buf);
    expect(xml).toContain("CONFIDENTIEL");
    expect(xml).toContain("Document confidentiel");
    expect(xml).toContain("Nous échangeons sur cette proposition");
  }, 30_000);

  it("chaque section retirée fait DISPARAÎTRE sa slide, elle ne la vide pas", async () => {
    const avant = await slideCount(
      (await buildAllocationDeck(COMPLET()).write({ outputType: "nodebuffer" })) as Buffer,
    );
    const buf = (await buildAllocationDeck({
      ...COMPLET(),
      doc: { hidden: ["projets", "exposition", "risque", "correlation", "historique", "roles"] },
    }).write({ outputType: "nodebuffer" })) as Buffer;
    expect(await slideCount(buf)).toBe(avant - 6);
    const xml = await slidesXml(buf);
    expect(xml).not.toContain("Corrélation des supports");
    expect(xml).not.toContain("Profil de risque");
    expect(xml).not.toContain("Rôle de chaque support");
    // Ce qui FAIT le document reste : couverture, allocation, supports.
    expect(xml).toContain("Allocation cible");
    expect(xml).toContain("Supports retenus");
  }, 30_000);

  it("retirer les étapes garde la page de clôture, qui porte les mentions", async () => {
    const buf = (await buildAllocationDeck({
      ...COMPLET(),
      doc: { hidden: ["etapes"] },
    }).write({ outputType: "nodebuffer" })) as Buffer;
    const xml = await slidesXml(buf);
    expect(xml).not.toContain("Prochaines étapes");
    expect(xml).not.toContain("Vous validez le dossier");
    expect(xml).toContain("Mentions");
    expect(xml).toContain("Les performances passées ne préjugent pas");
  }, 30_000);

  it("une mention vidée est retirée du document, pas remplacée par le défaut", async () => {
    const buf = (await buildAllocationDeck({
      ...COMPLET(),
      doc: { confidential: "", footerNote: "" },
    }).write({ outputType: "nodebuffer" })) as Buffer;
    const xml = await slidesXml(buf);
    expect(xml).not.toContain("CONFIDENTIEL");
    expect(xml).not.toContain("Document confidentiel");
  }, 30_000);

  it("porte les étapes, les coordonnées et les mentions légales du cabinet", async () => {
    const buf = (await buildAllocationDeck({
      ...COMPLET(),
      doc: {
        confidential: "USAGE INTERNE",
        footerNote: "Cabinet Dupont",
        nextSteps: ["On se revoit sous quinze jours", "Vous signez le bulletin"],
        contactLines: ["Camille Dupont, Conseiller", "01 23 45 67 89"],
        legalLine: "Cabinet Dupont · CIF · ORIAS n° 12345678",
      },
    }).write({ outputType: "nodebuffer" })) as Buffer;
    const xml = await slidesXml(buf);
    expect(xml).toContain("USAGE INTERNE");
    expect(xml).toContain("Cabinet Dupont");
    expect(xml).toContain("On se revoit sous quinze jours");
    expect(xml).not.toContain("Vous validez le dossier");
    expect(xml).toContain("Votre conseiller");
    expect(xml).toContain("ORIAS n° 12345678");
  }, 30_000);

  it("les mentions ajoutées par le cabinet sortent dans le document", async () => {
    const pres = COMPLET();
    const buf = (await buildAllocationDeck({
      ...pres,
      disclaimers: [...pres.disclaimers, "Le conseil fait l'objet d'une lettre de mission."],
    }).write({ outputType: "nodebuffer" })) as Buffer;
    const xml = await slidesXml(buf);
    expect(xml).toContain("lettre de mission");
    // Les quatre mentions réglementaires restent en place.
    expect(xml).toContain("Les performances passées ne préjugent pas");
    expect(xml).toContain("MIF II");
  }, 30_000);
});

describe("buildAllocationDeck — supports retenus, poche par poche", () => {
  it("range les supports par classe d'actifs, dans l'ordre de l'allocation cible", async () => {
    const buf = (await buildAllocationDeck(
      buildPresentation(RESULT, { contractName: "X" }),
    ).write({ outputType: "nodebuffer" })) as Buffer;
    const zip = await JSZip.loadAsync(buf);
    const names = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
    const slides = await Promise.all(names.map((n) => zip.files[n].async("string")));
    const supports = slides.find((x) => x.includes("Supports retenus"));
    expect(supports).toBeTruthy();
    // La colonne dit la classe des graphes, pas la catégorie brute du référentiel.
    expect(supports).toContain("CLASSE D&apos;ACTIFS");
    expect(supports).not.toContain("CATÉGORIE");
    expect(supports).not.toContain("Oblig. Crédit");
    // Les deux supports actions se suivent, avant la poche obligataire, alors
    // qu'ils encadrent celle-ci dans l'ordre brut des lignes.
    const pos = (s: string) => supports!.indexOf(s);
    expect(pos("Amundi S&amp;P 500")).toBeLessThan(pos("Groupama Global Disruption"));
    expect(pos("Groupama Global Disruption")).toBeLessThan(pos("AXA WF Euro Credit TR"));
    expect(pos("AXA WF Euro Credit TR")).toBeLessThan(pos("Hugau Moneterme"));
    // La classe n'est écrite qu'une fois, en tête de sa poche.
    expect(supports!.split(">Actions<").length - 1).toBe(1);
  }, 30_000);
});
