// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createPg } from "@/lib/db/engine";
import { createDb, type Db } from "@/lib/db/query";
import { parseOr } from "@/lib/db/orGrammar";

let pg: PGlite;
let db: Db;

beforeAll(async () => {
  pg = await createPg();
  await pg.exec(`
    CREATE TABLE t (
      isin text PRIMARY KEY, name text, ter numeric, sector text, product_type text,
      labels jsonb DEFAULT '[]', insurers text[], kid_url text, n int
    );
    INSERT INTO t VALUES
      ('FR0000000001', 'Alpha Monde', 0.01, 'Tech', 'opcvm', '["ISR"]', '{Generali,Axa}', 'http://k', 1),
      ('FR0000000002', 'Bêta Europe', 0.02, NULL, 'etf', '[]', '{Axa}', NULL, 2),
      ('FR0000000003', 'Gamma Santé', NULL, 'Santé', 'fcpr', '["Greenfin"]', '{}', NULL, 3),
      ('FR0000000004', 'x''); drop table t;--', 0.03, 'Multisecteur', 'opcvm', '[]', NULL, NULL, 4);
    CREATE FUNCTION f_set(p int) RETURNS TABLE(isin text, n int) LANGUAGE sql AS
      $$ SELECT isin, n FROM t WHERE n >= p ORDER BY n $$;
    CREATE FUNCTION f_json(p_isin text) RETURNS jsonb LANGUAGE sql AS
      $$ SELECT jsonb_build_object('isin', p_isin, 'ok', true) $$;
    CREATE FUNCTION f_arr(names text[]) RETURNS TABLE(name text) LANGUAGE sql AS
      $$ SELECT unnest(names) $$;
  `);
  db = createDb(async () => pg);
}, 60_000);

afterAll(async () => {
  await pg.close();
});

const isins = (rows: unknown) => (rows as { isin: string }[]).map((r) => r.isin);

describe("types renvoyés", () => {
  // PostgREST (Supabase) rendait les `numeric` en nombres JSON ; tout le code
  // applicatif en dépend (Number.isFinite, additions). PGlite les rend en texte
  // par défaut : sans conversion, les frais moyens s'affichaient « - ».
  it("un numeric arrive en nombre, NULL reste null", async () => {
    const { data } = await db.from("t").select("isin, ter").order("isin");
    const rows = data as { isin: string; ter: unknown }[];
    expect(rows[0].ter).toBe(0.01);
    expect(rows[2].ter).toBeNull();
  });

  it("une valeur numérique renvoyée par une fonction SQL arrive aussi en nombre", async () => {
    const r = await pg.query<{ x: unknown }>("select 1.25::numeric as x");
    expect(r.rows[0].x).toBe(1.25);
  });
});

describe("filtres simples", () => {
  it("eq, neq, gt, gte, lt, lte", async () => {
    expect(isins((await db.from("t").select("isin").eq("n", 2)).data)).toEqual(["FR0000000002"]);
    expect((await db.from("t").select("isin").neq("n", 2)).data).toHaveLength(3);
    expect(isins((await db.from("t").select("isin").gt("n", 3)).data)).toEqual(["FR0000000004"]);
    expect((await db.from("t").select("isin").gte("n", 3)).data).toHaveLength(2);
    expect(isins((await db.from("t").select("isin").lt("n", 2)).data)).toEqual(["FR0000000001"]);
    expect((await db.from("t").select("isin").lte("ter", 0.02)).data).toHaveLength(2);
  });

  it("in, is null, not is null, not in", async () => {
    expect((await db.from("t").select("isin").in("n", [1, 3])).data).toHaveLength(2);
    expect(isins((await db.from("t").select("isin").is("ter", null)).data)).toEqual(["FR0000000003"]);
    expect((await db.from("t").select("isin").not("kid_url", "is", null)).data).toHaveLength(1);
    expect((await db.from("t").select("isin").not("product_type", "in", "(fcpr,etf)")).data).toHaveLength(2);
  });

  it("ilike, contains (jsonb), overlaps (tableau)", async () => {
    expect(isins((await db.from("t").select("isin").ilike("name", "%monde%")).data)).toEqual(["FR0000000001"]);
    expect(isins((await db.from("t").select("isin").contains("labels", ["ISR"])).data)).toEqual(["FR0000000001"]);
    expect((await db.from("t").select("isin").overlaps("insurers", ["Axa"])).data).toHaveLength(2);
  });

  it("une valeur piégée reste une valeur", async () => {
    const r = await db.from("t").select("isin").ilike("name", "%'); drop table t;--%");
    expect(isins(r.data)).toEqual(["FR0000000004"]);
    expect((await db.from("t").select("isin")).data).toHaveLength(4);
  });
});

describe("or()", () => {
  it("analyse la grammaire PostgREST utilisée par le code", () => {
    expect(parseOr("sector.is.null,sector.not.in.(Tech,Santé)")).toEqual([
      { col: "sector", op: "is", neg: false, value: "null" },
      { col: "sector", op: "in", neg: true, value: ["Tech", "Santé"] },
    ]);
    expect(parseOr('labels.cs.["ISR"],ter.lte.0.012')).toEqual([
      { col: "labels", op: "cs", neg: false, value: '["ISR"]' },
      { col: "ter", op: "lte", neg: false, value: "0.012" },
    ]);
  });

  it("combine en OU", async () => {
    const r = await db.from("t").select("isin").or("sector.is.null,sector.eq.Multisecteur").order("n");
    expect(isins(r.data)).toEqual(["FR0000000002", "FR0000000004"]);
  });

  it("not.in et in", async () => {
    const r = await db.from("t").select("isin").or("sector.is.null,sector.not.in.(Tech,Santé)").order("n");
    expect(isins(r.data)).toEqual(["FR0000000002", "FR0000000004"]);
    const s = await db.from("t").select("isin").or("n.eq.1,product_type.in.(fcpr,fip)").order("n");
    expect(isins(s.data)).toEqual(["FR0000000001", "FR0000000003"]);
  });

  it("cs sur jsonb et not.is.null", async () => {
    const r = await db.from("t").select("isin").or('labels.cs.["ISR"],labels.cs.["Greenfin"]').order("n");
    expect(isins(r.data)).toEqual(["FR0000000001", "FR0000000003"]);
    const s = await db.from("t").select("isin").or("n.gte.4,ter.not.is.null").order("n");
    expect(isins(s.data)).toEqual(["FR0000000001", "FR0000000002", "FR0000000004"]);
  });

  it("deux or() successifs se combinent en ET", async () => {
    const r = await db.from("t").select("isin").or("n.eq.1,n.eq.2").or("n.eq.2,n.eq.3");
    expect(isins(r.data)).toEqual(["FR0000000002"]);
  });
});

describe("tri, pagination, unicité, comptage", () => {
  it("order, range, limit", async () => {
    const r = await db.from("t").select("isin").order("n", { ascending: false }).range(1, 2);
    expect(isins(r.data)).toEqual(["FR0000000003", "FR0000000002"]);
    expect((await db.from("t").select("isin").order("n").limit(1)).data).toHaveLength(1);
  });

  it("une page au-delà des lignes rend un tableau vide, pas une erreur", async () => {
    const r = await db.from("t").select("isin").range(50, 59);
    expect(r.error).toBeNull();
    expect(r.data).toEqual([]);
  });

  it("single et maybeSingle", async () => {
    expect((await db.from("t").select("isin").eq("n", 1).single()).data).toEqual({ isin: "FR0000000001" });
    const none = await db.from("t").select("isin").eq("n", 99).single();
    expect(none.data).toBeNull();
    expect(none.error).not.toBeNull();
    const maybe = await db.from("t").select("isin").eq("n", 99).maybeSingle();
    expect(maybe).toMatchObject({ data: null, error: null });
  });

  it("count exact, avec et sans head", async () => {
    const c = await db.from("t").select("isin", { count: "exact" }).lte("n", 2).range(0, 0);
    expect(c.count).toBe(2);
    expect(c.data).toHaveLength(1);
    const h = await db.from("t").select("*", { count: "exact", head: true }).gte("n", 2);
    expect(h).toMatchObject({ count: 3, data: null, error: null });
  });

  it("sélection multi-lignes avec espaces", async () => {
    const r = await db.from("t").select(`
      isin,
      name
    `).eq("n", 1).single();
    expect(r.data).toEqual({ isin: "FR0000000001", name: "Alpha Monde" });
  });
});

describe("erreurs", () => {
  it("une colonne inconnue rend une erreur qui la nomme, sans lever", async () => {
    const r = await db.from("t").select("isin").eq("inconnue", 1);
    expect(r.data).toBeNull();
    expect(r.error?.message).toContain("inconnue");
  });

  it("un identifiant invalide est refusé avant la base", async () => {
    const r = await db.from("t; drop table t").select("isin");
    expect(r.error?.message).toMatch(/identifiant/i);
    expect((await db.from("t").select("isin")).data).toHaveLength(4);
  });
});

describe("écriture", () => {
  it("insert, upsert onConflict, update, delete", async () => {
    await pg.exec("CREATE TABLE w (k text PRIMARY KEY, v int)");
    expect((await db.from("w").insert({ k: "a", v: 1 })).error).toBeNull();
    await db.from("w").upsert([{ k: "a", v: 2 }, { k: "b", v: 3 }], { onConflict: "k" });
    expect((await db.from("w").select("k, v").order("k")).data).toEqual([{ k: "a", v: 2 }, { k: "b", v: 3 }]);
    await db.from("w").update({ v: 9 }).eq("k", "b");
    await db.from("w").delete().eq("k", "a");
    expect((await db.from("w").select("k, v")).data).toEqual([{ k: "b", v: 9 }]);
  });
});

describe("rpc", () => {
  it("fonction ensembliste, filtrée et paginée", async () => {
    const r = await db.rpc("f_set", { p: 2 }).select("isin,n").order("n", { ascending: false }).range(0, 1);
    expect(r.data).toEqual([{ isin: "FR0000000004", n: 4 }, { isin: "FR0000000003", n: 3 }]);
  });

  it("fonction ensembliste avec count", async () => {
    const r = await db.rpc("f_set", { p: 2 }, { count: "exact" }).select("isin").range(0, 0);
    expect(r.count).toBe(3);
    expect(r.data).toHaveLength(1);
  });

  it("fonction scalaire jsonb : la valeur elle-même", async () => {
    expect((await db.rpc("f_json", { p_isin: "FR1" })).data).toEqual({ isin: "FR1", ok: true });
  });

  it("argument tableau", async () => {
    expect((await db.rpc("f_arr", { names: ["a", "b"] })).data).toEqual([{ name: "a" }, { name: "b" }]);
  });

  it("fonction inconnue : erreur, pas d'exception", async () => {
    const r = await db.rpc("nexiste_pas");
    expect(r.data).toBeNull();
    expect(r.error).not.toBeNull();
  });
});

describe("sql et transaction", () => {
  it("sql paramétré", async () => {
    const rows = await db.sql<{ isin: string }>`SELECT isin FROM t WHERE n = ${3}`;
    expect(rows).toEqual([{ isin: "FR0000000003" }]);
  });

  it("transaction annulée sur erreur", async () => {
    await pg.exec("CREATE TABLE x (k int PRIMARY KEY)");
    await expect(
      db.transaction(async (tx) => {
        await tx.from("x").insert({ k: 1 });
        throw new Error("stop");
      }),
    ).rejects.toThrow("stop");
    expect((await db.from("x").select("k")).data).toEqual([]);
  });
});
