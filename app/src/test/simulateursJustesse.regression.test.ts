// Régressions de JUSTESSE FISCALE.
//
// Chaque cas ci-dessous a produit un chiffre faux affiché à un client. Ils ne
// testent pas « le calcul tourne » (c'est le rôle de simulateursRobustesse) mais
// « le calcul dit vrai », avec la valeur attendue calculée à la main d'après le
// texte applicable — la seule vérification qui ait un sens sur un simulateur
// patrimonial.

import { describe, it, expect } from "vitest";
import {
  fiscaliteRachatAv,
  fractionTauxReduitAv,
  computeCehr,
  plafondPerSalarie,
  plafondPerTns,
  reportPlafondPerAnnees,
  pfuVsBareme,
  PASS,
  PS_TAUX_MOBILIER,
  PS_TAUX_MAINTENU,
} from "@/lib/simulateurs/fiscal";
import { comparerEnveloppes } from "@/lib/simulateurs/defs/comparateur-enveloppes";
import { lmnpImpots } from "@/lib/simulateurs/defs/lmnp";
import {
  tableauAmortissement,
  interetsPremiereAnnee,
  mensualite,
} from "@/lib/simulateurs/defs/credit-immobilier";
import { capitalNecessaire, renteMensuelle } from "@/lib/simulateurs/defs/retraite-deficit";
import { SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";
import { withDefaults } from "@/lib/simulateurs/types";

describe("AV — le seuil de 150 000 € SCINDE le gain, il ne le bascule pas", () => {
  it("la fraction au taux réduit vaut 150 000 / primes de l'assuré", () => {
    expect(fractionTauxReduitAv(200_000)).toBeCloseTo(0.75, 10);
    expect(fractionTauxReduitAv(150_000)).toBe(1);
    expect(fractionTauxReduitAv(100_000)).toBe(1); // sous le seuil : tout à 7,5 %
    expect(fractionTauxReduitAv(0)).toBe(1); // pas de primes connues : hypothèse la plus simple
  });

  it("200 000 € de primes : 75 % du gain à 7,5 %, 25 % à 12,8 %", () => {
    // Contrat 300 000 € pour 200 000 € de primes → 1/3 de plus-value.
    // Rachat de 60 000 € → gain 20 000 €.
    // Fraction réduite 75 % → 15 000 € ; fraction pleine 25 % → 5 000 €.
    // Abattement 4 600 € imputé D'ABORD sur la fraction à 7,5 % (BOFiP).
    //   IR = (15 000 − 4 600) × 7,5 % + 5 000 × 12,8 % = 780 + 640 = 1 420 €
    //   PS = 20 000 × 17,2 % = 3 440 €
    const r = fiscaliteRachatAv({
      valeurContrat: 300_000,
      primesVersees: 200_000,
      montantRachat: 60_000,
      plus8ans: true,
      couple: false,
      primesNettesTotales: 200_000,
    });
    expect(Math.round(r.gainRachat)).toBe(20_000);
    expect(Math.round(r.gainTauxReduit)).toBe(15_000);
    expect(Math.round(r.gainTauxPlein)).toBe(5_000);
    expect(Math.round(r.ir)).toBe(1_420);
    expect(Math.round(r.ps)).toBe(3_440);
    expect(Math.round(r.impot)).toBe(4_860);
  });

  it("l'ancien tout-ou-rien surtaxait : 12,8 % sur la totalité coûtait plus cher", () => {
    const params = {
      valeurContrat: 300_000,
      primesVersees: 200_000,
      montantRachat: 60_000,
      plus8ans: true,
      couple: false,
      primesNettesTotales: 200_000,
    };
    const r = fiscaliteRachatAv(params);
    // Ce que l'ancien code calculait : (20 000 − 4 600) × 12,8 % = 1 971,20 €.
    const ancienIr = (20_000 - 4_600) * 0.128;
    expect(r.ir).toBeLessThan(ancienIr);
    expect(Math.round(ancienIr - r.ir)).toBe(551);
  });

  it("l'abattement s'impute d'abord sur la fraction à 7,5 %, jamais sur la plus taxée", () => {
    // Si l'abattement dépasse la fraction réduite, le reliquat seulement passe
    // sur la fraction à 12,8 %. Primes 600 000 € → fraction réduite = 25 %.
    // Contrat 700 000 / primes 600 000 → gain 100 000, part 1/7.
    // Rachat 70 000 € → gain 10 000 € ; réduit 2 500 €, plein 7 500 €.
    // Abattement 4 600 : 2 500 sur la fraction réduite, 2 100 sur la pleine.
    //   IR = 0 × 7,5 % + (7 500 − 2 100) × 12,8 % = 691,20 €
    const r = fiscaliteRachatAv({
      valeurContrat: 700_000,
      primesVersees: 600_000,
      montantRachat: 70_000,
      plus8ans: true,
      couple: false,
      primesNettesTotales: 600_000,
    });
    expect(Math.round(r.baseTauxReduit)).toBe(0);
    expect(Math.round(r.irTauxReduit)).toBe(0);
    expect(Math.round(r.ir)).toBe(691);
  });

  it("avant 8 ans : PFU plein, ni abattement ni taux réduit, quelles que soient les primes", () => {
    const r = fiscaliteRachatAv({
      valeurContrat: 300_000,
      primesVersees: 200_000,
      montantRachat: 60_000,
      plus8ans: false,
      couple: false,
      primesNettesTotales: 200_000,
    });
    expect(r.gainTauxReduit).toBe(0);
    expect(Math.round(r.ir)).toBe(Math.round(20_000 * 0.128));
  });

  it("le comparateur d'enveloppes applique le MÊME prorata que le simulateur de rachat", () => {
    // Deux écrans, un seul dossier : ils ne peuvent pas se contredire.
    const [av] = comparerEnveloppes({
      capitalInitial: 300_000,
      versementMensuel: 0,
      horizon: 10,
      rendement: 0.04,
      tauxLivret: 0.017,
      couple: false,
    });
    // 300 000 € de primes → fraction réduite = 50 %.
    const gains = av.brut - 300_000;
    const attendu =
      (gains * 0.5 - 4_600) * 0.075 + gains * 0.5 * 0.128 + gains * 0.172;
    expect(Math.round(av.impot)).toBe(Math.round(attendu));
  });
});

describe("Prélèvements sociaux — le régime est DUAL depuis 2026", () => {
  it("un même dossier ne supporte pas le même taux selon l'enveloppe", () => {
    // PEA et compte-titres : 18,6 %. Assurance-vie : 17,2 %, exclue de la
    // hausse. C'est 1,4 point d'écart sur la même performance, et c'est
    // devenu un argument de comparaison à part entière.
    const rows = comparerEnveloppes({
      capitalInitial: 100_000, versementMensuel: 0, horizon: 10,
      rendement: 0.05, tauxLivret: 0.017, couple: false,
    });
    const av = rows.find((r) => r.enveloppe.startsWith("Assurance-vie"))!;
    const pea = rows.find((r) => r.enveloppe.startsWith("PEA"))!;
    const gains = av.brut - 100_000;
    expect(pea.impot).toBeCloseTo(gains * PS_TAUX_MOBILIER, 6);
    // L'AV supporte 17,2 % de PS, plus son IR réduit : elle reste devant le PEA
    // seulement si l'écart de PS ne compense pas les 7,5 % d'IR — ici non.
    expect(av.impot).toBeGreaterThan(pea.impot);
    // Mais sa part de PS, elle, est bien inférieure.
    expect(gains * PS_TAUX_MAINTENU).toBeLessThan(gains * PS_TAUX_MOBILIER);
  });

  it("le PFU des plus-values mobilières vaut 31,4 %, plus 30 %", () => {
    const r = pfuVsBareme({ montant: 100_000, type: "pv", tmi: 0.41 });
    expect(r.pfu).toBeCloseTo(31_400, 6);
  });

  it("les LIBELLÉS du simulateur annoncent 31,4 %, jamais 30 %", () => {
    // Le calcul avait suivi la LFSS 2026, les libellés non : la tuile disait
    // « Impôt au PFU (30 %) » au-dessus d'un montant valant 31,4 % du gain, et
    // le catalogue vendait le simulateur au même taux périmé.
    const def = SIMULATEUR_BY_ID["pv-mobiliere"];
    const r = def.compute(withDefaults(def, { montant: 100_000, type: "pv", tmi: 41 }));
    const tuile = r.kpis.find((k) => k.label.startsWith("Impôt au PFU"))!;
    expect(tuile.label).toBe("Impôt au PFU (31,4 %)");
    expect(Number(tuile.value.replace(/[^\d]/g, ""))).toBe(31_400);

    const textes = [
      def.description,
      ...r.kpis.map((k) => k.label),
      ...(r.charts ?? []).flatMap((c) => [c.title ?? "", ...(c.items ?? []).map((i) => i.label)]),
      ...(r.tables ?? []).flatMap((t) => [t.title ?? "", ...t.rows.flat(), ...(t.total ?? [])]),
    ];
    expect(textes.some((t) => t.includes("31,4 %"))).toBe(true);
    expect(textes.filter((t) => /PFU\s*\(30\s/.test(t))).toEqual([]);
  });

  it("meublé et location nue ne se comparent plus au même taux", () => {
    // Location meublée : bénéfices non professionnels → 18,6 %.
    // Location nue : revenus fonciers → 17,2 % maintenus.
    const meuble = lmnpImpots({
      loyers: 20_000, charges: 0, valeurBien: 0, mobilier: 0,
      dureeAmortissement: 30, tmi: 0.3,
    });
    // Micro-BIC : 10 000 € de base × (30 % + 18,6 %).
    expect(Math.round(meuble.impotMicro)).toBe(Math.round(10_000 * (0.3 + PS_TAUX_MOBILIER)));
    const nu = SIMULATEUR_BY_ID["deficit-foncier"].compute(
      withDefaults(SIMULATEUR_BY_ID["deficit-foncier"], {
        revenus: 20_000, charges: 0, interets: 0, travaux: 0, tmi: 30, reno_energetique: false,
      }),
    );
    const impotNu = Number(nu.kpis.find((k) => k.label === "Impôt (TMI + PS)")!.value.replace(/[^\d]/g, ""));
    expect(impotNu).toBe(Math.round(20_000 * (0.3 + PS_TAUX_MAINTENU)));
  });

  it("plus-value immobilière et assurance-vie restent à 17,2 %", () => {
    const av = fiscaliteRachatAv({
      valeurContrat: 200_000, primesVersees: 100_000, montantRachat: 20_000,
      plus8ans: true, couple: false,
    });
    // Gain du rachat = 10 000 € → PS = 1 720 €, pas 1 860 €.
    expect(Math.round(av.ps)).toBe(1_720);
  });

  it("la CSG déductible suit l'assiette abattue, elle ne porte pas sur le brut", () => {
    // Dividende : abattement de 40 % au barème. La déduction se limite donc à
    // 60 % du montant × 6,8 pts × TMI.
    const r = pfuVsBareme({ montant: 10_000, type: "dividende", tmi: 0.3 });
    expect(r.detailBareme.csgEconomie).toBeCloseTo(10_000 * 0.6 * 0.068 * 0.3, 6);
  });
});

describe("CEHR — contribution sur les hauts revenus", () => {
  it("sous le seuil : rien n'est dû", () => {
    expect(computeCehr(240_000, "seul").contribution).toBe(0);
    expect(computeCehr(490_000, "couple").contribution).toBe(0);
  });

  it("célibataire à 400 000 € : 3 % sur 150 000 €", () => {
    const r = computeCehr(400_000, "seul");
    expect(Math.round(r.contribution)).toBe(4_500);
  });

  it("célibataire à 700 000 € : 3 % sur 250 000 € puis 4 % sur 200 000 €", () => {
    const r = computeCehr(700_000, "seul");
    expect(Math.round(r.contribution)).toBe(250_000 * 0.03 + 200_000 * 0.04);
    expect(r.detail).toHaveLength(2);
  });

  it("les seuils d'un couple sont le double, sans quotient familial", () => {
    // 600 000 € : rien pour un célibataire au premier seuil ? Si : 3 % sur
    // 250 000 puis 4 % sur 100 000. Pour un couple : 3 % sur 100 000 seulement.
    expect(Math.round(computeCehr(600_000, "couple").contribution)).toBe(3_000);
    expect(Math.round(computeCehr(600_000, "seul").contribution)).toBe(11_500);
  });

  it("le simulateur d'IR l'ajoute au barème et l'annonce dans le total", () => {
    const def = SIMULATEUR_BY_ID["impot-revenu"];
    const values = withDefaults(def, {
      revenu_net_imposable: 300_000,
      situation: "seul",
      enfants: 0,
      autres_revenus_rfr: 100_000,
    });
    const r = def.compute(values);
    // RFR = 400 000 → CEHR 4 500 €.
    expect(r.kpis[0].label).toContain("CEHR");
    expect(r.kpis.some((k) => k.label === "Dont contribution hauts revenus")).toBe(true);
    expect(r.tables?.some((t) => t.title?.includes("hauts revenus"))).toBe(true);
  });
});

describe("PER — plafond de déduction", () => {
  it("un salarié s'assoit sur le PASS de l'année PRÉCÉDANT le versement", () => {
    // Versement 2025 → PASS 2024 (46 368 €), pas PASS 2025.
    expect(plafondPerSalarie(2025, 500_000)).toBeCloseTo(0.1 * 8 * PASS[2024], 6);
    expect(plafondPerSalarie(2025, 500_000)).not.toBeCloseTo(0.1 * 8 * PASS[2025], 6);
  });

  it("le plancher joue pour un revenu faible ou nul", () => {
    expect(plafondPerSalarie(2026, 0)).toBeCloseTo(0.1 * PASS[2025], 6);
  });

  it("un TNS bénéficie de la majoration de 15 % : 88 911 € au plafond 2026", () => {
    const pass = PASS[2026];
    expect(plafondPerTns(2026, 8 * pass)).toBeCloseTo(88_911, 0);
    // Plus du double du plafond d'un salarié au même revenu.
    expect(plafondPerTns(2026, 8 * pass)).toBeGreaterThan(2 * plafondPerSalarie(2026, 8 * pass));
  });

  it("le TNS s'assoit sur le PASS de l'année de versement, pas N-1", () => {
    // Sous 1 PASS, aucune majoration : le plafond vaut 10 % du bénéfice.
    expect(plafondPerTns(2026, 30_000)).toBeCloseTo(Math.max(0.1 * PASS[2026], 3_000), 6);
  });

  it("le report passe à 5 ans pour les plafonds nés à compter de 2026", () => {
    expect(reportPlafondPerAnnees(2025)).toBe(3);
    expect(reportPlafondPerAnnees(2026)).toBe(5);
  });

  it("le simulateur ouvre un plafond bien plus large à un dirigeant", () => {
    const def = SIMULATEUR_BY_ID["per-economie-impot"];
    const base = { revenu_net_imposable: 200_000, revenus_pro: 200_000, versement: 20_000, millesime: 2026 };
    const salarie = def.compute(withDefaults(def, { ...base, statut: "salarie" }));
    const tns = def.compute(withDefaults(def, { ...base, statut: "tns" }));
    const lire = (r: ReturnType<typeof def.compute>) =>
      Number(r.kpis.find((k) => k.label === "Plafond disponible")!.value.replace(/[^\d]/g, ""));
    expect(lire(tns)).toBeGreaterThan(lire(salarie));
  });
});

describe("LMNP — le net encaissé retranche les charges dans les DEUX régimes", () => {
  it("le micro-BIC ne déduit pas les charges fiscalement, mais elles sortent du compte", () => {
    const def = SIMULATEUR_BY_ID["lmnp"];
    const values = withDefaults(def, {
      loyers: 20_000,
      charges: 6_000,
      valeur_bien: 300_000,
      mobilier: 0,
      duree_amortissement: 30,
      tmi: 30,
    });
    const r = def.compute(values);
    const net = Number(
      r.kpis.find((k) => k.label === "Revenu net encaissé")!.value.replace(/[^\d]/g, ""),
    );
    const impot = lmnpImpots({
      loyers: 20_000, charges: 6_000, valeurBien: 300_000, mobilier: 0,
      dureeAmortissement: 30, tmi: 0.3,
    });
    const retenu = impot.meilleur === "reel" ? impot.impotReel : impot.impotMicro;
    expect(net).toBe(Math.round(20_000 - 6_000 - retenu));
    // L'ancien calcul, qui ignorait les charges, était supérieur de 6 000 €.
    expect(net).toBeLessThan(Math.round(20_000 - retenu));
  });

  it("le rendement net se mesure sur le revenu réellement encaissé", () => {
    const def = SIMULATEUR_BY_ID["lmnp"];
    const r = def.compute(
      withDefaults(def, {
        loyers: 20_000, charges: 6_000, valeur_bien: 300_000,
        mobilier: 0, duree_amortissement: 30, tmi: 30,
      }),
    );
    const rendement = parseFloat(
      r.kpis.find((k) => k.label === "Rendement net")!.value.replace(",", ".").replace(/[^\d.]/g, ""),
    );
    // Brut 6,67 % ; net nécessairement sous 4,67 % (charges seules déjà 2 pts).
    expect(rendement).toBeLessThan(4.7);
  });
});

describe("SCPI à crédit — les intérêts d'emprunt sont déductibles", () => {
  it("l'assiette imposable tombe, et l'effort d'épargne avec elle", () => {
    const def = SIMULATEUR_BY_ID["scpi"];
    const comptant = def.compute(
      withDefaults(def, { montant: 100_000, taux_distribution: 4.5, tmi: 30, mode: "comptant" }),
    );
    const credit = def.compute(
      withDefaults(def, {
        montant: 100_000, taux_distribution: 4.5, tmi: 30,
        mode: "credit", taux_credit: 3.5, duree_credit: 20,
      }),
    );
    const impot = (r: ReturnType<typeof def.compute>) =>
      Number(r.kpis.find((k) => k.label === "Fiscalité annuelle")!.value.replace(/[^\d]/g, ""));
    // Les intérêts de la première année (~3 450 €) dépassent le revenu brut
    // (4 500 €) pour l'essentiel : l'impôt s'effondre.
    expect(impot(credit)).toBeLessThan(impot(comptant) / 2);
  });

  it("au comptant, aucun intérêt à déduire : l'assiette reste le revenu brut", () => {
    const def = SIMULATEUR_BY_ID["scpi"];
    const r = def.compute(
      withDefaults(def, { montant: 100_000, taux_distribution: 4.5, tmi: 30, mode: "comptant" }),
    );
    const impot = Number(r.kpis.find((k) => k.label === "Fiscalité annuelle")!.value.replace(/[^\d]/g, ""));
    expect(impot).toBe(Math.round(4_500 * (0.3 + 0.172)));
  });
});

describe("Crédit — tableau d'amortissement", () => {
  const CAPITAL = 250_000;
  const TAUX = 0.035;
  const MOIS = 240;

  it("le capital est intégralement remboursé à la dernière échéance", () => {
    const t = tableauAmortissement(CAPITAL, TAUX, MOIS);
    expect(t).toHaveLength(MOIS);
    expect(t[MOIS - 1].restantDu).toBeCloseTo(0, 6);
    expect(t.reduce((s, e) => s + e.capital, 0)).toBeCloseTo(CAPITAL, 4);
  });

  it("la somme des intérêts égale le coût du crédit", () => {
    const t = tableauAmortissement(CAPITAL, TAUX, MOIS);
    const m = mensualite(CAPITAL, TAUX, MOIS);
    expect(t.reduce((s, e) => s + e.interets, 0)).toBeCloseTo(m * MOIS - CAPITAL, 2);
  });

  it("les intérêts décroissent, le capital remboursé croît", () => {
    const t = tableauAmortissement(CAPITAL, TAUX, MOIS);
    expect(t[0].interets).toBeGreaterThan(t[MOIS - 1].interets);
    expect(t[0].capital).toBeLessThan(t[MOIS - 2].capital);
  });

  it("les intérêts de la première année sont les plus élevés du prêt", () => {
    const an1 = interetsPremiereAnnee(CAPITAL, TAUX, MOIS);
    const t = tableauAmortissement(CAPITAL, TAUX, MOIS);
    const an2 = t.slice(12, 24).reduce((s, e) => s + e.interets, 0);
    expect(an1).toBeGreaterThan(an2);
    // 250 000 € à 3,5 % sur 20 ans. Contrôle indépendant de la valeur : la
    // mensualité vaut 1 449,81 €, la première échéance porte 729,17 € d'intérêts
    // (250 000 × 3,5 %/12), et la décroissance sur l'année ramène le cumul un
    // peu sous 12 × 729,17 = 8 750 €.
    expect(Math.round(an1)).toBe(8_610);
    expect(an1).toBeLessThan(12 * (250_000 * 0.035) / 12);
  });

  it("un prêt à taux nul amortit en parts égales", () => {
    const t = tableauAmortissement(120_000, 0, 120);
    expect(t.every((e) => e.interets === 0)).toBe(true);
    expect(t[0].capital).toBeCloseTo(1_000, 6);
  });

  it("capital ou durée nuls : aucune échéance, pas d'exception", () => {
    expect(tableauAmortissement(0, 0.035, 240)).toEqual([]);
    expect(tableauAmortissement(250_000, 0.035, 0)).toEqual([]);
  });

  it("la bascule capital/intérêts ne s'annonce jamais « 0 ans » ni « 1 ans »", () => {
    const def = SIMULATEUR_BY_ID["credit-immobilier"];
    const bascule = (v: Record<string, unknown>) =>
      def.compute(withDefaults(def, { mode: "emprunt", ...v }))
        .diagnostics!.find((d) => d.label.includes("passe devant les intérêts"))!;

    // Valeurs par défaut : 250 000 € à 3,5 % sur 20 ans. Le capital passe devant
    // dès la 4ᵉ échéance, et `Math.round(4 / 12)` affichait « au bout de 0 ans ».
    const defaut = bascule({ capital: 250_000, taux: 3.5, duree: 20 });
    expect(defaut.label).toBe("Le capital passe devant les intérêts dès la première année.");
    expect(defaut.tone).toBe("ok");

    // 15ᵉ échéance : « 1 an », au singulier.
    expect(bascule({ capital: 250_000, taux: 5, duree: 15 }).label).toBe(
      "Le capital ne passe devant les intérêts qu'au bout de 1 an.",
    );

    // 116ᵉ échéance : le pluriel, et un avertissement qui reste justifié.
    const tardive = bascule({ capital: 250_000, taux: 4.5, duree: 25 });
    expect(tardive.label).toBe("Le capital ne passe devant les intérêts qu'au bout de 10 ans.");
    expect(tardive.tone).toBe("warn");
  });
});

describe("Retraite — le besoin est indexé sur l'inflation", () => {
  it("sans inflation, on retrouve l'annuité certaine d'origine", () => {
    const attendu = 24_000 * ((1 - Math.pow(1.02, -25)) / 0.02);
    expect(capitalNecessaire(24_000, 25, 0.02, 0)).toBeCloseTo(attendu, 6);
  });

  it("avec inflation, le capital nécessaire est nettement plus élevé", () => {
    const sans = capitalNecessaire(24_000, 25, 0.02, 0);
    const avec = capitalNecessaire(24_000, 25, 0.02, 0.02);
    expect(avec).toBeGreaterThan(sans);
    // Rendement réel nul : le capital couvre la somme des prélèvements.
    expect(avec).toBeCloseTo(24_000 * 25, 6);
    expect(avec / sans).toBeGreaterThan(1.25);
  });

  it("un rendement inférieur à l'inflation exige encore plus de capital", () => {
    expect(capitalNecessaire(24_000, 25, 0.01, 0.03)).toBeGreaterThan(
      capitalNecessaire(24_000, 25, 0.03, 0.03),
    );
  });

  it("la rente indexée démarre plus bas qu'une rente figée", () => {
    expect(renteMensuelle(500_000, 25, 0.02, 0.02)).toBeLessThan(
      renteMensuelle(500_000, 25, 0.02, 0),
    );
  });

  it("le simulateur chiffre l'écart créé par l'inflation avant le départ", () => {
    const def = SIMULATEUR_BY_ID["retraite-deficit"];
    const base = {
      age_actuel: 45, age_depart: 65, revenu_actuel: 5_000, pension_estimee: 2_000,
      objectif_revenu: 4_000, epargne_actuelle: 0, effort_epargne: 0,
      rendement: 4, duree_retraite: 25, taux_decumul: 2,
    };
    const lire = (r: ReturnType<typeof def.compute>) =>
      Number(r.kpis.find((k) => k.label === "Capital nécessaire")!.value.replace(/[^\d]/g, ""));
    const sans = def.compute(withDefaults(def, { ...base, inflation: 0 }));
    const avec = def.compute(withDefaults(def, { ...base, inflation: 2 }));
    // Vingt ans d'inflation avant le départ, puis vingt-cinq de décumul indexé.
    expect(lire(avec)).toBeGreaterThan(lire(sans) * 1.7);
    expect(avec.diagnostics?.some((d) => d.label.includes("inflation creuse"))).toBe(true);
  });
});
