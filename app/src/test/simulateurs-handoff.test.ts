import { describe, it, expect } from "vitest";
import {
  simHref,
  simHrefFor,
  valuesFromSemantics,
  readSimLink,
  carryValues,
  prefillFromProfile,
  HANDOFF_LABELS,
  type SemanticValues,
} from "../lib/simulateurs/handoff";
import { SIMULATEUR_BY_ID, SIMULATEURS } from "../lib/simulateurs/registry";
import { coerceValues } from "../lib/simulateurs/types";
import { EMPTY_PROFILE } from "../lib/clientProfile";

const epargne = SIMULATEUR_BY_ID["epargne-capitalisation"];
const comparateur = SIMULATEUR_BY_ID["comparateur-enveloppes"];
const pvMobiliere = SIMULATEUR_BY_ID["pv-mobiliere"];
const credit = SIMULATEUR_BY_ID["credit-immobilier"];

describe("coerceValues", () => {
  it("convertit les nombres écrits en texte (URL, LLM)", () => {
    const v = coerceValues(epargne, { capital_initial: "50000", duree: "12,4", rendement: "4.5" });
    expect(v.capital_initial).toBe(50_000);
    expect(v.duree).toBe(12); // int arrondi
    expect(v.rendement).toBe(4.5);
  });

  it("écarte une valeur hors bornes au lieu de la ramener dans l'intervalle", () => {
    const v = coerceValues(epargne, { duree: 90, capital_initial: 1000 });
    expect(v.duree).toBeUndefined(); // max 60
    expect(v.capital_initial).toBe(1000);
  });

  it("écarte une valeur non numérique, une enum inconnue et un champ inexistant", () => {
    const v = coerceValues(epargne, { rendement: "beaucoup", inexistant: 3 });
    expect(v.rendement).toBeUndefined();
    expect(v).not.toHaveProperty("inexistant");
    const e = coerceValues(pvMobiliere, { type: "obligation" });
    expect(e.type).toBeUndefined();
  });

  it("retire les champs conditionnels que la situation n'expose pas", () => {
    // duree_detention n'existe que pour une plus-value sur titres pré-2018.
    const v = coerceValues(pvMobiliere, { type: "dividende", duree_detention: 10 });
    expect(v.duree_detention).toBeUndefined();
    const w = coerceValues(pvMobiliere, { type: "pv", titres_pre_2018: true, duree_detention: 10 });
    expect(w.duree_detention).toBe(10);
  });
});

describe("simHref", () => {
  it("sérialise les valeurs valides et la provenance", () => {
    const href = simHref("epargne-capitalisation", { capital_initial: 120_000, duree: 15 }, "portefeuille");
    const p = new URLSearchParams(href.split("?")[1]);
    expect(p.get("sim")).toBe("epargne-capitalisation");
    expect(p.get("capital_initial")).toBe("120000");
    expect(p.get("duree")).toBe("15");
    expect(p.get("from")).toBe("portefeuille");
  });

  it("ne transporte pas une valeur aberrante", () => {
    const href = simHref("epargne-capitalisation", { capital_initial: 100, duree: 500 });
    expect(href).not.toContain("duree");
    expect(href).toContain("capital_initial=100");
  });

  it("arrondit à deux décimales pour garder une URL lisible", () => {
    const href = simHref("epargne-capitalisation", { rendement: 4.987654 });
    expect(href).toContain("rendement=4.99");
  });

  it("retombe sur le catalogue si le simulateur n'existe pas", () => {
    expect(simHref("simulateur-fantome", { montant: 10 })).toBe("/simulateurs");
  });
});

describe("simHrefFor : les pages parlent en grandeurs, pas en clés de champ", () => {
  const contexte: SemanticValues = {
    capital_initial: 200_000,
    versement_mensuel: 500,
    horizon_annees: 12,
    rendement_annuel_pct: 5.2,
    frais_annuels_pct: 0.85,
  };

  it("range l'horizon dans « duree » côté épargne et dans « horizon » côté comparateur", () => {
    const a = new URLSearchParams(simHrefFor("epargne-capitalisation", contexte).split("?")[1]);
    expect(a.get("duree")).toBe("12");
    expect(a.get("horizon")).toBeNull();

    const b = new URLSearchParams(simHrefFor("comparateur-enveloppes", contexte).split("?")[1]);
    expect(b.get("horizon")).toBe("12");
    expect(b.get("duree")).toBeNull();
  });

  it("ignore les grandeurs que la cible n'expose pas", () => {
    // Le comparateur ne modélise pas les frais de gestion.
    const b = new URLSearchParams(simHrefFor("comparateur-enveloppes", contexte).split("?")[1]);
    expect(b.get("frais")).toBeNull();
    expect(b.get("capital_initial")).toBe("200000");
  });

  it("n'invente rien quand la page ne sait rien", () => {
    const href = simHrefFor("pv-mobiliere", {});
    expect(href).toBe("/simulateurs?sim=pv-mobiliere");
  });
});

describe("readSimLink", () => {
  it("relit un lien produit par simHrefFor à l'identique", () => {
    const href = simHrefFor(
      "epargne-capitalisation",
      { capital_initial: 80_000, horizon_annees: 20, rendement_annuel_pct: 4.3 },
      "frais",
    );
    const link = readSimLink(href.split("?")[1]);
    expect(link?.def.id).toBe("epargne-capitalisation");
    expect(link?.values).toMatchObject({ capital_initial: 80_000, duree: 20, rendement: 4.3 });
    expect(link?.from).toBe("frais");
  });

  it("ignore un simulateur inconnu et une provenance inventée", () => {
    expect(readSimLink("sim=inconnu&capital_initial=10")).toBeNull();
    expect(readSimLink("sim=epargne-capitalisation&from=ailleurs")?.from).toBeNull();
  });

  it("écarte une valeur d'URL trafiquée", () => {
    const link = readSimLink("sim=epargne-capitalisation&duree=999&capital_initial=abc");
    expect(link?.values).toEqual({});
  });
});

describe("carryValues : report d'un simulateur à l'autre", () => {
  it("reporte les champs de même clé", () => {
    const carried = carryValues(epargne, comparateur, {
      capital_initial: 60_000,
      versement_mensuel: 300,
      rendement: 4,
    });
    expect(carried).toMatchObject({ capital_initial: 60_000, versement_mensuel: 300, rendement: 4 });
  });

  it("reporte une grandeur commune même quand la clé change", () => {
    const carried = carryValues(epargne, comparateur, { duree: 25 });
    expect(carried.horizon).toBe(25);
  });

  it("ne reporte pas une durée d'épargne vers une durée de prêt", () => {
    // credit-immobilier.duree ne porte aucune sémantique : rien ne doit passer.
    const carried = carryValues(epargne, credit, { duree: 30 });
    expect(carried.duree).toBeUndefined();
  });

  it("écarte au passage une valeur hors bornes de la cible", () => {
    // 50 ans sont valides côté épargne (max 60), pas côté comparateur (max 40).
    const carried = carryValues(epargne, comparateur, { duree: 50 });
    expect(carried.horizon).toBeUndefined();
  });
});

describe("prefillFromProfile : le profil client sert de fond", () => {
  it("remplit montant, horizon et tranche d'imposition", () => {
    const profile = { ...EMPTY_PROFILE, amount_eur: 150_000, horizon_years: 10, tmi: "41" as const };
    expect(prefillFromProfile(epargne, profile)).toMatchObject({ capital_initial: 150_000, duree: 10 });
    expect(prefillFromProfile(comparateur, profile)).toMatchObject({ capital_initial: 150_000, horizon: 10 });
    expect(prefillFromProfile(pvMobiliere, profile)).toMatchObject({ tmi: 41 });
  });

  it("ne remplit rien depuis un profil vide", () => {
    expect(prefillFromProfile(epargne, EMPTY_PROFILE)).toEqual({});
  });

  it("laisse le champ vide plutôt que d'imposer un horizon hors bornes", () => {
    const profile = { ...EMPTY_PROFILE, horizon_years: 45 }; // > max 40 du comparateur
    expect(prefillFromProfile(comparateur, profile).horizon).toBeUndefined();
    expect(prefillFromProfile(epargne, profile).duree).toBe(45); // max 60, accepté
  });
});

describe("cohérence du registre", () => {
  it("chaque grandeur déclarée existe au plus une fois par simulateur", () => {
    for (const def of SIMULATEURS) {
      const seen = new Set<string>();
      for (const f of def.fields) {
        if (!f.semantic) continue;
        expect(seen.has(f.semantic), `${def.id} déclare deux fois « ${f.semantic} »`).toBe(false);
        seen.add(f.semantic);
      }
    }
  });

  it("toutes les provenances ont un libellé", () => {
    expect(Object.values(HANDOFF_LABELS).every((l) => l.length > 0)).toBe(true);
  });
});


// ─── Le formulaire atteint sans lien doit être rempli lui aussi ──────────────
// L'onglet Simulateurs ouvre parfois un formulaire SANS passer par une URL :
// repli lexical quand le modèle est absent, ou clic sur l'un des candidats
// proposés. Il s'ouvrait alors vide, alors que les chiffres de la phrase se
// lisent sans modèle. `valuesFromSemantics` est ce que les deux chemins
// partagent désormais avec `simHrefFor`.

describe("valuesFromSemantics — mêmes valeurs que le lien, sans l'URL", () => {
  it("remplit les champs qui déclarent la grandeur", () => {
    const v = valuesFromSemantics("credit-immobilier", {
      montant_emprunte: 300_000,
      taux_credit_pct: 3.5,
      duree_credit_annees: 20,
    });
    expect(v).toEqual({ capital: 300_000, taux: 3.5, duree: 20 });
  });

  it("ignore en silence ce que le simulateur ne porte pas", () => {
    const v = valuesFromSemantics("credit-immobilier", { montant_emprunte: 300_000, versement_per: 5_000 });
    expect(v).toEqual({ capital: 300_000 });
  });

  it("rend le MÊME jeu de valeurs que le lien profond", () => {
    const semantics: SemanticValues = { versement_per: 10_000, revenu_imposable: 80_000 };
    const href = simHrefFor("per-economie-impot", semantics, "demande");
    const values = valuesFromSemantics("per-economie-impot", semantics);
    for (const [cle, valeur] of Object.entries(values)) {
      expect(href).toContain(`${cle}=${valeur}`);
    }
  });

  it("rend un objet vide pour un simulateur inconnu", () => {
    expect(valuesFromSemantics("simulateur-fantome", { capital_initial: 1000 })).toEqual({});
  });
});
