import { describe, it, expect, vi, beforeEach } from "vitest";

// Régression d'intégration : le garde-fou « support imposé non référencé »
// s'éteignait dès que l'atelier retenait PLUSIEURS contrats. La route ne lisait
// que `contract` (singulier) ; l'appelant, faute de clé unique, n'appelait plus.
// Un fonds imposé absent de tous les contrats retenus passait alors sans
// pastille et sans blocage, et l'allocation produite n'était logeable nulle part.

let overlapsArg: string[] | null = null;
let inArg: string[] | null = null;
let result: { data: { isin: string }[] | null; error: unknown };

vi.mock("@/lib/db", () => ({
  db: {
    from: () => {
      const builder: Record<string, unknown> = {
        select: () => builder,
        overlaps: (_col: string, vals: string[]) => {
          overlapsArg = vals;
          return builder;
        },
        in: (_col: string, vals: string[]) => {
          inArg = vals;
          return builder;
        },
        then: (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve),
      };
      return builder;
    },
  },
}));


const { GET } = await import("@/app/api/portfolio/referencing/route");
const { NextRequest } = await import("next/server");

function req(qs: string) {
  return new NextRequest(`https://test.local/api/portfolio/referencing?${qs}`);
}

beforeEach(() => {
  overlapsArg = null;
  inArg = null;
  result = { data: [{ isin: "FR0000000001" }], error: null };
});

describe("/api/portfolio/referencing — périmètre multi-contrats", () => {
  it("interroge l'UNION des contrats retenus", async () => {
    const res = await GET(
      req("contracts=Generali Vie::Himalia;Spirica::Netlife 2&isins=FR0000000001,LU0000000002"),
    );
    expect(res.status).toBe(200);
    expect(overlapsArg).toEqual(["Generali Vie::Himalia", "Spirica::Netlife 2"]);
    expect(inArg).toEqual(["FR0000000001", "LU0000000002"]);
    // Référencé chez UN SEUL des deux contrats = référencé (union, comme l'univers
    // du moteur). Seul l'ISIN absent des deux ressort comme non référencé.
    await expect(res.json()).resolves.toEqual({ referenced: ["FR0000000001"] });
  });

  it("accepte encore `contract` au singulier (liens déjà en circulation)", async () => {
    await GET(req("contract=Generali Vie::Himalia&isins=FR0000000001"));
    expect(overlapsArg).toEqual(["Generali Vie::Himalia"]);
  });

  it("écarte les clés mal formées sans casser le reste du périmètre", async () => {
    await GET(req("contracts=Generali Vie::Himalia;démo&isins=FR0000000001"));
    expect(overlapsArg).toEqual(["Generali Vie::Himalia"]);
  });

  it("sans contrat réel : tout est considéré référencé, aucune requête", async () => {
    const res = await GET(req("contracts=démo&isins=FR0000000001"));
    expect(overlapsArg).toBeNull();
    await expect(res.json()).resolves.toEqual({ referenced: ["FR0000000001"] });
  });

  it("erreur base : 500, la pastille reste fail-open côté appelant", async () => {
    result = { data: null, error: { message: "boom" } };
    const res = await GET(req("contracts=Generali Vie::Himalia&isins=FR0000000001"));
    expect(res.status).toBe(500);
  });
});
