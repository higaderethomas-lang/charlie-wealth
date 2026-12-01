import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// design.md, principe 4 : jamais deux fois la même info sur un écran.
const SRC = join(__dirname, "..");
const lire = (rel: string) => readFileSync(join(SRC, rel), "utf8");
const sansCommentaires = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("fiche fonds : un repère, un endroit", () => {
  const carte = sansCommentaires(lire("app/(app)/fonds/[isin]/CharacteristicsCard.tsx"));
  const fiche = sansCommentaires(lire("app/(app)/fonds/[isin]/FundSheetClient.tsx"));

  it.each(["Encours", "Création", "Ancienneté", "Morningstar"])(
    "« %s » n'est plus répété dans Caractéristiques",
    (libelle) => {
      expect(carte).not.toContain(`"${libelle}"`);
    },
  );

  it("l'en-tête les porte, chacun affiché dès qu'il est connu", () => {
    expect(fiche).toMatch(/>Encours</);
    expect(fiche).toMatch(/>Ancienneté</);
    expect(fiche).toMatch(/>Création</);
    expect(fiche).toMatch(/<MorningstarBadge /);
    // La ligne ne dépend plus de l'encours seul.
    expect(fiche).toMatch(/fund\.aum_eur != null \|\| fund\.track_record_years != null \|\| fund\.inception_date/);
  });
});

