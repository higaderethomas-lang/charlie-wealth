import { describe, it, expect } from "vitest";
import { sanitizeClientProfile } from "../lib/profileParse";

// sanitizeClientProfile durcit la sortie brute du LLM pour le profil client :
// seuls les champs RichClientProfile connus, valeurs d'enum autorisées et nombres
// dans les bornes plausibles sont conservés. Renvoie un objet PARTIEL.

describe("sanitizeClientProfile", () => {
  it("retourne {} pour une entrée non-objet", () => {
    expect(sanitizeClientProfile(null)).toEqual({});
    expect(sanitizeClientProfile("oops")).toEqual({});
    expect(sanitizeClientProfile(42)).toEqual({});
  });

  it("écarte les clés inconnues (hallucinations)", () => {
    expect(sanitizeClientProfile({ foo: "bar", risk_profile: "prudent" })).toEqual({
      risk_profile: "prudent",
    });
  });

  it("garde les enums scalaires valides et écarte les invalides", () => {
    expect(
      sanitizeClientProfile({
        risk_profile: "equilibre",
        esg: "art9",
        objectif: "retraite",
        tmi: "41",
        perte_max: "20",
        experience: "informe",
        management: "passif",
        income_need: "regulier",
        reaction_baisse: "renforcer",
        versements: "mensuel",
      }),
    ).toEqual({
      risk_profile: "equilibre",
      esg: "art9",
      objectif: "retraite",
      tmi: "41",
      perte_max: "20",
      experience: "informe",
      management: "passif",
      income_need: "regulier",
      reaction_baisse: "renforcer",
      versements: "mensuel",
    });
    // Valeurs hors enum → champs écartés.
    expect(
      sanitizeClientProfile({ risk_profile: "turbo", esg: "vert", management: "hybride", tmi: 41 }),
    ).toEqual({});
  });

  it("filtre les tableaux aux valeurs autorisées et dédoublonne", () => {
    expect(
      sanitizeClientProfile({
        envelopes: ["PEA", "MARS", "PER", "PEA"],
        exclusions: ["tabac", "bidon"],
        geographies: ["monde", "lune"],
        asset_classes: ["actions", "crypto", "scpi"],
      }),
    ).toEqual({
      envelopes: ["PEA", "PER"],
      exclusions: ["tabac"],
      geographies: ["monde"],
      asset_classes: ["actions", "scpi"],
    });
    // Plus aucune valeur valide → le champ disparaît (pas de tableau vide).
    expect(sanitizeClientProfile({ envelopes: ["MARS"] })).toEqual({});
    // Pas un tableau → écarté.
    expect(sanitizeClientProfile({ envelopes: "PEA" })).toEqual({});
  });

  it("borne les nombres et coerce les chaînes numériques", () => {
    expect(
      sanitizeClientProfile({ age: 45, amount_eur: 50000, horizon_years: 10, max_ter: 1.5 }),
    ).toEqual({ age: 45, amount_eur: 50000, horizon_years: 10, max_ter: 1.5 });
    expect(sanitizeClientProfile({ amount_eur: "50000" })).toEqual({ amount_eur: 50000 });
    // Hors bornes → écartés.
    expect(sanitizeClientProfile({ age: 900 })).toEqual({});
    expect(sanitizeClientProfile({ amount_eur: -5 })).toEqual({});
    expect(sanitizeClientProfile({ horizon_years: 200 })).toEqual({});
    expect(sanitizeClientProfile({ max_ter: 999 })).toEqual({});
    expect(sanitizeClientProfile({ age: "quarante" })).toEqual({}); // NaN écarté
  });

  it("ne conserve no_entry_fee que s'il vaut strictement true", () => {
    expect(sanitizeClientProfile({ no_entry_fee: true })).toEqual({ no_entry_fee: true });
    expect(sanitizeClientProfile({ no_entry_fee: false })).toEqual({});
    expect(sanitizeClientProfile({ no_entry_fee: "true" })).toEqual({});
  });

  it("parse les goals, assigne des ids déterministes et remplit les défauts", () => {
    const out = sanitizeClientProfile({
      goals: [
        { label: "Apport immobilier", target_eur: 80000, horizon_years: 5, priority: "vital" },
        { target_eur: 30000 }, // label vide mais montant présent → conservé
      ],
    });
    expect(out.goals).toHaveLength(2);
    expect(out.goals![0]).toEqual({
      id: "imported-g0",
      label: "Apport immobilier",
      target_eur: 80000,
      horizon_years: 5,
      initial_eur: null,
      monthly_eur: null,
      priority: "vital",
    });
    // 2ᵉ projet : id déterministe par index, priorité par défaut (important).
    expect(out.goals![1].id).toBe("imported-g1");
    expect(out.goals![1].priority).toBe("important");
    expect(out.goals![1].label).toBe("");
  });

  it("ignore les goals vides et écarte les champs de goal hors bornes/enum", () => {
    // Projet sans label ET sans target_eur → ignoré (pas de champ signifiant).
    expect(sanitizeClientProfile({ goals: [{}] })).toEqual({});
    expect(sanitizeClientProfile({ goals: [{ horizon_years: 5 }] })).toEqual({});
    // Un projet vide entre deux valides : conserve les valides, réindexe les ids.
    const out = sanitizeClientProfile({
      goals: [
        { label: "Retraite", target_eur: 200000, priority: "bidon", horizon_years: 999 },
        {}, // vide
      ],
    });
    expect(out.goals).toHaveLength(1);
    expect(out.goals![0].priority).toBe("important"); // enum invalide → défaut
    expect(out.goals![0].horizon_years).toBeNull(); // hors bornes → écarté
    // goals absent ou non-tableau → pas de champ goals.
    expect(sanitizeClientProfile({ goals: "aucun" })).toEqual({});
  });
});
