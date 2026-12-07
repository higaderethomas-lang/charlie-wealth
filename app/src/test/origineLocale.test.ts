import { describe, it, expect } from "vitest";
import { estOrigineLocale } from "@/lib/origineLocale";
import { creerSession, lireSession, viderSessions, DUREE_SESSION_MS, SESSIONS_MAX } from "@/lib/depot/session";

const req = (url: string, headers: Record<string, string> = {}) => new Request(url, { method: "POST", headers });

describe("estOrigineLocale", () => {
  it("accepte 127.0.0.1, localhost et [::1]", () => {
    for (const u of ["http://127.0.0.1:3000/x", "http://localhost:3000/x", "http://[::1]:3000/x"]) {
      expect(estOrigineLocale(req(u))).toBe(true);
    }
  });
  it("refuse un hôte distant", () => {
    expect(estOrigineLocale(req("https://exemple.com/x"))).toBe(false);
    expect(estOrigineLocale(req("http://192.168.1.4:3000/x"))).toBe(false);
  });
  it("accepte une origine locale, refuse une origine distante ou illisible", () => {
    expect(estOrigineLocale(req("http://localhost/x", { origin: "http://localhost:3000" }))).toBe(true);
    expect(estOrigineLocale(req("http://localhost/x", { origin: "https://exemple.com" }))).toBe(false);
    expect(estOrigineLocale(req("http://localhost/x", { origin: "pas une url" }))).toBe(false);
  });
  it("refuse un en-tête Host distant", () => {
    expect(estOrigineLocale(req("http://localhost/x", { host: "exemple.com" }))).toBe(false);
    expect(estOrigineLocale(req("http://localhost/x", { host: "localhost:3000" }))).toBe(true);
  });
});

describe("session de dépôt", () => {
  const base = { tableau: { entetes: [], lignes: [] }, nomFichier: "a.csv", origine: "ia" as const };
  it("expire après 30 minutes", () => {
    viderSessions();
    const j = creerSession(base, 1000);
    expect(lireSession(j, 1000 + DUREE_SESSION_MS)).not.toBeNull();
    expect(lireSession(j, 1000 + DUREE_SESSION_MS + 1)).toBeNull();
  });
  it("garde au plus 3 sessions, la plus ancienne part", () => {
    viderSessions();
    const js = Array.from({ length: SESSIONS_MAX + 1 }, (_, i) => creerSession(base, 1000 + i));
    expect(lireSession(js[0], 2000)).toBeNull();
    expect(lireSession(js[3], 2000)).not.toBeNull();
  });
});
