// Analyse de la grammaire PostgREST des filtres `or(...)`, limitée à ce que le code
// utilise : `col.op.valeur`, `col.not.op.valeur`, listes `in.(a,b)`, `is.null`,
// `cs.["x"]` (contient, jsonb), `ilike.*x*`.
//
// Une condition est une virgule de premier niveau : les virgules à l'intérieur de
// parenthèses, crochets, accolades ou guillemets n'en séparent pas.

export type OrOp = "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "is" | "in" | "cs" | "ov" | "like" | "ilike";

export interface OrCondition {
  col: string;
  op: OrOp;
  neg: boolean;
  /** Texte brut, sauf pour `in` : la liste de valeurs. */
  value: string | string[];
}

const OPS = new Set<OrOp>(["eq", "neq", "gt", "gte", "lt", "lte", "is", "in", "cs", "ov", "like", "ilike"]);

/** Découpe sur les virgules de premier niveau. */
export function splitTopLevel(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quoted = false;
  let cur = "";
  for (const c of s) {
    if (c === '"') quoted = !quoted;
    if (!quoted) {
      if (c === "(" || c === "[" || c === "{") depth++;
      else if (c === ")" || c === "]" || c === "}") depth--;
      else if (c === "," && depth === 0) {
        out.push(cur);
        cur = "";
        continue;
      }
    }
    cur += c;
  }
  if (cur !== "") out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

function unquote(v: string): string {
  return v.length >= 2 && v.startsWith('"') && v.endsWith('"') ? v.slice(1, -1) : v;
}

export function parseCondition(raw: string): OrCondition {
  const firstDot = raw.indexOf(".");
  if (firstDot <= 0) throw new Error(`Filtre or() illisible : ${raw}`);
  const col = raw.slice(0, firstDot);
  let rest = raw.slice(firstDot + 1);
  let neg = false;
  if (rest.startsWith("not.")) {
    neg = true;
    rest = rest.slice(4);
  }
  const dot = rest.indexOf(".");
  const op = (dot === -1 ? rest : rest.slice(0, dot)) as OrOp;
  if (!OPS.has(op)) throw new Error(`Opérateur or() non pris en charge : ${op}`);
  const value = dot === -1 ? "" : rest.slice(dot + 1);
  if (op === "in") {
    const inner = value.replace(/^\(/, "").replace(/\)$/, "");
    return { col, op, neg, value: splitTopLevel(inner).map(unquote) };
  }
  return { col, op, neg, value };
}

export function parseOr(expr: string): OrCondition[] {
  return splitTopLevel(expr).map(parseCondition);
}
