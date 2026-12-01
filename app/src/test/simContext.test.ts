import { describe, it, expect } from "vitest";
import { SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";
import { defaultValues } from "@/lib/simulateurs/types";
import { prefillFromContext, semanticSnapshot, type SimContext } from "@/lib/simulateurs/context";
import { recommendedNext } from "@/lib/simulateurs/handoff";

const ctxOf = (semantics: SimContext["semantics"], done: string[] = []): SimContext => ({ semantics, done });

describe("fil conducteur entre simulateurs", () => {
  it("photographie les champs sémantiques saisis ET les grandeurs dérivées", () => {
    const bilan = SIMULATEUR_BY_ID["bilan-patrimonial"];
    // Un dossier RENSEIGNÉ explicitement : le test décrit le contrat de la
    // fonction, il ne doit pas se briser le jour où le dossier type change.
    const values = { ...defaultValues(bilan), liquidites: 30_000, valeurs_mobilieres: 40_000 };
    const result = bilan.compute(values);
    const snap = semanticSnapshot(bilan, values, result.produced);
    // Le bilan n'a pas de champ capital : la grandeur vient du calcul (produced).
    expect(snap.capital_initial).toBe(70_000); // 30 000 liquidités + 40 000 VM
  });

  it("l'assurance-vie et le PER ne comptent pas dans l'épargne mobilisable", () => {
    // Ils restent où ils sont : les sortir a un coût fiscal, ce n'est pas du
    // capital « à placer » au sens du simulateur suivant.
    const bilan = SIMULATEUR_BY_ID["bilan-patrimonial"];
    const values = {
      ...defaultValues(bilan),
      liquidites: 30_000,
      valeurs_mobilieres: 40_000,
      assurance_vie: 200_000,
      epargne_retraite: 50_000,
    };
    expect(bilan.compute(values).produced?.capital_initial).toBe(70_000);
  });

  it("pré-remplit le comparateur depuis le contexte du bilan", () => {
    const comparateur = SIMULATEUR_BY_ID["comparateur-enveloppes"];
    const filled = prefillFromContext(comparateur, ctxOf({ capital_initial: 70_000, horizon_annees: 10 }));
    expect(filled.capital_initial).toBe(70_000);
    expect(filled.horizon).toBe(10);
  });

  it("écarte une grandeur hors bornes (coerceValues garde la main)", () => {
    const comparateur = SIMULATEUR_BY_ID["comparateur-enveloppes"];
    const filled = prefillFromContext(comparateur, ctxOf({ horizon_annees: 500 }));
    expect(filled.horizon).toBeUndefined();
  });

  it("le rachat AV produit le net perçu comme capital à replacer", () => {
    const av = SIMULATEUR_BY_ID["av-rachat"];
    const result = av.compute({
      ...defaultValues(av),
      valeur_contrat: 100_000,
      primes_versees: 60_000,
      montant_rachat: 20_000,
    });
    expect(Number(result.produced?.capital_initial)).toBeGreaterThan(0);
  });
});

describe("étape suivante recommandée (déroulé du conseiller)", () => {
  it("bilan → comparer les enveloppes, avec le montant dans la raison", () => {
    const reco = recommendedNext("bilan-patrimonial", ctxOf({ capital_initial: 70_000 }));
    expect(reco?.simId).toBe("comparateur-enveloppes");
    expect(reco?.hint).toContain("70");
  });

  it("comparateur → construction, montant et horizon dans le lien", () => {
    const reco = recommendedNext("comparateur-enveloppes", ctxOf({ capital_initial: 70_000, horizon_annees: 10 }));
    expect(reco?.href).toBe("/portefeuille?amount=70000&horizon=10");
  });

  it("sans capital connu, le lien de construction reste nu", () => {
    expect(recommendedNext("comparateur-enveloppes", ctxOf({}))?.href).toBe("/portefeuille");
  });

  it("pas de recommandation sur un simulateur hors parcours", () => {
    expect(recommendedNext("credit-immobilier", ctxOf({}))).toBeNull();
  });
});
