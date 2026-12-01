import { describe, it, expect } from "vitest";
import {
  DEFAULT_MILLESIME,
  anneesImposition,
  millesimeBareme,
  noteBaremeProvisoire,
  optionsAnneeImposition,
  plafondPerTns,
} from "@/lib/simulateurs/fiscal";
import { SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";

// Pour un versement PER fait en 2026, l'année d'imposition « 2027 (revenus 2026) »
// doit être proposée. La liste n'est pas codée en dur : elle se dérive de la date du
// jour.

const LE_14_OCTOBRE_2026 = new Date("2026-10-14T12:00:00");

describe("années d'imposition dérivées de la date du jour", () => {
  it("en 2026 : 2027 (revenus 2026) en tête, puis 2026 et 2025", () => {
    expect(anneesImposition(LE_14_OCTOBRE_2026)).toEqual([2027, 2026, 2025]);
    expect(optionsAnneeImposition(LE_14_OCTOBRE_2026)).toEqual([
      { value: "2027", label: "2027 (revenus 2026)" },
      { value: "2026", label: "2026 (revenus 2025)" },
      { value: "2025", label: "2025 (revenus 2024)" },
    ]);
  });

  it("suit le calendrier : en 2028, 2029 (revenus 2028) en tête", () => {
    expect(anneesImposition(new Date("2028-03-01T12:00:00"))[0]).toBe(2029);
  });

  it("le champ du simulateur PER propose l'année d'un versement fait aujourd'hui, par défaut", () => {
    // Le registre est construit au chargement du module : la liste se juge par
    // rapport à l'année courante, pas à une date figée.
    const champ = SIMULATEUR_BY_ID["per-economie-impot"].fields.find((f) => f.key === "millesime");
    const suivante = String(new Date().getFullYear() + 1);
    expect(champ?.options?.[0]?.value).toBe(suivante);
    expect(champ?.default).toBe(suivante);
  });

  it("le champ de sortie du PER partage la même liste", () => {
    const sortie = SIMULATEUR_BY_ID["per-sortie"].fields.find((f) => f.key === "millesime");
    const entree = SIMULATEUR_BY_ID["per-economie-impot"].fields.find((f) => f.key === "millesime");
    expect(sortie?.options).toEqual(entree?.options);
    expect(sortie?.default).toBe(String(DEFAULT_MILLESIME));
  });
});

describe("barème d'une année pas encore votée", () => {
  it("applique le dernier barème voté, et le dit", () => {
    expect(millesimeBareme(2027)).toBe(DEFAULT_MILLESIME);
    expect(millesimeBareme(2026)).toBe(2026);
    expect(millesimeBareme(2025)).toBe(2025);
    expect(millesimeBareme(2020)).toBe(2025);
    expect(noteBaremeProvisoire(2026)).toBeNull();
    expect(noteBaremeProvisoire(2027)).toBe(
      "Barème 2027 pas encore voté : celui de 2026 (revenus 2025) est appliqué.",
    );
  });
});

describe("simulateur PER : un versement 2026 déclaré en 2027", () => {
  const def = SIMULATEUR_BY_ID["per-economie-impot"];
  const base = {
    revenu_net_imposable: 200_000, revenus_pro: 200_000, versement: 20_000,
    situation: "seul", enfants: 0,
  };

  it("calcule sans planter, au barème 2026, et l'annonce", () => {
    const r = def.compute({ ...base, millesime: "2027" });
    expect(r.notes).toContain("Barème 2027 pas encore voté : celui de 2026 (revenus 2025) est appliqué.");
    // Même barème que 2026 : même impôt avant versement.
    const r26 = def.compute({ ...base, millesime: "2026" });
    const irAvant = (x: typeof r) => x.kpis.find((k) => /avant/i.test(k.label))?.value;
    expect(irAvant(r)).toBe(irAvant(r26));
  });

  it("assoit le plafond sur le versement 2026 (PASS 2026 pour un TNS)", () => {
    const r = def.compute({ ...base, revenus_pro: 400_000, statut: "tns", millesime: "2027" });
    const plafond = Math.round(plafondPerTns(2026, 400_000)); // au-delà de 8 PASS
    expect(plafond).toBe(88_911);
    expect(r.notes!.some((n) => n.includes("versement 2026") && n.replace(/\s/g, "").includes("88911"))).toBe(true);
  });

  it("sans barème provisoire, pas de note", () => {
    const r = def.compute({ ...base, millesime: "2026" });
    expect(r.notes!.some((n) => n.includes("pas encore voté"))).toBe(false);
  });
});
