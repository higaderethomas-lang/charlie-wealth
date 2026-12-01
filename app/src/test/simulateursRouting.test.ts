import { describe, it, expect } from "vitest";
import { routeQuery } from "../lib/simulateurs/match";
import { SIMULATEUR_BY_ID } from "../lib/simulateurs/registry";

// Banc d'essai du routage DÉTERMINISTE vers les simulateurs du registre : des demandes
// telles qu'un CGP les écrit, et le simulateur qui doit s'ouvrir. Aucun modèle,
// aucun appel réseau — chaque demande routée ici est un appel d'API économisé,
// et surtout un formulaire qui s'ouvre tout de suite.
//
// C'est aussi la GARDE du lexique : les alias du registre pèsent quatre fois un
// mot de titre, donc en ajouter un peut détourner une demande voisine. Toute
// modification d'`aliases` se relit ici.

const BANC: [string, string][] = [
  // ── Nue-propriété (achat) ──────────────────────────────────────────────────
  ["Acheter en nue-propriété un appartement de 300 k€", "nue-propriete"],

  // ── Fiscalité du particulier ───────────────────────────────────────────────
  ["Quel impôt sur le revenu pour un couple avec 2 enfants et 80 k€ de revenus", "impot-revenu"],
  ["Dans quelle tranche marginale se situe mon client", "impot-revenu"],
  ["Combien d'impôt en moins s'il verse 5 000 € sur son PER", "per-economie-impot"],
  ["L'économie d'impôt d'un versement sur le plan épargne retraite", "per-economie-impot"],
  ["L'économie d'impôt d'un FCPI de 10 000 €", "defisc-fcpi-fip"],
  ["Réduire l'impôt sur le revenu avec un FIP", "defisc-fcpi-fip"],
  ["La plus-value immobilière sur une résidence secondaire vendue 400 k€", "plus-value-immobiliere"],
  ["Vendre des titres : PFU ou barème progressif", "pv-mobiliere"],
  ["La fiscalité d'un rachat sur son assurance vie de 150 k€", "av-rachat"],
  ["Un rachat partiel après huit ans, quelle imposition", "av-rachat"],

  // ── Immobilier et crédit ───────────────────────────────────────────────────
  ["Quelle capacité d'emprunt pour un couple qui gagne 90 k€ par an", "credit-immobilier"],
  ["Simuler un crédit immobilier de 300 000 € sur 20 ans à 3,5 %", "credit-immobilier"],
  ["Quelle mensualité pour emprunter 250 k€", "credit-immobilier"],
  ["Louer en meublé : micro-BIC ou réel", "lmnp"],
  ["Simuler un investissement LMNP", "lmnp"],
  ["Des travaux sur un bien loué nu, quel déficit imputable", "deficit-foncier"],
  ["Investir en SCPI à crédit, quel revenu net", "scpi"],

  // ── Épargne, retraite, projection ──────────────────────────────────────────
  ["Combien rapporte 100 000 € placés à 4 % pendant 15 ans", "epargne-capitalisation"],
  ["Combien épargner par mois pour avoir 200 k€ dans 20 ans", "epargne-capitalisation"],
  ["Quel capital dans 10 ans avec 500 € par mois", "epargne-capitalisation"],
  ["Quel sera le déficit de revenus de mon client à la retraite", "retraite-deficit"],
  ["Estimer sa pension et le taux de remplacement", "retraite-deficit"],

  // ── Enveloppes et entreprise ───────────────────────────────────────────────
  ["Assurance vie ou PEA pour placer 100 k€", "comparateur-enveloppes"],
  ["Faire le bilan patrimonial de mon client", "bilan-patrimonial"],
];

describe("routage déterministe : une demande, un simulateur", () => {
  for (const [phrase, attendu] of BANC) {
    it(`« ${phrase} » → ${attendu}`, () => {
      const { id, candidates } = routeQuery(phrase);
      // Message parlant en cas d'échec : ce qui a été proposé à la place.
      expect(id ?? `aucun (candidats : ${candidates.join(", ") || "néant"})`).toBe(attendu);
    });
  }

  it("chaque cible du banc existe dans le registre", () => {
    for (const [, id] of BANC) expect(SIMULATEUR_BY_ID[id], id).toBeTruthy();
  });

  it("une demande hors sujet n'ouvre aucun simulateur d'office", () => {
    expect(routeQuery("bonjour, un renseignement").id).toBeNull();
    expect(routeQuery("").id).toBeNull();
  });

  // Sujets hors périmètre, ne pas implémenter : ni ouverture ni proposition.
  it("un sujet hors périmètre n'ouvre ni ne propose rien", () => {
    for (const phrase of [
      "Donner la nue-propriété d'un bien en gardant l'usufruit",
      "Quelle valeur d'usufruit pour un usufruitier de 70 ans",
      "Le quasi-usufruit sur une somme d'argent de 300 k€",
      "IFI d'un patrimoine immobilier de 2,4 M€",
    ]) {
      expect(routeQuery(phrase), phrase).toEqual({ id: null, candidates: [] });
    }
  });
});
