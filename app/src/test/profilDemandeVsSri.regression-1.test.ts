import { describe, it, expect } from "vitest";
import { paramsFromQuery } from "../lib/allocationService";
import { buildPresentation, profileFromSri, PROFILS_MIF } from "../lib/allocationRationale";
import type { AllocationResult } from "../lib/optimizer";

// Le résultat annonce le profil que le CGP a demandé, et n'en change pas dès qu'on
// touche un curseur.
//
// Le piège : une présentation servie par l'API construite SANS le profil choisi se
// replie sur `profileFromSri`, dont les seuils sont ceux des CENTRES de bande
// (Équilibré = 3,5–4,5) et non ceux des bandes du formulaire (Équilibré = SRI 3–5).
// Une allocation « Équilibré » posée à SRI 3,2, au milieu de sa propre bande,
// reviendrait étiquetée « Modéré », puis basculerait sur « Équilibré » au premier
// curseur bougé (la reconstruction côté client passe bien le profil demandé).

/** Résultat d'optimisation minimal, calé sur le SRI qui déclenchait le bug. */
function resultatAuSri(sri: number): AllocationResult {
  return {
    lines: [
      { isin: "IE00BKX55T58", name: "Vanguard FTSE Developed World", weight: 0.6, assetClass: "actions", sri: 4, ter: 0.001, expectedReturn: 0.07, volatility: 0.14 },
      { isin: "IE00B3F81R35", name: "iShares Core € Corp Bond", weight: 0.4, assetClass: "obligations", sri: 2, ter: 0.002, expectedReturn: 0.03, volatility: 0.05 },
    ],
    classWeights: { actions: 60, obligations: 40 },
    expectedReturn: 0.047,
    volatility: 0.065,
    weightedSri: sri,
    weightedTer: 0.0014,
  } as unknown as AllocationResult;
}

describe("profil annoncé au résultat du portefeuille", () => {
  const SRI_DANS_LA_BANDE_EQUILIBRE = 3.2;

  it("garde le profil DEMANDÉ quand il est fourni, même si le SRI le classerait ailleurs", () => {
    // Le repli aurait dit « Modéré » : c'est bien ce qu'on ne veut plus.
    expect(profileFromSri(SRI_DANS_LA_BANDE_EQUILIBRE)).toBe("Modéré");

    const pres = buildPresentation(resultatAuSri(SRI_DANS_LA_BANDE_EQUILIBRE), {
      contractName: "Univers libre",
      universeSize: 120,
      profileLabel: "Équilibré",
    });
    expect(pres.headline.profileLabel).toBe("Équilibré");
    expect(pres.objectives.join(" ")).toContain("Équilibré");
    expect(pres.objectives.join(" ")).not.toContain("Modéré");
  });

  it("retombe sur le SRI quand aucun profil n'a été déclaré", () => {
    const pres = buildPresentation(resultatAuSri(SRI_DANS_LA_BANDE_EQUILIBRE), {
      contractName: "Univers libre",
      universeSize: 120,
    });
    expect(pres.headline.profileLabel).toBe("Modéré");
  });

  it("transporte le profil demandé de la query jusqu'aux paramètres du service", () => {
    const p = paramsFromQuery(new URLSearchParams("profile=%C3%89quilibr%C3%A9"));
    expect("error" in p).toBe(false);
    if ("error" in p) return;
    expect(p.profileLabel).toBe("Équilibré");
  });

  it("refuse un libellé libre venu de l'URL plutôt que de l'imprimer en tête du rapport", () => {
    for (const injecte of ["Ultra-agressif", "<script>", "prudent", ""]) {
      const p = paramsFromQuery(new URLSearchParams(`profile=${encodeURIComponent(injecte)}`));
      if ("error" in p) continue;
      expect(p.profileLabel).toBeNull();
    }
  });

  it("les cinq profils du formulaire sont tous acceptés", () => {
    for (const profil of PROFILS_MIF) {
      const p = paramsFromQuery(new URLSearchParams(`profile=${encodeURIComponent(profil)}`));
      if ("error" in p) throw new Error(`profil refusé : ${profil}`);
      expect(p.profileLabel).toBe(profil);
    }
  });
});
