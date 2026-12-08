import { describe, it, expect } from "vitest";
import { aDuTravail, capturerTravail, lireDossierCourant, restaurerTravail } from "@/lib/dossierTravail";

function stockage(init: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(init));
  return {
    get length() { return m.size; },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
  } as Storage;
}

describe("travail en cours et dossier", () => {
  it("capture les clés de travail, pas le cabinet ni l'identité du dossier", () => {
    const s = {
      local: stockage({ charlie_client_profile: "P", charlie_cabinet_settings: "C" }),
      session: stockage({ charlie_studio_snapshot: "S", charlie_dossier_courant: '{"id":"1","nom":"x"}' }),
    };
    const c = capturerTravail(s);
    expect(c).toEqual({ local: { charlie_client_profile: "P" }, session: { charlie_studio_snapshot: "S" } });
    expect(aDuTravail(c)).toBe(true);
    expect(aDuTravail({ local: {}, session: {} })).toBe(false);
  });

  it("restaure les seules clés connues et note le dossier ouvert", () => {
    const s = { local: stockage({ charlie_cabinet_settings: "C" }), session: stockage() };
    restaurerTravail(
      { local: { charlie_client_profile: "P", intrus: "x" }, session: { charlie_studio_snapshot: "S" } },
      { id: "d1", nom: "Durand" },
      s,
    );
    expect(s.local.getItem("charlie_client_profile")).toBe("P");
    expect(s.local.getItem("intrus")).toBeNull();
    expect(s.local.getItem("charlie_cabinet_settings")).toBe("C");
    expect(s.session.getItem("charlie_studio_snapshot")).toBe("S");
    expect(lireDossierCourant(s)).toEqual({ id: "d1", nom: "Durand" });
  });

  it("dossier courant illisible : aucun", () => {
    expect(lireDossierCourant({ local: stockage(), session: stockage({ charlie_dossier_courant: "{oups" }) })).toBeNull();
  });
});
