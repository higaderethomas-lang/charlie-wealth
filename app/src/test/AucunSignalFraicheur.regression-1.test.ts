import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stripInternal } from "@/app/api/funds/route";
import type { Fund } from "@/lib/types";

// RÈGLE PRODUIT : aucun signal de fraîcheur n'est visible par un
// utilisateur. Ni date de mise à jour, ni « données au … », ni ancienneté d'un
// chiffre, ni complétude. Ces informations décrivent l'état de NOTRE base : sa
// qualité réelle et sa vitesse de renouvellement. Elles restent internes
// (console admin), point.
//
// Même règle que « ne jamais exposer la complétude » et que le détail de
// /api/health réservé à l'admin.
//
// Trois fuites possibles, gardées ici :
//   1. /api/funds ne renvoie pas `updated_at` : la date de dernière écriture
//      serait lisible dans l'onglet réseau. Le champ ne sert à rien côté
//      serveur et n'est pas dans la projection.
//   2. /api/funds et /api/funds/[isin] ne renvoient pas `data_completeness`.
//   3. La carte Durabilité n'affiche pas « · EET 2026-05 », qui daterait une
//      donnée À L'ÉCRAN.
//
// 🛑 `stripInternal` s'applique EN DERNIER, jamais dans `toApi` : `rankByFit`
// classe sur `data_completeness` (terme dominant) APRÈS le mapping. Le retirer
// trop tôt effondrerait le classement sans qu'aucun test n'échoue.

const RACINE = join(__dirname, "..");
const lire = (p: string) => readFileSync(join(RACINE, p), "utf8");

const fonds = (o: Partial<Fund>) => ({ isin: "FR0000000000", name: "X", ...o }) as Fund;

describe("aucun signal de fraîcheur ne sort du produit", () => {
  it("retire complétude et date d'écriture de la réponse", () => {
    const [f] = stripInternal([
      fonds({ data_completeness: 100, updated_at: "2026-08-03T19:33:53Z", ter: 1.2 }),
    ]);
    expect(f).not.toHaveProperty("data_completeness");
    expect(f).not.toHaveProperty("updated_at");
    // Le reste de la fiche est intact : on retire, on ne réécrit pas.
    expect(f.ter).toBe(1.2);
    expect(f.isin).toBe("FR0000000000");
  });

  it("ne casse pas sur un fonds qui n'a ni l'un ni l'autre", () => {
    const [f] = stripInternal([fonds({ ter: 0.3 })]);
    expect(f.ter).toBe(0.3);
    expect(stripInternal([])).toEqual([]);
  });

  it("ne mute pas l'entrée (le classement lit encore la complétude)", () => {
    const entree = fonds({ data_completeness: 80 });
    stripInternal([entree]);
    expect(entree.data_completeness).toBe(80);
  });

  it("n'expose plus updated_at dans la projection du screener", () => {
    const src = lire("app/api/funds/route.ts");
    const cols = /const COLS = \[([\s\S]*?)\]\.join/.exec(src)![1];
    expect(cols).not.toMatch(/"updated_at"/);
    // La complétude reste LUE (rankByFit en dépend) mais doit être retirée après.
    expect(cols).toMatch(/"data_completeness"/);
    expect(src).toMatch(/data: stripInternal\(/);
  });

  it("n'envoie ni complétude ni date au client sur la fiche fonds", () => {
    for (const p of ["app/api/funds/[isin]/route.ts", "app/(app)/fonds/[isin]/page.tsx"]) {
      const src = lire(p);
      expect(src, `${p} renvoie encore la complétude`)
        .not.toMatch(/^\s*data_completeness:/m);
      expect(src, `${p} renvoie encore une date d'EET`)
        .not.toMatch(/^\s*esg_exclusions_updated_at:/m);
    }
  });

  it("n'affiche aucune date de mise à jour dans l'interface", () => {
    // La carte Durabilité était le seul écran à dater une donnée.
    expect(lire("app/(app)/fonds/[isin]/DurabiliteCard.tsx"))
      .not.toMatch(/esg_exclusions_updated_at\s*(&&|\?)/);
  });
});
