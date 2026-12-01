import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── GET /api/fonds/[isin]/nav — la série ne doit jamais être tronquée en silence ──
//
// 🛑 DEUX TRONCATURES POSSIBLES, SANS AUCUN SIGNAL.
//
//   1. Trier `price_date` par ordre CROISSANT puis couper à `limit` rendrait les N
//      points les plus ANCIENS, jamais les plus récents : un graphe tronqué de ses
//      dernières années qui se présenterait comme complet.
//   2. Un plafond `Math.min(2000, …)` serait INERTE : PostgREST écrête toute réponse
//      à 1 000 lignes, sans erreur ni avertissement. ?limit=2000 rendrait 1 000
//      points.
//
// Un appelant qui demande 3 ans à limit=1000 (~780 points) passe JUSTE sous le
// plafond : le graphe doit être correct par construction, pas par chance.
//
// Le faux client reproduit le plafond DUR de PostgREST : toute requête, quel que
// soit le `.limit()` ou le `.range()` demandé, est écrêtée à 1 000 lignes. Un
// retour à une lecture en une seule requête échouerait donc ici.

const PG_CAP = 1000;
const ISIN = "FR0000292278";

let serie: string[] = []; // dates présentes en base, ordre croissant
let fondsConnu = true; // la ligne existe-t-elle dans investissement_funds
let requetesPrix = 0;
let requetesFonds = 0;
let orders: Array<[string, any]>;
let ranges: Array<[number, number]>;
let gtes: Array<[string, any]>;
let ltes: Array<[string, any]>;

function pricesBuilder() {
  // État PAR REQUÊTE : la route en émet plusieurs (une par tranche de 1 000).
  const st: { asc: boolean; gte: string | null; lte: string | null; range: [number, number] | null; limit: number | null } =
    { asc: true, gte: null, lte: null, range: null, limit: null };
  const b: any = {
    select: () => b,
    eq: () => b,
    order: (col: string, opts?: any) => {
      orders.push([col, opts]);
      if (col === "price_date") st.asc = opts?.ascending !== false;
      return b;
    },
    gte: (col: string, val: any) => { gtes.push([col, val]); st.gte = val; return b; },
    lte: (col: string, val: any) => { ltes.push([col, val]); st.lte = val; return b; },
    limit: (n: number) => { st.limit = n; return b; },
    range: (from: number, to: number) => { ranges.push([from, to]); st.range = [from, to]; return b; },
    then: (resolve: (v: any) => any) => {
      requetesPrix++;
      let d = serie.filter((x) => (!st.gte || x >= st.gte) && (!st.lte || x <= st.lte));
      d = [...d].sort();
      if (!st.asc) d.reverse();
      if (st.range) d = d.slice(st.range[0], st.range[1] + 1);
      else if (st.limit != null) d = d.slice(0, st.limit);
      d = d.slice(0, PG_CAP); // 🛑 le plafond que PostgREST applique en silence
      return Promise.resolve({
        data: d.map((price_date) => ({
          isin: ISIN,
          price_date,
          nav: 100,
          currency: "EUR",
          investissement_fund_price_sources: { code: "financial-times" },
        })),
        error: null,
      }).then(resolve);
    },
  };
  return b;
}

function fundsBuilder() {
  const b: any = {
    select: () => b,
    eq: () => b,
    maybeSingle: () => {
      requetesFonds++;
      return Promise.resolve({ data: fondsConnu ? { isin: ISIN } : null, error: null });
    },
  };
  return b;
}

vi.mock("@/lib/db", () => ({
  db: {
    from: (table: string) =>
      table === "investissement_funds" ? fundsBuilder() : pricesBuilder(),
  },
}));


import { GET } from "@/app/api/fonds/[isin]/nav/route";
import { NextRequest } from "next/server";

/** `n` jours consécutifs se terminant à `fin` (incluse), ordre croissant. */
function joursJusquA(fin: string, n: number): string[] {
  const out: string[] = [];
  const t = new Date(`${fin}T00:00:00Z`).getTime();
  for (let i = n - 1; i >= 0; i--) {
    out.push(new Date(t - i * 86_400_000).toISOString().slice(0, 10));
  }
  return out;
}

async function appel(isin: string, qs = "") {
  const req = new NextRequest(`https://test.local/api/fonds/${isin}/nav${qs}`, {
    headers: { "user-agent": "Mozilla/5.0 (Macintosh) Chrome/124.0 Safari/537.36" },
  });
  const res = await GET(req, { params: Promise.resolve({ isin }) });
  return { res, body: await res.json() };
}

describe("GET /api/fonds/[isin]/nav — série non tronquée en silence", () => {
  beforeEach(() => {
    serie = joursJusquA("2026-08-27", 1360);
    fondsConnu = true;
    requetesPrix = 0;
    requetesFonds = 0;
    orders = [];
    ranges = [];
    gtes = [];
    ltes = [];
  });

  // 🛑 Le cœur du défaut : la route rendait les points les plus ANCIENS.
  it("rend les points les plus RÉCENTS, pas les plus anciens", async () => {
    const { res, body } = await appel(ISIN, "?limit=500");
    expect(res.status).toBe(200);
    expect(body.count).toBe(500);
    // Le dernier point de la série en base doit être là. Avec l'ancien tri
    // croissant + coupe, il manquait — la série s'arrêtait 3 ans plus tôt.
    expect(body.data.at(-1).nav_date).toBe("2026-08-27");
    expect(body.data[0].nav_date).toBe(serie.at(-500));
    // La lecture se fait du plus récent au plus ancien…
    expect(orders.some(([col, opts]) => col === "price_date" && opts?.ascending === false)).toBe(true);
  });

  // Le contrat public (NavResponse) reste une série CROISSANTE, prête à tracer.
  it("rend la série en ordre croissant malgré la lecture décroissante", async () => {
    const { body } = await appel(ISIN, "?limit=500");
    const dates: string[] = body.data.map((p: any) => p.nav_date);
    expect(dates).toEqual([...dates].sort());
    expect(new Set(dates).size).toBe(dates.length); // aucun doublon
  });

  // 🛑 Le second défaut : le plafond annoncé n'était pas tenu.
  it("franchit le plafond PostgREST de 1 000 lignes par pagination", async () => {
    const { body } = await appel(ISIN, "?limit=2000");
    // 1 360 points en base : l'ancien code en rendait 1 000 (écrêtés en silence).
    expect(body.count).toBe(1360);
    expect(body.data.at(-1).nav_date).toBe("2026-08-27");
    expect(body.data[0].nav_date).toBe(serie[0]);
    expect(requetesPrix).toBeGreaterThan(1); // il a bien fallu paginer
    // Aucune tranche ne demande plus que le plafond dur.
    for (const [from, to] of ranges) expect(to - from + 1).toBeLessThanOrEqual(PG_CAP);
  });

  it("s'arrête dès qu'une tranche est incomplète (pas de requête inutile)", async () => {
    serie = joursJusquA("2026-08-27", 120);
    const { body } = await appel(ISIN, "?limit=5000");
    expect(body.count).toBe(120);
    expect(requetesPrix).toBe(1); // la 1re tranche a suffi
  });

  it("respecte la fenêtre from/to sans perdre les points récents", async () => {
    const { body } = await appel(ISIN, "?from=2026-01-01&to=2026-06-30&limit=500");
    expect(gtes).toContainEqual(["price_date", "2026-01-01"]);
    expect(ltes).toContainEqual(["price_date", "2026-06-30"]);
    expect(body.data[0].nav_date).toBe("2026-01-01");
    expect(body.data.at(-1).nav_date).toBe("2026-06-30");
  });

  // 🛑 `from`/`to` passés TELS QUELS dans .gte()/.lte() feraient échouer Postgres, et la
  // route sortirait en 500 { error: "db_failed" } sur une simple saisie.
  describe("paramètres de date invalides → 400, jamais 500", () => {
    for (const mauvaise of ["notadate", "2026-13-45", "2026-02-31", "27/08/2026", "2026-8-27", ""]) {
      it(`from=${JSON.stringify(mauvaise)} → 400 explicite, sans toucher la base`, async () => {
        const { res, body } = await appel(ISIN, `?from=${encodeURIComponent(mauvaise)}`);
        expect(res.status).toBe(400);
        expect(body.error).toMatch(/from/);
        expect(requetesPrix).toBe(0); // la validation passe AVANT la requête
      });
    }
    it("to invalide → 400 nommant « to »", async () => {
      const { res, body } = await appel(ISIN, "?to=demain");
      expect(res.status).toBe(400);
      expect(body.error).toMatch(/to/);
    });
    it("dates valides → 200 (la garde ne mord pas le chemin nominal)", async () => {
      const { res } = await appel(ISIN, "?from=2024-02-29&to=2026-08-27");
      expect(res.status).toBe(200);
    });
  });

  // Cohérence avec les routes sœurs /api/funds/[isin] et /api/fonds/[isin]/similar :
  // identifiant malformé → 400 ; identifiant bien formé mais inconnu → 404.
  describe("cohérence des codes avec les routes sœurs", () => {
    it("identifiant malformé → 400", async () => {
      const { res } = await appel("!!");
      expect(res.status).toBe(400);
      expect(requetesPrix).toBe(0);
    });
    it("identifiant bien formé mais inconnu → 404, pas une série vide en 200", async () => {
      serie = [];
      fondsConnu = false;
      const { res, body } = await appel("ZZ");
      expect(res.status).toBe(404);
      expect(body.error).toBe("Fonds non trouvé");
      expect(requetesFonds).toBe(1);
    });
    it("fonds connu SANS historique → 200 et série vide", async () => {
      serie = [];
      fondsConnu = true;
      const { res, body } = await appel(ISIN);
      expect(res.status).toBe(200);
      expect(body.count).toBe(0);
      expect(body.data).toEqual([]);
    });
    // La base porte 6 578 fonds dont l'identifiant n'est PAS un ISIN à 12
    // caractères (SCPI, non coté, fonds euros) ; 129 ont un historique de VL,
    // ~28 700 points que le motif strict rejetait en 400.
    it("identifiant non-ISIN d'un fonds réel (CRYPTO_PI) → 200", async () => {
      const { res, body } = await appel("CRYPTO_PI", "?limit=10");
      expect(res.status).toBe(200);
      expect(body.count).toBe(10);
    });
  });
});
