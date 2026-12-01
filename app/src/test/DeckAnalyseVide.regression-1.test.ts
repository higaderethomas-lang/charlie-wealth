// @vitest-environment node
import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import { buildAllocationDeck } from "@/lib/allocationPptx";
import type { AllocationPresentation } from "@/lib/allocationRationale";

// Régression : le deck « Analyser un portefeuille » doit être exploitable, et non
// sortir avec une couverture SANS TITRE, « ~0 % » en performance cible et en volatilité,
// « Supports retenus » réduit à ses en-têtes de colonnes, « Rôle de chaque
// support » vide, et le tout annoncé « PROPOSITION D'INVESTISSEMENT ».
//
// LE PIÈGE. Une présentation d'analyse avec `title: ""`, `table: []`,
// `perFundRationale: []`, `expectedReturnPct: 0`, `volatilityPct: 0` suffit aux
// composants d'ÉCRAN, qui n'utilisent aucun de ces champs, mais pas à l'export
// PowerPoint. Un `as never` à l'appel ferait taire l'incompatibilité de type.

/** Une présentation d'ANALYSE : portefeuille détenu, donc aucun chiffre d'optimiseur. */
const ANALYSE: AllocationPresentation = {
  title: "Portefeuille analysé",
  subtitle: "2 supports · 100 000 €",
  advisor: null,
  asOf: null,
  headline: {
    supports: 2, weightedSri: 4, expectedReturnPct: 0, volatilityPct: 0,
    maxDrawdownPct: null, profileLabel: "Équilibré",
  },
  objectives: [],
  classBreakdown: [
    { label: "Actions", assetClass: "actions", weight: 60, role: "Performance à long terme" },
    { label: "Obligations", assetClass: "obligations", weight: 40, role: "Portage" },
  ],
  table: [
    { isin: "IE00BKX55T58", name: "Vanguard FTSE Developed World", assetClass: "actions",
      weight: 60, sri: 4, sfdr: 6, ter: 0.0012, expectedReturn: 0, volatility: 0 },
    { isin: "LU0113257694", name: "Schroder Euro Corporate Bond", assetClass: "obligations",
      weight: 40, sri: 3, sfdr: 8, ter: 0.0092, expectedReturn: 0, volatility: 0 },
  ],
  perFundRationale: [
    { isin: "IE00BKX55T58", name: "Vanguard FTSE Developed World", text: "Performance à long terme" },
    { isin: "LU0113257694", name: "Schroder Euro Corporate Bond", text: "Portage, volatilité contenue" },
  ],
  riskProfile: {
    sriDistribution: [{ sri: 3, weight: 40 }, { sri: 4, weight: 60 }],
    weightedSri: 4, profileLabel: "Équilibré",
    sfdrDistribution: [{ article: 6, weight: 60, funds: 1 }, { article: 8, weight: 40, funds: 1 }],
  },
  convictions: [],
  disclaimers: ["Les performances passées ne préjugent pas des performances futures."],
};

/** L'eyebrow d'une proposition, tel qu'il est ÉCRIT dans le XML rendu. */
const EYEBROW_PROPOSITION = "PROPOSITION D&apos;INVESTISSEMENT";

async function xml(p: AllocationPresentation): Promise<string> {
  const buf = (await buildAllocationDeck(p).write({ outputType: "nodebuffer" })) as Buffer;
  const zip = await JSZip.loadAsync(buf);
  const noms = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
  const parts = await Promise.all(noms.map((n) => zip.files[n].async("string")));
  return parts.join("\n");
}

describe("deck d'analyse", () => {
  it("porte un titre, et pas une couverture muette", async () => {
    const s = await xml(ANALYSE);
    expect(s).toContain("Portefeuille analysé");
  });

  it("liste les supports au lieu de n'afficher que ses en-têtes", async () => {
    const s = await xml(ANALYSE);
    // C'est le cœur du document : sans ces lignes, la slide n'a que « FONDS ISIN
    // CATÉGORIE POIDS SFDR » et du blanc.
    expect(s).toContain("IE00BKX55T58");
    expect(s).toContain("LU0113257694");
  });

  it("donne un rôle à chaque support", async () => {
    const s = await xml(ANALYSE);
    expect(s).toContain("Performance à long terme");
  });

  it("ne s'annonce pas comme une proposition, et n'invente aucun chiffre d'optimiseur", async () => {
    const s = await xml(ANALYSE);
    expect(s).toContain("ANALYSE DE PORTEFEUILLE");
    // 🛑 L'apostrophe est échappée en XML (`&apos;`) : chercher la chaîne telle
    // qu'on l'écrit en français ne trouve JAMAIS rien, et l'assertion négative
    // passerait pour la mauvaise raison. Vérifié sur le XML rendu.
    expect(s).not.toContain(EYEBROW_PROPOSITION);
    // « ~0 % » en perf cible : le chiffre d'un optimiseur qui n'a pas tourné.
    // 🛑 EN CAPITALES : `coverSlide` passe les intitulés à `toUpperCase()`.
    // Les chercher tels qu'on les écrit ne trouve jamais rien, et l'assertion
    // négative passerait pour la mauvaise raison.
    expect(s).not.toContain("PERF. CIBLE / AN");
    expect(s).not.toContain("VOLATILITÉ ATTENDUE");
  });

  it("garde ces chiffres pour une VRAIE proposition", async () => {
    const s = await xml({
      ...ANALYSE,
      headline: { ...ANALYSE.headline, expectedReturnPct: 7.2, volatilityPct: 8.9 },
    });
    expect(s).toContain(EYEBROW_PROPOSITION);
    expect(s).toContain("PERF. CIBLE / AN");
  });
});
