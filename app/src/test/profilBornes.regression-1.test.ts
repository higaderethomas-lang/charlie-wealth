import { describe, it, expect } from "vitest";
import {
  PROFILE_NUM_BOUNDS,
  GOAL_NUM_BOUNDS,
  boundedNum,
} from "@/lib/clientProfile";
import { sanitizeClientProfile } from "@/lib/profileParse";

// Le même champ du profil a un seul standard, quelle que soit la main qui le remplit.
// L'extraction IA écarte les valeurs hors bornes (« age:900 ») ; des `min`/`max` HTML
// seuls n'empêchent pas de taper autre chose dans le formulaire du CGP, et un âge de
// 100 000 ans partirait en base locale et dans le prompt de recherche.
//
// Les bornes sont une source unique dans `clientProfile`, consommée par les deux
// chemins.

describe("bornes de plausibilité du profil", () => {
  it("écarte une valeur hors bornes plutôt que de la ramener dans l'intervalle", () => {
    // La règle de l'app : écarté, jamais clampé — une aberration trahit une
    // mauvaise lecture, et un champ vide vaut mieux qu'un champ faux.
    expect(boundedNum(PROFILE_NUM_BOUNDS, "age", 100_000)).toBeUndefined();
    expect(boundedNum(PROFILE_NUM_BOUNDS, "age", -1)).toBeUndefined();
    expect(boundedNum(PROFILE_NUM_BOUNDS, "amount_eur", 1e12)).toBeUndefined();
    expect(boundedNum(PROFILE_NUM_BOUNDS, "horizon_years", 500)).toBeUndefined();
    expect(boundedNum(PROFILE_NUM_BOUNDS, "max_ter", 250)).toBeUndefined();
  });

  it("garde les valeurs plausibles, bornes incluses", () => {
    expect(boundedNum(PROFILE_NUM_BOUNDS, "age", 45)).toBe(45);
    expect(boundedNum(PROFILE_NUM_BOUNDS, "age", 0)).toBe(0);
    expect(boundedNum(PROFILE_NUM_BOUNDS, "age", 120)).toBe(120);
    expect(boundedNum(PROFILE_NUM_BOUNDS, "amount_eur", 250_000)).toBe(250_000);
    expect(boundedNum(PROFILE_NUM_BOUNDS, "horizon_years", 15)).toBe(15);
  });

  it("lit aussi une chaîne, et écarte l'illisible", () => {
    // Un champ HTML rend une chaîne : le bornage doit valoir sur les deux formes.
    expect(boundedNum(PROFILE_NUM_BOUNDS, "age", "45")).toBe(45);
    expect(boundedNum(PROFILE_NUM_BOUNDS, "age", "100000")).toBeUndefined();
    expect(boundedNum(PROFILE_NUM_BOUNDS, "age", "quarante-cinq")).toBeUndefined();
    expect(boundedNum(PROFILE_NUM_BOUNDS, "age", "")).toBeUndefined();
  });

  it("laisse passer un champ que la table ne borne pas", () => {
    // La table dit ce qu'on sait borner ; ce n'est pas une liste blanche.
    expect(boundedNum(PROFILE_NUM_BOUNDS, "champ_inconnu", 42)).toBe(42);
  });

  it("borne les champs chiffrés d'un projet", () => {
    expect(boundedNum(GOAL_NUM_BOUNDS, "target_eur", 1e12)).toBeUndefined();
    expect(boundedNum(GOAL_NUM_BOUNDS, "horizon_years", 500)).toBeUndefined();
    expect(boundedNum(GOAL_NUM_BOUNDS, "monthly_eur", 800)).toBe(800);
    expect(boundedNum(GOAL_NUM_BOUNDS, "initial_eur", 0)).toBe(0);
  });
});

describe("les deux chemins de remplissage partagent les mêmes bornes", () => {
  it("l'extraction IA écarte ce que le formulaire écarte", () => {
    // Le nerf du bug : une même valeur aberrante doit tomber, qu'elle vienne du
    // modèle ou du clavier du CGP.
    const parsed = sanitizeClientProfile({ age: 100_000, amount_eur: 250_000 });
    expect(parsed.age).toBeUndefined();
    expect(parsed.amount_eur).toBe(250_000);

    expect(boundedNum(PROFILE_NUM_BOUNDS, "age", 100_000)).toBeUndefined();
    expect(boundedNum(PROFILE_NUM_BOUNDS, "amount_eur", 250_000)).toBe(250_000);
  });

  it("l'extraction IA garde ce que le formulaire garde", () => {
    const parsed = sanitizeClientProfile({ age: 120, horizon_years: 60 });
    expect(parsed.age).toBe(120);
    expect(parsed.horizon_years).toBe(60);
    expect(boundedNum(PROFILE_NUM_BOUNDS, "age", 120)).toBe(120);
    expect(boundedNum(PROFILE_NUM_BOUNDS, "horizon_years", 60)).toBe(60);
  });
});
