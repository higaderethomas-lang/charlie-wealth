// Requêtes sur la base locale, au contrat du client supabase-js que le code utilisait :
// `db.from(table).select(...).eq(...).order(...)` et `db.rpc(fn, args)`, qui rendent
// `{ data, error, count, status }`. Seul le sous-ensemble réellement utilisé est couvert.
//
// Tout passe en SQL paramétré : une valeur n'est jamais collée dans le texte de la
// requête. Les noms de table et de colonne sont contrôlés (lettres, chiffres, `_`) puis
// cités. Une erreur de la base est RENDUE dans `error`, jamais levée, comme avant.

import type { PGlite, Transaction } from "@electric-sql/pglite";
import { parseOr, type OrCondition } from "./orGrammar";

type Queryable = Pick<PGlite | Transaction, "query">;

export interface DbError {
  message: string;
  code: string;
  details: string | null;
  hint: string | null;
}

export interface DbResult<T = any> {
  data: T | null;
  error: DbError | null;
  count: number | null;
  status: number;
  statusText: string;
}

type Mode = "select" | "insert" | "upsert" | "update" | "delete";
type Row = Record<string, unknown>;

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

class InvalidIdentifier extends Error {}

function ident(name: string): string {
  const n = name.trim();
  if (!IDENT.test(n)) throw new InvalidIdentifier(`Identifiant invalide : ${name}`);
  return `"${n}"`;
}

function selectList(cols: string): string {
  const list = cols.split(",").map((c) => c.trim()).filter(Boolean);
  if (list.length === 0 || (list.length === 1 && list[0] === "*")) return "*";
  return list.map(ident).join(", ");
}

function ok<T>(data: unknown, count: number | null = null, status = 200): DbResult<T> {
  return { data: data as T | null, error: null, count, status, statusText: "OK" };
}

function fail(e: unknown, status = 400): DbResult<never> {
  const err = e as { message?: string; code?: string; detail?: string; hint?: string };
  return {
    data: null,
    error: {
      message: err?.message ?? String(e),
      code: err?.code ?? (e instanceof InvalidIdentifier ? "IDENT" : "DB"),
      details: err?.detail ?? null,
      hint: err?.hint ?? null,
    },
    count: null,
    status,
    statusText: "Error",
  };
}

interface RpcInfo {
  retset: boolean;
  /** true si la fonction rend un type composite ou record (une ligne à colonnes). */
  rows: boolean;
}

export class QueryBuilder<T = any[]> implements PromiseLike<DbResult<T>> {
  private params: unknown[] = [];
  private where: string[] = [];
  private orderBy: string[] = [];
  private limitN: number | null = null;
  private offsetN: number | null = null;
  private columns = "*";
  private returning: string | null = null;
  private mode: Mode = "select";
  private payload: Row[] = [];
  private onConflict: string | null = null;
  private ignoreDuplicates = false;
  private countMode: "exact" | null = null;
  private head = false;
  private unique: "one" | "maybe" | null = null;
  private deferredError: unknown = null;
  private rpcArgs: string | null = null;

  constructor(
    private readonly conn: () => Promise<Queryable>,
    private readonly target: string,
    private readonly isRpc = false,
  ) {}

  /** @internal */
  setRpcArgs(args: Record<string, unknown>, opts?: { count?: "exact"; head?: boolean }): this {
    return this.guard(() => {
      this.rpcArgs = Object.entries(args)
        .map(([k, v]) => `${ident(k)} => ${this.add(v)}`)
        .join(", ");
      if (opts?.count) this.countMode = opts.count;
      if (opts?.head) this.head = true;
    });
  }

  private add(v: unknown): string {
    this.params.push(v);
    return `$${this.params.length}`;
  }

  /** Différer une erreur de construction jusqu'à l'exécution, comme supabase-js. */
  private guard(fn: () => void): this {
    if (this.deferredError) return this;
    try {
      fn();
    } catch (e) {
      this.deferredError = e;
    }
    return this;
  }

  private cond(col: string, sql: (c: string) => string): this {
    return this.guard(() => {
      this.where.push(sql(ident(col)));
    });
  }

  // ─── Projection ────────────────────────────────────────────────────────────
  select(cols = "*", opts?: { count?: "exact" | "planned" | "estimated"; head?: boolean }): this {
    return this.guard(() => {
      const list = selectList(cols);
      if (this.mode === "select") {
        this.columns = list;
      } else this.returning = list;
      if (opts?.count) this.countMode = "exact";
      if (opts?.head) this.head = true;
    });
  }

  // ─── Filtres ───────────────────────────────────────────────────────────────
  eq(col: string, v: unknown) { return this.cond(col, (c) => `${c} = ${this.add(v)}`); }
  neq(col: string, v: unknown) { return this.cond(col, (c) => `${c} <> ${this.add(v)}`); }
  gt(col: string, v: unknown) { return this.cond(col, (c) => `${c} > ${this.add(v)}`); }
  gte(col: string, v: unknown) { return this.cond(col, (c) => `${c} >= ${this.add(v)}`); }
  lt(col: string, v: unknown) { return this.cond(col, (c) => `${c} < ${this.add(v)}`); }
  lte(col: string, v: unknown) { return this.cond(col, (c) => `${c} <= ${this.add(v)}`); }
  like(col: string, v: string) { return this.cond(col, (c) => `${c} LIKE ${this.add(v)}`); }
  ilike(col: string, v: string) { return this.cond(col, (c) => `${c} ILIKE ${this.add(v)}`); }
  in(col: string, vs: readonly unknown[]) { return this.cond(col, (c) => `${c} = ANY(${this.add([...vs])})`); }
  contains(col: string, v: unknown) { return this.cond(col, (c) => `${c} @> ${this.add(v)}`); }
  overlaps(col: string, v: unknown) { return this.cond(col, (c) => `${c} && ${this.add(v)}`); }
  is(col: string, v: null | boolean) { return this.cond(col, (c) => `${c} IS ${isLiteral(v)}`); }

  match(obj: Record<string, unknown>): this {
    for (const [k, v] of Object.entries(obj)) this.eq(k, v);
    return this;
  }

  not(col: string, op: string, v: unknown): this {
    return this.guard(() => {
      const value = op === "in" && typeof v === "string" ? parseInList(v) : v;
      this.where.push(`NOT (${this.condition({ col, op: op as OrCondition["op"], neg: false, value: value as string })})`);
    });
  }

  filter(col: string, op: string, v: unknown): this {
    return this.guard(() => {
      const neg = op.startsWith("not.");
      const real = (neg ? op.slice(4) : op) as OrCondition["op"];
      const value = real === "in" && typeof v === "string" ? parseInList(v) : v;
      this.where.push(this.condition({ col, op: real, neg, value: value as string }));
    });
  }

  or(expr: string): this {
    return this.guard(() => {
      const parts = parseOr(expr).map((c) => this.condition(c));
      this.where.push(`(${parts.join(" OR ")})`);
    });
  }

  private condition(c: OrCondition): string {
    const col = ident(c.col);
    let sql: string;
    switch (c.op) {
      case "eq": sql = `${col} = ${this.add(c.value)}`; break;
      case "neq": sql = `${col} <> ${this.add(c.value)}`; break;
      case "gt": sql = `${col} > ${this.add(c.value)}`; break;
      case "gte": sql = `${col} >= ${this.add(c.value)}`; break;
      case "lt": sql = `${col} < ${this.add(c.value)}`; break;
      case "lte": sql = `${col} <= ${this.add(c.value)}`; break;
      case "like": sql = `${col} LIKE ${this.add(wildcards(c.value))}`; break;
      case "ilike": sql = `${col} ILIKE ${this.add(wildcards(c.value))}`; break;
      case "in": sql = `${col} = ANY(${this.add(Array.isArray(c.value) ? c.value : [c.value])})`; break;
      case "cs": sql = `${col} @> ${this.add(c.value)}`; break;
      case "ov": sql = `${col} && ${this.add(c.value)}`; break;
      case "is": sql = `${col} IS ${isLiteral(c.value)}`; break;
      default: throw new Error(`Opérateur non pris en charge : ${String(c.op)}`);
    }
    return c.neg ? `NOT (${sql})` : sql;
  }

  // ─── Tri et pagination ─────────────────────────────────────────────────────
  order(col: string, opts?: { ascending?: boolean; nullsFirst?: boolean }): this {
    return this.guard(() => {
      const dir = opts?.ascending === false ? "DESC" : "ASC";
      const nulls =
        opts?.nullsFirst === undefined ? "" : opts.nullsFirst ? " NULLS FIRST" : " NULLS LAST";
      this.orderBy.push(`${ident(col)} ${dir}${nulls}`);
    });
  }

  limit(n: number): this {
    this.limitN = Math.max(0, Math.floor(n));
    return this;
  }

  range(from: number, to: number): this {
    this.offsetN = Math.max(0, Math.floor(from));
    this.limitN = Math.max(0, Math.floor(to) - this.offsetN + 1);
    return this;
  }

  single(): QueryBuilder<any> {
    this.unique = "one";
    return this as QueryBuilder<any>;
  }

  maybeSingle(): QueryBuilder<any> {
    this.unique = "maybe";
    return this as QueryBuilder<any>;
  }

  /** Accepté pour compatibilité ; la base locale répond sans réseau. */
  abortSignal(_signal?: AbortSignal): this {
    return this;
  }

  // ─── Écriture ──────────────────────────────────────────────────────────────
  /** @internal */
  setWrite(mode: Mode, rows?: Row | Row[], opts?: { onConflict?: string; ignoreDuplicates?: boolean }): this {
    this.mode = mode;
    if (rows) this.payload = Array.isArray(rows) ? rows : [rows];
    if (opts?.onConflict) this.onConflict = opts.onConflict;
    if (opts?.ignoreDuplicates) this.ignoreDuplicates = true;
    return this;
  }

  // ─── Exécution ─────────────────────────────────────────────────────────────
  then<A = DbResult<T>, B = never>(
    onfulfilled?: ((value: DbResult<T>) => A | PromiseLike<A>) | null,
    onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return this.execute().then(onfulfilled, onrejected);
  }

  private whereSql(): string {
    return this.where.length ? ` WHERE ${this.where.join(" AND ")}` : "";
  }

  async execute(): Promise<DbResult<T>> {
    if (this.deferredError) return fail(this.deferredError);
    try {
      const conn = await this.conn();
      if (this.mode !== "select") return await this.executeWrite(conn);
      return await this.executeSelect(conn);
    } catch (e) {
      return fail(e);
    }
  }

  private async rpcInfo(conn: Queryable): Promise<RpcInfo | null> {
    const { rows } = await conn.query<{ retset: boolean; typtype: string; typname: string }>(
      `SELECT p.proretset AS retset, t.typtype, t.typname
         FROM pg_proc p JOIN pg_type t ON t.oid = p.prorettype
         JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE p.proname = $1 AND n.nspname = 'public' LIMIT 1`,
      [this.target],
    );
    if (!rows[0]) return null;
    const r = rows[0];
    return { retset: r.retset, rows: r.typtype === "c" || r.typname === "record" };
  }

  private async executeSelect(conn: Queryable): Promise<DbResult<T>> {
    let source: string;
    if (this.isRpc) {
      const info = await this.rpcInfo(conn);
      if (!info) return fail({ message: `Fonction inconnue : ${this.target}`, code: "PGRST202" }, 404);
      const call = `${ident(this.target)}(${this.rpcArgs ?? ""})`;
      // Fonction scalaire non ensembliste : supabase-js rend la valeur elle-même.
      if (!info.retset && !info.rows) {
        const { rows } = await conn.query<{ v: unknown }>(`SELECT ${call} AS v`, this.params);
        return ok((rows[0]?.v ?? null) as T);
      }
      source = `${call} AS r`;
    } else {
      source = ident(this.target);
    }

    let count: number | null = null;
    if (this.countMode) {
      const { rows } = await conn.query<{ c: number }>(
        `SELECT count(*)::int AS c FROM ${source}${this.whereSql()}`,
        this.params,
      );
      count = rows[0]?.c ?? 0;
    }
    if (this.head) return ok(null, count);

    let sql = `SELECT ${this.columns} FROM ${source}${this.whereSql()}`;
    if (this.orderBy.length) sql += ` ORDER BY ${this.orderBy.join(", ")}`;
    if (this.unique) sql += ` LIMIT 2`;
    else {
      if (this.limitN !== null) sql += ` LIMIT ${this.limitN}`;
      if (this.offsetN !== null) sql += ` OFFSET ${this.offsetN}`;
    }
    const { rows } = await conn.query<Row>(sql, this.params);
    return this.shape(rows, count);
  }

  private shape(rows: Row[], count: number | null): DbResult<T> {
    if (this.unique === "one") {
      if (rows.length !== 1) {
        return fail(
          { message: `Une ligne attendue, ${rows.length} trouvée(s)`, code: "PGRST116" },
          406,
        );
      }
      return ok(rows[0] as T, count);
    }
    if (this.unique === "maybe") {
      if (rows.length > 1) {
        return fail({ message: `Au plus une ligne attendue, ${rows.length} trouvées`, code: "PGRST116" }, 406);
      }
      return ok((rows[0] ?? null) as T, count);
    }
    return ok(rows as T, count);
  }

  private async executeWrite(conn: Queryable): Promise<DbResult<T>> {
    const table = ident(this.target);
    const ret = this.returning ? ` RETURNING ${this.returning}` : "";
    let sql: string;
    if (this.mode === "insert" || this.mode === "upsert") {
      if (this.payload.length === 0) return ok(this.returning ? ([] as T) : null, null, 201);
      const cols = [...new Set(this.payload.flatMap((r) => Object.keys(r)))];
      const colSql = cols.map(ident);
      const tuples = this.payload.map(
        (r) => `(${cols.map((c) => (c in r ? this.add(r[c]) : "DEFAULT")).join(", ")})`,
      );
      sql = `INSERT INTO ${table} (${colSql.join(", ")}) VALUES ${tuples.join(", ")}`;
      if (this.mode === "upsert") {
        const conflict = (this.onConflict ?? "").split(",").map((c) => c.trim()).filter(Boolean);
        if (conflict.length === 0) throw new Error("upsert sans onConflict");
        const updates = cols.filter((c) => !conflict.includes(c));
        sql += ` ON CONFLICT (${conflict.map(ident).join(", ")}) `;
        sql +=
          this.ignoreDuplicates || updates.length === 0
            ? "DO NOTHING"
            : `DO UPDATE SET ${updates.map((c) => `${ident(c)} = EXCLUDED.${ident(c)}`).join(", ")}`;
      }
    } else if (this.mode === "update") {
      const values = this.payload[0] ?? {};
      const sets = Object.entries(values).map(([k, v]) => `${ident(k)} = ${this.add(v)}`);
      if (sets.length === 0) return ok(null);
      sql = `UPDATE ${table} SET ${sets.join(", ")}${this.whereSql()}`;
    } else {
      sql = `DELETE FROM ${table}${this.whereSql()}`;
    }
    const { rows } = await conn.query<Row>(sql + ret, this.params);
    if (!this.returning) return ok(null, null, this.mode === "delete" || this.mode === "update" ? 204 : 201);
    return this.shape(rows, null);
  }
}

function isLiteral(v: unknown): string {
  if (v === null || v === "null") return "NULL";
  if (v === true || v === "true") return "TRUE";
  if (v === false || v === "false") return "FALSE";
  throw new Error(`Valeur invalide pour « is » : ${String(v)}`);
}

/** PostgREST écrit `*` pour le joker de `like` dans une URL. */
function wildcards(v: unknown): string {
  return String(v).replace(/\*/g, "%");
}

/** `(a,b,"c d")` → ["a", "b", "c d"] */
function parseInList(v: string): string[] {
  const inner = v.trim().replace(/^\(/, "").replace(/\)$/, "");
  return parseOr(`x.in.(${inner})`)[0].value as string[];
}

// ─── Point d'entrée ──────────────────────────────────────────────────────────

export interface Db {
  from(table: string): TableRef;
  rpc(fn: string, args?: Record<string, unknown>, opts?: { count?: "exact"; head?: boolean }): QueryBuilder<any>;
  sql<R = Row>(strings: TemplateStringsArray, ...values: unknown[]): Promise<R[]>;
  transaction<R>(fn: (tx: Db) => Promise<R>): Promise<R>;
}

export interface TableRef {
  select(cols?: string, opts?: { count?: "exact" | "planned" | "estimated"; head?: boolean }): QueryBuilder;
  insert(rows: Row | Row[]): QueryBuilder;
  upsert(rows: Row | Row[], opts?: { onConflict?: string; ignoreDuplicates?: boolean }): QueryBuilder;
  update(values: Row): QueryBuilder;
  delete(): QueryBuilder;
}

export function createDb(conn: () => Promise<Queryable & Partial<Pick<PGlite, "transaction">>>): Db {
  const db: Db = {
    from(table) {
      const make = () => new QueryBuilder(conn, table);
      return {
        select: (cols, opts) => make().select(cols, opts),
        insert: (rows) => make().setWrite("insert", rows),
        upsert: (rows, opts) => make().setWrite("upsert", rows, opts),
        update: (values) => make().setWrite("update", values),
        delete: () => make().setWrite("delete"),
      };
    },
    rpc(fn, args = {}, opts) {
      return new QueryBuilder<any>(conn, fn, true).setRpcArgs(args, opts);
    },
    async sql<R = Row>(strings: TemplateStringsArray, ...values: unknown[]) {
      const text = strings.reduce((acc, s, i) => acc + (i > 0 ? `$${i}` : "") + s, "");
      const { rows } = await (await conn()).query<R>(text, values);
      return rows;
    },
    async transaction(fn) {
      const c = await conn();
      if (!c.transaction) throw new Error("Transaction imbriquée non prise en charge");
      return c.transaction((tx) => fn(createDb(async () => tx)));
    },
  };
  return db;
}
