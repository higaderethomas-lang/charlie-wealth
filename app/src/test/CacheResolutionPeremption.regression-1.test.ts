import { describe, it, expect } from "vitest";

// Une résolution d'identité n'est jamais DÉFINITIVE.
//
// Si le cache faisait expirer les miss (30 j) mais jamais les hits, un résolveur
// fautif (par exemple de vrais noms d'ACTIONS, Apple ou Nike, attribués à des
// ISIN de fonds) continuerait d'être servi après sa correction : les noms
// devenus impossibles à produire resteraient dans le cache et arriveraient dans
// le relevé du client. Corriger le résolveur doit suffire à invalider ce qu'il a
// mal produit.
//
// Deux verrous, pour deux causes distinctes :
//   • RESOLVER_VERSION — le code change, les entrées de l'ancienne logique
//     tombent. Couvre l'erreur qu'on a DÉTECTÉE et corrigée.
//   • HIT_TTL_DAYS (90 j) — filet pour l'erreur que personne n'a remarquée,
//     typiquement une source qui se met à répondre autre chose sans qu'aucun
//     correctif ne vienne bumper la version.

import { verdictCache, RESOLVER_VERSION } from "@/lib/externalFund";

const JOUR = 86_400_000;
const MAINTENANT = new Date("2026-08-04T12:00:00Z").getTime();
const ilYA = (jours: number) => new Date(MAINTENANT - jours * JOUR).toISOString();

const ligne = (o: Partial<Parameters<typeof verdictCache>[0]>) => ({
  miss: false,
  resolved_at: ilYA(1),
  resolver_version: RESOLVER_VERSION,
  ...o,
});

describe("péremption du cache de résolution d'identité", () => {
  it("sert un hit récent de la version courante", () => {
    expect(verdictCache(ligne({}), MAINTENANT)).toBe("hit");
  });

  it("re-résout les faux noms figés par l'ancien résolveur", () => {
    // Le cas type : entrée écrite six jours plus tôt par la v1 (« Apple Inc » sur un
    // ISIN de fonds). Récente — un TTL seul ne l'aurait pas rattrapée.
    expect(
      verdictCache(ligne({ resolved_at: ilYA(6), resolver_version: "v1" }), MAINTENANT),
    ).toBe("perime");
  });

  it("re-résout une entrée sans version (antérieure au versionnage)", () => {
    expect(verdictCache(ligne({ resolver_version: null }), MAINTENANT)).toBe("perime");
  });

  it("périme un hit trop vieux même si la version est bonne", () => {
    // Filet : la source répond autre chose, personne ne l'a vu, aucun bump.
    expect(verdictCache(ligne({ resolved_at: ilYA(91) }), MAINTENANT)).toBe("perime");
    expect(verdictCache(ligne({ resolved_at: ilYA(89) }), MAINTENANT)).toBe("hit");
  });

  it("garde le délai plus court des miss, inchangé", () => {
    expect(verdictCache(ligne({ miss: true, resolved_at: ilYA(29) }), MAINTENANT)).toBe("miss");
    expect(verdictCache(ligne({ miss: true, resolved_at: ilYA(31) }), MAINTENANT)).toBe("perime");
  });

  it("re-tente un miss récent si le résolveur a changé", () => {
    // Le résolveur corrigé trouve peut-être ce que l'ancien ratait : la version
    // l'emporte sur la fraîcheur du miss.
    expect(
      verdictCache(ligne({ miss: true, resolved_at: ilYA(1), resolver_version: "v1" }), MAINTENANT),
    ).toBe("perime");
  });

  it("ne parie pas sur une date illisible", () => {
    expect(verdictCache(ligne({ resolved_at: "pas-une-date" }), MAINTENANT)).toBe("perime");
  });

  it("un hit ne peut plus être définitif, quelle que soit son ancienneté", () => {
    // La propriété qui manquait : au-delà d'un an, plus rien n'est servi.
    for (const jours of [100, 200, 365, 10_000]) {
      expect(verdictCache(ligne({ resolved_at: ilYA(jours) }), MAINTENANT)).toBe("perime");
    }
  });
});
