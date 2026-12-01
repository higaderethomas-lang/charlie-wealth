import { describe, it, expect } from "vitest";
import { buildRemuneration, type RemuHolding } from "@/lib/remuneration";

// Régression : l'optimiseur garde parfois un candidat à 0 % (il reste aligné sur
// la matrice de covariance pour les curseurs). Les surfaces par fonds l'excluent
// déjà — compteur « N supports », exposition, backtest, lien Frais — mais le
// tableau « Frais & rémunération » le listait encore, en « 0 € / — ». On lisait
// donc 7 lignes sous un titre annonçant 6 supports.
//
// Le correctif filtre les poids nuls en amont, dans StudioResults. Ce test tient
// l'invariant qui le rend sûr : une ligne à montant nul n'apporte RIEN aux
// totaux, donc la retirer ne déplace aucun chiffre — elle ne fait que disparaître.

const DETENUS: RemuHolding[] = [
  { isin: "FR0000000001", name: "Fonds Actions Monde", amount: 60_000, terFrac: 0.018, retroFallbackFrac: 0.008 },
  { isin: "FR0000000002", name: "Fonds Obligations Euro", amount: 30_000, terFrac: 0.009, retroFallbackFrac: 0.004 },
  { isin: "FR0000000003", name: "Fonds Monétaire", amount: 10_000, terFrac: 0.002, retroFallbackFrac: 0.001 },
];

// Le candidat laissé à 0 % par l'optimiseur : présent dans result.lines, jamais
// détenu. Son montant est nul parce qu'il est proportionnel au poids.
const CANDIDAT_A_ZERO: RemuHolding = {
  isin: "FR0000000004",
  name: "Fonds Crédit (candidat non retenu)",
  amount: 0,
  terFrac: 0.011,
  retroFallbackFrac: 0.005,
};

const OPTS = { terMoyenPct: 1.37, contractFeePct: 0.8, contractEntryPct: 0 };

describe("Rémunération — candidat à poids nul", () => {
  it("ne produit aucune ligne pour un support non détenu", () => {
    const remu = buildRemuneration(DETENUS, null, OPTS);
    expect(remu.lines).toHaveLength(3);
    expect(remu.lines.map((l) => l.isin)).not.toContain(CANDIDAT_A_ZERO.isin);
  });

  it("le retirer ne déplace aucun total (l'invariant du correctif)", () => {
    const sansCandidat = buildRemuneration(DETENUS, null, OPTS);
    const avecCandidat = buildRemuneration([...DETENUS, CANDIDAT_A_ZERO], null, OPTS);

    expect(sansCandidat.recurringAnnual).toBe(avecCandidat.recurringAnnual);
    expect(sansCandidat.ucAnnual).toBe(avecCandidat.ucAnnual);
    expect(sansCandidat.contractAnnual).toBe(avecCandidat.contractAnnual);
    expect(sansCandidat.entryOnce).toBe(avecCandidat.entryOnce);
    expect(sansCandidat.retroRatePct).toBe(avecCandidat.retroRatePct);
    expect(sansCandidat.clientCostPct).toBe(avecCandidat.clientCostPct);
    expect(sansCandidat.clientCostAnnual).toBe(avecCandidat.clientCostAnnual);
  });

  it("sans le filtre, le candidat s'affichait bien en ligne morte", () => {
    // Documente le défaut corrigé : le moteur mappe une ligne par holding reçu,
    // c'est donc à l'appelant de ne pas lui passer les poids nuls.
    const avecCandidat = buildRemuneration([...DETENUS, CANDIDAT_A_ZERO], null, OPTS);
    const morte = avecCandidat.lines.find((l) => l.isin === CANDIDAT_A_ZERO.isin);
    expect(morte).toBeTruthy();
    expect(morte!.amount).toBe(0);
    expect(morte!.retroAnnual).toBe(0);
  });
});
