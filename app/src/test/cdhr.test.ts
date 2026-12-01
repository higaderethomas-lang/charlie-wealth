// Contribution différentielle sur les hauts revenus (art. 224 CGI).
//
// Elle ne s'AJOUTE pas à l'impôt : elle comble l'écart jusqu'à un plancher de
// 20 % du revenu de référence. C'est ce qui la rend invisible — un foyer bien
// imposé au barème ne la paie pas, un foyer aux revenus mobiliers la paie plein.
// Le point le plus délicat est le raccord du lissage : ces tests le vérifient
// des deux côtés de la borne.

import { describe, it, expect } from "vitest";
import {
  computeCdhr,
  CDHR_SEUIL_SEUL,
  CDHR_SEUIL_COUPLE,
  CDHR_PLAFOND_LISSAGE_SEUL,
  CDHR_PLAFOND_LISSAGE_COUPLE,
  CDHR_TAUX_MINIMUM,
  CDHR_PENTE_LISSAGE,
  CDHR_MAJORATION_COUPLE,
  CDHR_MAJORATION_PERSONNE_A_CHARGE,
} from "@/lib/simulateurs/fiscal";
import { SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";
import { withDefaults } from "@/lib/simulateurs/types";

const def = SIMULATEUR_BY_ID["impot-revenu"];
const nu = { impotRevenu: 0, cehr: 0 };

describe("CDHR — champ d'application", () => {
  it("rien n'est dû sous le seuil", () => {
    expect(computeCdhr({ rfr: 250_000, situation: "seul", ...nu }).contribution).toBe(0);
    expect(computeCdhr({ rfr: 499_000, situation: "couple", ...nu }).contribution).toBe(0);
  });

  it("les seuils d'un couple sont le double", () => {
    expect(CDHR_SEUIL_COUPLE).toBe(CDHR_SEUIL_SEUL * 2);
    expect(CDHR_PLAFOND_LISSAGE_COUPLE).toBe(CDHR_PLAFOND_LISSAGE_SEUL * 2);
  });
});

describe("CDHR — le raccord du lissage", () => {
  it("🛑 les deux formules coïncident EXACTEMENT à la borne haute", () => {
    // C'est ce raccord qui supprime l'effet de seuil : 82,5 % × 80 000 = 66 000,
    // soit 20 % × 330 000. Une pente fausse produirait une marche à cet endroit.
    const cible = (CDHR_PLAFOND_LISSAGE_SEUL - CDHR_SEUIL_SEUL) * CDHR_PENTE_LISSAGE;
    expect(cible).toBeCloseTo(CDHR_PLAFOND_LISSAGE_SEUL * CDHR_TAUX_MINIMUM, 6);
    // Et pour un couple.
    expect((CDHR_PLAFOND_LISSAGE_COUPLE - CDHR_SEUIL_COUPLE) * CDHR_PENTE_LISSAGE)
      .toBeCloseTo(CDHR_PLAFOND_LISSAGE_COUPLE * CDHR_TAUX_MINIMUM, 6);
  });

  it("la cible est CONTINUE de part et d'autre de la borne", () => {
    // À la borne exacte, les deux formules donnent le même montant : il n'y a
    // pas de marche. De part et d'autre, l'écart reste borné par la pente la
    // plus raide (82,5 %), soit moins de 1,65 € pour 2 € de revenu — un saut
    // de seuil, lui, se compterait en milliers.
    const borne = computeCdhr({ rfr: CDHR_PLAFOND_LISSAGE_SEUL, situation: "seul", ...nu }).cible;
    expect(borne).toBeCloseTo(CDHR_PLAFOND_LISSAGE_SEUL * CDHR_TAUX_MINIMUM, 6);
    const avant = computeCdhr({ rfr: 329_999, situation: "seul", ...nu }).cible;
    const apres = computeCdhr({ rfr: 330_001, situation: "seul", ...nu }).cible;
    expect(Math.abs(apres - avant)).toBeLessThan(2 * CDHR_PENTE_LISSAGE);
  });

  it("dans la zone, la cible suit la pente de 82,5 %", () => {
    const r = computeCdhr({ rfr: 280_000, situation: "seul", ...nu });
    expect(r.dansLeLissage).toBe(true);
    expect(r.cible).toBeCloseTo(30_000 * CDHR_PENTE_LISSAGE, 6); // 24 750 €
  });

  it("au-delà, la cible vaut 20 % du revenu de référence", () => {
    const r = computeCdhr({ rfr: 600_000, situation: "seul", ...nu });
    expect(r.dansLeLissage).toBe(false);
    expect(r.cible).toBeCloseTo(120_000, 6);
  });

  it("juste au-dessus du seuil, la contribution reste quasi nulle", () => {
    // C'est tout l'objet du lissage : pas de marche à 250 001 €.
    const r = computeCdhr({ rfr: 250_500, situation: "seul", ...nu });
    expect(r.cible).toBeLessThan(500);
  });
});

describe("CDHR — elle COMBLE un écart, elle ne s'ajoute pas", () => {
  it("🛑 un foyer déjà imposé au-dessus du plancher ne la paie pas", () => {
    // Célibataire à 600 000 € de RFR, cible 120 000 €, déjà 150 000 € payés.
    const r = computeCdhr({ rfr: 600_000, situation: "seul", impotRevenu: 145_000, cehr: 5_000 });
    expect(r.contribution).toBe(0);
  });

  it("un foyer aux revenus mobiliers la paie plein", () => {
    // Mêmes 600 000 €, mais tout au prélèvement forfaitaire : 12,8 % seulement.
    const r = computeCdhr({
      rfr: 600_000, situation: "seul", impotRevenu: 0, cehr: 14_000,
      prelevementsLiberatoires: 76_800,
    });
    expect(r.contribution).toBeCloseTo(120_000 - 14_000 - 76_800, 6);
  });

  it("l'exemple du BOFiP : 280 000 €, cible 24 750 €, imposition supérieure", () => {
    const r = computeCdhr({
      rfr: 280_000, situation: "seul", impotRevenu: 31_200, cehr: 900,
    });
    expect(r.cible).toBeCloseTo(24_750, 6);
    // L'imposition dépasse la cible : rien n'est dû.
    expect(r.contribution).toBe(0);
  });

  it("les majorations forfaitaires réduisent la contribution", () => {
    const sans = computeCdhr({ rfr: 700_000, situation: "seul", impotRevenu: 50_000, cehr: 0 });
    const couple = computeCdhr({ rfr: 700_000, situation: "couple", impotRevenu: 50_000, cehr: 0 });
    // Un couple bénéficie de 12 500 € de majoration, et d'un seuil plus élevé.
    expect(couple.impositionRetenue - sans.impositionRetenue).toBeCloseTo(CDHR_MAJORATION_COUPLE, 6);
  });

  it("chaque personne à charge ajoute 1 500 € à l'imposition retenue", () => {
    const sans = computeCdhr({ rfr: 700_000, situation: "seul", impotRevenu: 50_000, cehr: 0 });
    const avec = computeCdhr({
      rfr: 700_000, situation: "seul", impotRevenu: 50_000, cehr: 0, personnesACharge: 2,
    });
    expect(avec.impositionRetenue - sans.impositionRetenue)
      .toBeCloseTo(2 * CDHR_MAJORATION_PERSONNE_A_CHARGE, 6);
    expect(avec.contribution).toBeLessThan(sans.contribution);
  });
});

describe("impot-revenu — restitution de la CDHR", () => {
  it("l'annonce dans le total quand elle est due", () => {
    // Revenus surtout mobiliers : le barème seul ne suffit pas au plancher.
    const r = def.compute(withDefaults(def, {
      revenu_net_imposable: 40_000,
      autres_revenus_rfr: 600_000,
      situation: "seul",
      enfants: 0,
    }));
    expect(r.kpis[0].label).toContain("CDHR");
    expect(r.kpis.some((k) => k.label === "Dont contribution différentielle")).toBe(true);
    expect(r.tables?.some((t) => t.title?.includes("plancher de 20 %"))).toBe(true);
    expect(r.refs).toContain("Art. 224 CGI");
  });

  it("dit qu'elle n'est pas due quand l'impôt atteint déjà le plancher", () => {
    const r = def.compute(withDefaults(def, {
      revenu_net_imposable: 700_000,
      autres_revenus_rfr: 0,
      situation: "seul",
      enfants: 0,
    }));
    const diag = r.diagnostics!.find((d) => d.label.includes("atteint déjà le plancher"));
    expect(diag).toBeDefined();
    expect(diag!.tone).toBe("ok");
  });

  it("n'en parle pas du tout sous les seuils", () => {
    const r = def.compute(withDefaults(def, {
      revenu_net_imposable: 60_000, autres_revenus_rfr: 0, situation: "seul", enfants: 0,
    }));
    expect(r.diagnostics!.some((d) => d.label.includes("différentielle"))).toBe(false);
    expect(r.kpis.some((k) => k.label.includes("différentielle"))).toBe(false);
  });

  it("aucun KPI illisible sur toute la plage de revenus", () => {
    for (const revenu of [0, 100_000, 5_000_000]) {
      for (const autres of [0, 2_000_000]) {
        const r = def.compute(withDefaults(def, {
          revenu_net_imposable: revenu, autres_revenus_rfr: autres,
          situation: "couple", enfants: 2,
        }));
        for (const k of r.kpis) expect(k.value).not.toMatch(/NaN|Infinity|undefined/);
      }
    }
  });
});
