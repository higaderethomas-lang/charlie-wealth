import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { optimizeAllocation, selectFunds, DEFAULT_CONSTRAINTS, type FundInput } from "@/lib/optimizer";

// Un dossier « Offensif », bande annoncée 5-7, ne doit pas sortir sous la bande
// faute de supports en SRI 6-7 dans le panier.
//
// LE PIÈGE : si `selectFunds` ne lisait pas le SRI, la contrainte de plancher ne
// serait construite qu'APRÈS la sélection et ne pourrait que repondérer un panier
// déjà choisi. Or `selectionScore` est dominé par le Sharpe : un fonds SRI 6-7 porte
// plus de volatilité pour sa performance et sort toujours derrière un SRI 4. Aucune
// repondération ne rattrape un panier sans rien d'assez dynamique : le plancher
// serait inatteignable par construction, et le moteur accuserait à tort l'univers.
//
// D'où : le plancher est une demande STRUCTURELLE traitée à la
// sélection, comme la couverture géographique — bonus de score tant que le
// panier ne peut pas le tenir (`SRI_FLOOR_BONUS`).

const zeroCorr = () => 0;

const f = (o: Partial<FundInput> & { isin: string }): FundInput => ({
  name: o.isin, assetClass: "actions", expectedReturn: 0.06, volatility: 0.12,
  sri: 4, ter: 0.01, dataCompleteness: 80, ...o,
});

/** À la forme du réel : le SRI 4 domine au Sharpe, le dynamisme coûte en vol. */
const UNIVERS_REALISTE: FundInput[] = [
  ...Array.from({ length: 12 }, (_, i) =>
    f({ isin: `EQ4_${i}`, sri: 4, expectedReturn: 0.09, volatility: 0.14 })),
  ...Array.from({ length: 6 }, (_, i) =>
    f({ isin: `EQ6_${i}`, sri: 6, expectedReturn: 0.11, volatility: 0.25 })),
  ...Array.from({ length: 4 }, (_, i) =>
    f({ isin: `EQ7_${i}`, sri: 7, expectedReturn: 0.13, volatility: 0.34 })),
];

describe("plancher de SRI : la SÉLECTION doit le servir, pas seulement la pondération", () => {
  it("retient des supports assez dynamiques quand un plancher est demandé", () => {
    const { selected } = selectFunds(
      UNIVERS_REALISTE,
      { ...DEFAULT_CONSTRAINTS, classTargets: { actions: 100 }, minWeightedSri: 5 },
      zeroCorr,
    );
    // Sans le correctif : [4,4,4,4,4,4,4] — pas un seul, alors que l'univers en
    // compte dix.
    expect(selected.some((s) => (s.sri ?? 0) >= 5)).toBe(true);
  });

  it("tient la bande promise au client", () => {
    const res = optimizeAllocation(UNIVERS_REALISTE, zeroCorr, {
      classTargets: { actions: 100 }, maxWeightedSri: 7, minWeightedSri: 5,
    });
    expect(res.weightedSri!).toBeGreaterThanOrEqual(5 - 0.05);
  });

  it("ne pousse PAS au risque au-delà du besoin", () => {
    // Le bonus s'éteint dès que le panier peut tenir le plancher : on ne doit
    // pas se retrouver avec un portefeuille tout en SRI 7 pour un plancher à 5.
    const res = optimizeAllocation(UNIVERS_REALISTE, zeroCorr, {
      classTargets: { actions: 100 }, maxWeightedSri: 7, minWeightedSri: 5,
    });
    expect(res.weightedSri!).toBeLessThan(6);
    expect(res.lines.some((l) => l.sri === 4)).toBe(true);
  });

  // Le plancher n'a pas de message d'avertissement : la jauge SRI du bandeau de synthèse porte déjà le SRI pondéré et le nom du
  // profil, un paragraphe ne ferait que les commenter. Ce que la garde surveille reste le
  // fond : sur un univers réellement pauvre, le moteur ne DOIT PAS faire semblant de tenir
  // le plancher en inventant du risque. Le mensonge serait pire que le silence.
  it("un univers RÉELLEMENT pauvre sort sous le plancher, sans forcer le risque", () => {
    const pauvre = Array.from({ length: 8 }, (_, i) => f({ isin: `LOW_${i}`, sri: 2 }));
    const res = optimizeAllocation(pauvre, zeroCorr, {
      classTargets: { actions: 100 }, maxWeightedSri: 7, minWeightedSri: 5,
    });
    expect(res.weightedSri!).toBeLessThan(5);
    // Plus aucun bandeau à ce sujet : c'est la jauge de la page résultat qui l'affiche.
    expect((res.warnings ?? []).some((w) => w.includes("plancher"))).toBe(false);
  });

  // JONCTION : la couverture géographique et le plancher de SRI passent tous deux par un bonus de score de
  // même force dans `pickBest`. Ils peuvent tirer dans des directions opposées —
  // ici le dynamisme n'existe QUE sur une des deux zones demandées. Aucun des
  // deux ne doit manger l'autre.
  it("sert la couverture géographique ET le plancher, sans que l'un mange l'autre", () => {
    const univers: FundInput[] = [
      ...Array.from({ length: 8 }, (_, i) =>
        f({ isin: `EU4_${i}`, region: "europe", sri: 4, expectedReturn: 0.09, volatility: 0.14 })),
      ...Array.from({ length: 4 }, (_, i) =>
        f({ isin: `EU6_${i}`, region: "europe", sri: 6, expectedReturn: 0.11, volatility: 0.25 })),
      ...Array.from({ length: 3 }, (_, i) =>
        f({ isin: `EM4_${i}`, region: "emerging", sri: 4, expectedReturn: 0.1, volatility: 0.2 })),
    ];
    const res = optimizeAllocation(univers, zeroCorr, {
      classTargets: { actions: 100 }, maxWeightedSri: 7, minWeightedSri: 5,
      coverRegions: [
        { zone: "europe", regions: ["europe"] },
        { zone: "emergents", regions: ["emerging"] },
      ],
    });
    const regions = new Set(
      res.lines.filter((l) => l.weight > 0).map((l) => univers.find((u) => u.isin === l.isin)?.region),
    );
    expect(regions.has("europe"), "zone europe non représentée").toBe(true);
    expect(regions.has("emerging"), "zone émergents non représentée").toBe(true);
    expect(res.weightedSri!).toBeGreaterThanOrEqual(5 - 0.05);
  });

  it("sans plancher demandé, la sélection ne change pas d'un iota", () => {
    // Garde anti-effet de bord : le bonus ne doit exister que si un plancher est
    // demandé. Les dossiers prudents et équilibrés ne bougent pas.
    const avec = selectFunds(UNIVERS_REALISTE, { ...DEFAULT_CONSTRAINTS, classTargets: { actions: 100 } }, zeroCorr);
    const sans = selectFunds(UNIVERS_REALISTE, { ...DEFAULT_CONSTRAINTS, classTargets: { actions: 100 }, minWeightedSri: null }, zeroCorr);
    expect(avec.selected.map((s) => s.isin)).toEqual(sans.selected.map((s) => s.isin));
    expect(avec.selected.every((s) => s.sri === 4)).toBe(true);
  });
});

// ─── Cohérence entre les deux tables du profil ───────────────────────────────
// Elles ont été écrites séparément et se contredisaient : le plancher offensif
// visait 5 pour un maximum atteignable de 4,55, si bien que CHAQUE dossier
// offensif sortait sous sa bande avec un avertissement permanent. Cette garde
// tient l'invariant : un plancher doit être atteignable avec les cibles de sa
// propre ligne, sinon la promesse faite au client est fausse par construction.

import { profileToConstraints, sriBandLabel } from "@/lib/profileToConstraints";

/** SRI typiques de la base, par classe (ordre de grandeur, pas une mesure fine). */
const SRI_TYPIQUE: Record<string, number> = {
  actions: 5, diversifie: 3, obligations: 2, monetaire: 1,
  immobilier: 3, alternatif: 5, fonds_euros: 1, crypto: 7,
};

describe("planchers de SRI : chacun doit être atteignable avec SES cibles", () => {
  const profils = ["prudent", "modere", "equilibre", "dynamique", "offensif"] as const;

  for (const risk of profils) {
    it(`le plancher du profil « ${risk} » est tenable`, () => {
      const c = profileToConstraints({ risk_profile: risk, asset_classes: [] });
      const plancher = c.minWeightedSri ?? 0;
      const cibles = c.classTargets ?? {};
      const atteignable = Object.entries(cibles)
        .reduce((s, [cls, w]) => s + (w ?? 0) * (SRI_TYPIQUE[cls] ?? 4), 0) / 100;
      expect(
        atteignable,
        `plancher ${plancher} > maximum atteignable ${atteignable.toFixed(2)} pour « ${risk} »`,
      ).toBeGreaterThanOrEqual(plancher);
    });
  }
});

// ─── La bande ANNONCÉE au client doit contenir ce que le moteur PRODUIT ──────
// Les pastilles du formulaire ne doivent pas promettre « Offensif 5-7 » quand le
// moteur produit 4,55 : deux tables écrites séparément sont libres de dériver. La
// bande est DÉRIVÉE des contraintes (`sriBandLabel`) ; ce test tient la seule
// chose qui compte pour le client : ce qu'il lit encadre ce qu'il reçoit.

describe("bande annoncée au client", () => {
  const profils = ["prudent", "modere", "equilibre", "dynamique", "offensif"] as const;

  for (const risk of profils) {
    it(`« ${risk} » : le SRI produit tombe DANS la bande affichée`, () => {
      const c = profileToConstraints({ risk_profile: risk, asset_classes: [] });
      const [bas, haut] = sriBandLabel(risk).replace("SRI ", "").split("\u2013").map(Number);
      const atteignable = Object.entries(c.classTargets ?? {})
        .reduce((s, [cls, w]) => s + (w ?? 0) * (SRI_TYPIQUE[cls] ?? 4), 0) / 100;
      expect(atteignable, `${atteignable.toFixed(2)} sous la bande ${bas}-${haut}`).toBeGreaterThanOrEqual(bas);
      expect(atteignable, `${atteignable.toFixed(2)} au-dessus de la bande ${bas}-${haut}`).toBeLessThanOrEqual(haut);
    });
  }

  it("aucune bande n'est réécrite EN DUR dans le formulaire", () => {
    // Le test ci-dessus lit la source de vérité : il ne verrait pas quelqu'un
    // recoller un « SRI 3–5 » littéral dans la pastille. C'est précisément
    // comme ça que les deux tables ont divergé la première fois.
    const form = readFileSync(
      join(import.meta.dirname, "..", "components", "profile", "ClientProfileForm.tsx"),
      "utf8",
    );
    const enDur = [...form.matchAll(/desc:\s*"SRI[^"]*"/g)].map((m) => m[0]);
    expect(enDur, "bande de SRI écrite à la main : elle doit venir de sriBandLabel()").toEqual([]);
  });

  it("la bande vient du moteur, pas d'une seconde table écrite à la main", () => {
    const c = profileToConstraints({ risk_profile: "offensif", asset_classes: [] });
    const [bas, haut] = sriBandLabel("offensif").replace("SRI ", "").split("\u2013").map(Number);
    expect(bas).toBe(Math.floor(c.minWeightedSri!));
    expect(haut).toBe(c.maxWeightedSri);
  });
});
