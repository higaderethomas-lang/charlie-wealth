import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── lireSerieVl : la série de la fiche fonds n'est plus tronquée à 1 000 points ──
//
// Régression. La fiche de Carmignac Patrimoine A (FR0010135103,
// 1 243 VL sur 5 ans) lisait ses VL en ordre CROISSANT avec `.limit(1000)` : PostgREST
// rendait les 1 000 plus anciennes, la courbe s'arrêtait en octobre 2025 et le bouton
// « 3A » couvrait deux ans. Même coupe dans `/api/funds/[isin]` et dans le rapport
// PowerPoint (`.limit(1600)`, écrêté à 1 000).
//
// Le faux client reproduit le plafond DUR de PostgREST : toute réponse est écrêtée à
// 1 000 lignes, quel que soit le `.limit()` ou le `.range()` demandé.

const PG_CAP = 1000;
let serie: string[] = [];
let requetes = 0;

function builder() {
  const st: { asc: boolean; gte: string | null; range: [number, number] | null; limit: number | null } =
    { asc: true, gte: null, range: null, limit: null };
  const b: any = {
    select: () => b,
    eq: () => b,
    gte: (_c: string, v: string) => { st.gte = v; return b; },
    order: (_c: string, o?: { ascending?: boolean }) => { st.asc = o?.ascending !== false; return b; },
    limit: (n: number) => { st.limit = n; return b; },
    range: (a: number, z: number) => { st.range = [a, z]; return b; },
    then: (resolve: (v: unknown) => unknown) => {
      requetes++;
      let d = serie.filter((x) => !st.gte || x >= st.gte).sort();
      if (!st.asc) d.reverse();
      if (st.range) d = d.slice(st.range[0], st.range[1] + 1);
      else if (st.limit != null) d = d.slice(0, st.limit);
      d = d.slice(0, PG_CAP);
      return Promise.resolve({ data: d.map((price_date) => ({ price_date, nav: 100 })), error: null }).then(resolve);
    },
  };
  return b;
}

vi.mock("@/lib/db", () => ({ db: { from: () => builder() } }));

import { lireSerieVl } from "@/lib/serieVl";

/** `n` jours ouvrés consécutifs finissant le 2026-10-07. */
function joursOuvres(n: number): string[] {
  const out: string[] = [];
  const d = new Date("2026-10-07T00:00:00Z");
  while (out.length < n) {
    const j = d.getUTCDay();
    if (j !== 0 && j !== 6) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return out.reverse();
}

describe("lireSerieVl", () => {
  beforeEach(() => {
    requetes = 0;
  });

  it("rend toute la série au-delà de 1 000 points, jusqu'à la VL la plus récente", async () => {
    serie = joursOuvres(1243);
    const pts = await lireSerieVl("FR0010135103", "2021-10-14");
    expect(pts).toHaveLength(1243);
    expect(pts[pts.length - 1].price_date).toBe("2026-10-07");
    expect(pts[0].price_date).toBe(serie[0]);
  });

  it("rend la série en ordre croissant", async () => {
    serie = joursOuvres(1500);
    const pts = await lireSerieVl("X", "2000-01-01");
    const dates = pts.map((p) => p.price_date);
    expect(dates).toEqual([...dates].sort());
  });

  it("au-delà de `max`, ce sont les points les plus anciens qui tombent", async () => {
    serie = joursOuvres(1800);
    const pts = await lireSerieVl("X", "2000-01-01", 1600);
    expect(pts).toHaveLength(1600);
    expect(pts[pts.length - 1].price_date).toBe("2026-10-07");
  });

  it("une série courte ne coûte qu'une requête", async () => {
    serie = joursOuvres(300);
    const pts = await lireSerieVl("X", "2000-01-01");
    expect(pts).toHaveLength(300);
    expect(requetes).toBe(1);
  });

  it("respecte la date de début", async () => {
    serie = joursOuvres(1243);
    const pts = await lireSerieVl("X", "2026-01-01");
    expect(pts.every((p) => p.price_date >= "2026-01-01")).toBe(true);
    expect(pts[pts.length - 1].price_date).toBe("2026-10-07");
  });
});
