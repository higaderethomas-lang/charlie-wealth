import { describe, it, expect } from "vitest";
import { keywords, matchSimulateurs, normalize, routeQuery } from "../lib/simulateurs/match";
import { SIMULATEUR_BY_ID } from "../lib/simulateurs/registry";

describe("normalize / keywords", () => {
  it("retire accents et ponctuation", () => {
    expect(normalize("Économie d'impôt, PER ?")).toBe("economie d impot per");
  });
  it("ne garde que les mots signifiants, au singulier", () => {
    const k = keywords("Combien de droits de donation pour mes enfants ?");
    expect(k).toContain("droit");
    expect(k).toContain("donation");
    expect(k).toContain("enfant");
    expect(k).not.toContain("combien"); // mot vide
    expect(k).not.toContain("pour"); // trop court / vide
  });
  it("ne renvoie rien pour un texte sans mot exploitable", () => {
    expect(keywords("et ?")).toEqual([]);
  });
});

describe("matchSimulateurs — routage déterministe", () => {
  it("place le simulateur PER en tête d'une demande de déduction PER", () => {
    const hits = matchSimulateurs("Mon client verse 5 000 € sur son PER, quelle économie d'impôt ?");
    expect(hits[0].id).toBe("per-economie-impot");
  });

  it("ne propose rien pour une donation de nue-propriété (hors périmètre)", () => {
    expect(matchSimulateurs("Donner la nue-propriété d'un appartement à ma fille en gardant l'usufruit")).toEqual([]);
  });

  it("ne renvoie que des ids du registre, triés par score décroissant", () => {
    const hits = matchSimulateurs("crédit immobilier mensualité capacité d'emprunt");
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) expect(SIMULATEUR_BY_ID[h.id]).toBeDefined();
    for (let i = 1; i < hits.length; i++) {
      expect(hits[i - 1].score).toBeGreaterThanOrEqual(hits[i].score);
    }
  });

  it("plafonne le nombre de propositions", () => {
    expect(matchSimulateurs("impôt retraite crédit immobilier épargne", 2).length).toBeLessThanOrEqual(2);
  });

  it("renvoie une liste vide sur une demande hors sujet", () => {
    expect(matchSimulateurs("bonjour")).toEqual([]);
    expect(matchSimulateurs("   ")).toEqual([]);
  });
});

describe("bruit du langage naturel (défauts vus en conditions réelles)", () => {
  it("ignore les nombres, qui ne désignent aucun simulateur", () => {
    // « 500 000 € » faisait remonter des defs sans rapport dont la description
    // contenait le même montant d'exemple.
    expect(keywords("500 000 € à mes deux enfants")).not.toContain("500");
    expect(keywords("500 000 € à mes deux enfants")).not.toContain("000");
  });

  it("ne laisse pas un mot passe-partout commander le routage", () => {
    // « impôt » vit dans une quinzaine de defs, « LMNP » dans une seule : la
    // question LMNP ne doit pas être noyée par le vocabulaire fiscal commun.
    const hits = matchSimulateurs("Rentabilité d'un investissement LMNP avec impôt");
    expect(hits[0].id).toBe("lmnp");
  });

  it("propose plutôt que d'imposer quand deux simulateurs se disputent la phrase", () => {
    // « TMI » et « combien d'impôt » sont de vrais alias du simulateur d'impôt
    // sur le revenu ; seul « en moins » désigne le PER, et ça, le routage par
    // mots-clés ne le voit pas. Il ne doit donc pas trancher tout seul.
    const r = routeQuery("Mon client verse 5 000 € sur son PER, TMI 41 %. Combien d'impôt en moins ?");
    expect(r.id).toBeNull();
    expect(r.candidates).toContain("per-economie-impot");
    expect(r.candidates).toContain("impot-revenu");
  });

  it("ouvre sans hésiter quand un seul simulateur est désigné", () => {
    for (const [phrase, attendu] of [
      ["Rentabilité d'un investissement LMNP", "lmnp"],
      ["Capacité d'emprunt pour un crédit immobilier sur 20 ans", "credit-immobilier"],
    ] as const) {
      expect(routeQuery(phrase).id, phrase).toBe(attendu);
    }
  });

  it("n'ouvre ni ne propose rien sur un sujet que le catalogue ne chiffre pas", () => {
    for (const phrase of [
      "Combien d'IFI pour 3 M€ de patrimoine immobilier ?",
      "Droits de donation sur 200 k€ à un enfant",
      "Droits de succession sur 500 k€ transmis à deux enfants",
      "Démembrement d'un appartement de 400 k€, usufruitier de 65 ans",
      "Le quasi-usufruit sur une somme d'argent de 300 k€",
      "Quelle valeur d'usufruit pour un usufruitier de 70 ans",
      "Assurance vie et clause bénéficiaire pour transmettre 400 k€",
      "Pacte Dutreil sur une holding animatrice",
    ]) {
      expect(routeQuery(phrase), phrase).toEqual({ id: null, candidates: [] });
    }
  });

  it("l'achat en nue-propriété, lui, reste au catalogue", () => {
    expect(routeQuery("Acheter en nue-propriété un appartement de 300 k€").id).toBe("nue-propriete");
  });
});

describe("routeQuery — verdict pour l'écran de demande", () => {
  it("ouvre le simulateur quand un seul se détache", () => {
    const r = routeQuery("économie d'impôt sur un versement PER de 5 000 €");
    expect(r.id).toBe("per-economie-impot");
    expect(r.candidates).toEqual([]);
  });

  it("propose plusieurs simulateurs quand ils se valent", () => {
    // « Plus-value » nourrit l'immobilier, les valeurs mobilières et la cession
    // d'entreprise à parts presque égales. (Aucune copie de simulateur ne nomme les
    // sujets hors périmètre, cf. simulateursHorsPerimetre.regression-1.)
    const r = routeQuery("plus-value");
    expect(r.id).toBeNull();
    expect(r.candidates.length).toBeGreaterThan(1);
    for (const id of r.candidates) expect(SIMULATEUR_BY_ID[id]).toBeDefined();
  });

  it("ne route pas une demande qui ne parle que de sujets hors périmètre", () => {
    expect(routeQuery("donation succession")).toEqual({ id: null, candidates: [] });
  });

  it("ne route rien quand la demande n'évoque aucun simulateur", () => {
    expect(routeQuery("bonjour")).toEqual({ id: null, candidates: [] });
  });
});
