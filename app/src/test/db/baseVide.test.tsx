// @vitest-environment node
// Premier lancement chez un CGP : schéma et données de référence, aucun fonds.
// Rien ne doit casser, et chaque écran dit quoi faire.
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import type { PGlite } from "@electric-sql/pglite";
import { createPg, applySchema } from "@/lib/db/engine";
import { BASE_VIDE_RECHERCHE, BASE_VIDE_PORTEFEUILLE } from "@/lib/baseVide";

const h = vi.hoisted(() => ({ pg: null as PGlite | null }));

vi.mock("@/lib/db", async () => {
  const { createDb } = await import("@/lib/db/query");
  return { db: createDb(async () => h.pg!), refreshDerived: async () => {} };
});

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));

beforeAll(async () => {
  h.pg = await createPg();
  await applySchema(h.pg);
}, 300_000);

afterAll(async () => {
  await h.pg?.close();
});

describe("base sans fonds", () => {
  it("la recherche rend une liste vide en 200 et signale la base vide", async () => {
    const { GET } = await import("@/app/api/funds/route");
    const res = await GET(new NextRequest("http://localhost/api/funds?page=1"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toEqual([]);
    expect(body.empty_base).toBe(true);
  });

  it("une recherche filtrée sur une base remplie ne se dit pas « base vide »", async () => {
    const { fakeFunds, insertFunds } = await import("@/test/fixtures/fakeFunds");
    const pg = h.pg!;
    await pg.exec("BEGIN");
    try {
      await insertFunds(pg, fakeFunds(5));
      const { GET } = await import("@/app/api/funds/route");
      const res = await GET(new NextRequest("http://localhost/api/funds?page=1&search=zzzzzzzzzz"));
      const body = await res.json();
      expect(body.empty_base).toBeUndefined();
    } finally {
      await pg.exec("ROLLBACK");
    }
  });

  it("la construction de portefeuille dit d'ajouter des fonds", async () => {
    const { GET } = await import("@/app/api/portfolio/optimize/route");
    const res = await GET(
      new NextRequest("http://localhost/api/portfolio/optimize?profile=equilibre&amount=100000"),
    );
    expect(res.status).toBe(422);
    expect((await res.json()).detail).toBe(BASE_VIDE_PORTEFEUILLE);
  });

  it.each(["LU0000000000", "pasunisin", "x;drop"])("la fiche %s rend une 404", async (isin) => {
    const { default: FondPage } = await import("@/app/(app)/fonds/[isin]/page");
    await expect(FondPage({ params: Promise.resolve({ isin }) })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("l'écran de résultats affiche le message de base vide", async () => {
    const { BaseVideEtat } = await import("@/components/screener/BaseVideEtat");
    const html = renderToStaticMarkup(<BaseVideEtat />);
    expect(BASE_VIDE_RECHERCHE).toBe("Aucun fonds dans votre base. Importez vos données pour commencer.");
    expect(html).toContain("Aucun fonds dans votre base.");
    expect(html).toContain("Importez vos données pour commencer.");
    // L'écran de résultats le montre quand l'API signale la base vide.
    const page = readFileSync(join(process.cwd(), "src/app/(app)/recherche/resultat/page.tsx"), "utf8");
    expect(page).toMatch(/emptyBase \? \(\s*<div[^>]*>\s*<BaseVideEtat/);
  });
});
