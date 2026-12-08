// Conversion des lignes d'un fichier vers les unités de la base (voir correspondance.ts).
// Une valeur absente est une clé omise, jamais null : les écrasements du dépôt ne touchent
// que ce que le fichier renseigne.
import { isValidIsin } from "@/lib/releve";
import type { Tableau } from "./lecture";
import {
  definitionChamp,
  type ChampCible,
  type Correspondance,
  type LigneCorrespondance,
} from "./correspondance";

export type FondsConverti = { isin: string } & Partial<Record<ChampCible, string | number | boolean | string[] | null>>;

export type Ecart = {
  ligne: number;
  motif: "isin_absent" | "isin_invalide" | "nom_absent" | "doublon" | "hors_perimetre" | "valeur_hors_bornes";
  champ?: ChampCible;
};

export type AlerteUnite = { champ: ChampCible; mediane: number; proposition?: "fraction" | "pourcent" };

type Valeur = string | number | boolean | string[];

// \s couvre aussi l'insécable (U+00A0), l'insécable fin (U+202F) et l'espace fine (U+2009).
const ESPACES = /\s/g;
const ABSENTS = new Set(["", "-", "\u2013", "\u2014", "n/a", "na", "n.a.", "n.a", "n.d.", "n.d", "nd", "nc", "n.c.", "#n/a", "null", "none"]);

export function estAbsent(brut: string): boolean {
  return ABSENTS.has(brut.trim().toLowerCase());
}

/** Décimal avec virgule ou point, espaces (dont insécables), « % » et « € » ignorés. null si illisible. */
export function lireNombre(brut: string): number | null {
  let s = brut.replace(ESPACES, "").replace(/[%€]/g, "");
  if (!s) return null;
  const virgules = (s.match(/,/g) ?? []).length;
  const points = (s.match(/\./g) ?? []).length;
  if (virgules && points) {
    const dec = s.lastIndexOf(",") > s.lastIndexOf(".") ? "," : ".";
    const mil = dec === "," ? "." : ",";
    s = s.split(mil).join("").replace(dec, ".");
  } else if (virgules > 1 || points > 1) {
    s = s.replace(/[.,]/g, "");
  } else if (virgules === 1) {
    s = s.replace(",", ".");
  }
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function arrondir(x: number, decimales: number): number {
  const f = 10 ** decimales;
  const r = Math.sign(x) * Math.round(Math.abs(x) * f + 1e-9) / f;
  return r === 0 ? 0 : r;
}

function lireBooleen(brut: string): boolean | null {
  const s = brut.trim().toLowerCase();
  if (["oui", "yes", "1", "x", "true", "vrai", "o", "y"].includes(s)) return true;
  if (["non", "no", "0", "false", "faux", "n"].includes(s)) return false;
  return null;
}

function lireSfdr(brut: string): number | null {
  const m = /^(?:art(?:icle|\.)?\s*)?(6|8|9)$/i.exec(brut.trim());
  return m ? Number(m[1]) : null;
}

function iso(a: number, m: number, j: number): string | null {
  const d = new Date(Date.UTC(a, m - 1, j));
  if (d.getUTCFullYear() !== a || d.getUTCMonth() !== m - 1 || d.getUTCDate() !== j) return null;
  return d.toISOString().slice(0, 10);
}

function lireDate(brut: string): string | null {
  const s = brut.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(s);
  if (m) return iso(+m[1]!, +m[2]!, +m[3]!);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) return iso(+m[3]!, +m[2]!, +m[1]!);
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m && +m[1]! >= 1900) return iso(+m[1]!, +m[2]!, +m[3]!);
  if (/^\d+(\.\d+)?$/.test(s)) {
    const serie = Math.floor(Number(s));
    if (serie < 1 || serie > 2958465) return null;
    return new Date(Date.UTC(1899, 11, 30) + serie * 86_400_000).toISOString().slice(0, 10);
  }
  return null;
}

function lireLabels(brut: string): string[] | null {
  const s = brut.trim();
  if (["0", "aucun", "n/a"].includes(s.toLowerCase())) return null;
  const l = s.split(/\s*[;,|]\s*|\s+\/\s+/).map((x) => x.trim()).filter(Boolean);
  return l.length ? l : null;
}

function sansAccents(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}
const HORS_PERIMETRE = new Set(["action", "actions", "obligation", "obligations"]);

type Lu = { valeur: Valeur; horsBornes?: boolean };

function convertirCellule(l: LigneCorrespondance, brut: string): Lu | null {
  if (estAbsent(brut)) return null;
  const def = definitionChamp(l.champ);
  switch (def.type) {
    case "texte": {
      const t = brut.trim();
      if (l.champ === "currency") return /^[A-Za-z]{3}$/.test(t) ? { valeur: t.toUpperCase() } : null;
      return { valeur: t };
    }
    case "entier": {
      const n = lireNombre(brut);
      if (n === null) return null;
      const v = Math.round(n);
      if ((l.champ === "sri" || l.champ === "srri") && (v < 1 || v > 7)) return { valeur: v, horsBornes: true };
      if (l.champ === "morningstar_rating" && (v < 0 || v > 5)) return { valeur: v, horsBornes: true };
      return { valeur: v };
    }
    case "booleen": {
      const b = lireBooleen(brut);
      return b === null ? null : { valeur: b };
    }
    case "sfdr": {
      const n = lireSfdr(brut);
      return n === null ? null : { valeur: n };
    }
    case "date": {
      const d = lireDate(brut);
      return d === null ? null : { valeur: d };
    }
    case "labels": {
      const x = lireLabels(brut);
      return x === null ? null : { valeur: x };
    }
    case "nombre": {
      const n = lireNombre(brut);
      if (n === null) return null;
      if (!def.unite) return { valeur: n, horsBornes: Math.abs(n) > 100 };
      // Une cellule qui porte « % » énonce elle-même son unité, quelle que soit la source déclarée.
      const enPourcent = l.source === "pourcent" || brut.includes("%");
      // Valeur ramenée en fraction puis dans l'unité de la base.
      const fraction = enPourcent ? n / 100 : n;
      const pourcent = enPourcent ? n : n * 100;
      switch (def.unite) {
        case "fraction": {
          const v = arrondir(fraction, 6);
          return { valeur: v, horsBornes: v < 0 || v > 0.5 };
        }
        case "pourcent_negatif": {
          const v = arrondir(-Math.abs(pourcent), 4);
          return { valeur: v, horsBornes: Math.abs(v) > 1000 };
        }
        case "pourcent": {
          if (l.forme === "annualisee" && def.periode && def.periode > 1) {
            const v = arrondir((Math.pow(1 + fraction, def.periode) - 1) * 100, 2);
            return { valeur: v, horsBornes: Math.abs(v) > 1000 };
          }
          const v = arrondir(pourcent, 4);
          return { valeur: v, horsBornes: Math.abs(v) > 1000 };
        }
      }
    }
  }
  return null;
}

function mediane(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

const GARDES: Partial<Record<ChampCible, [number, number]>> = {
  ongoing_charges: [0.001, 0.04],
  ter: [0.001, 0.04],
  volatility_3y: [1, 60],
  volatility_1y: [1, 80],
  performance_1y: [-60, 150],
};

export function convertir(
  t: Tableau,
  c: Correspondance,
): { fonds: FondsConverti[]; ecarts: Ecart[]; alertes: AlerteUnite[]; dateDonnees: string | null } {
  const idx = (col: string) => t.entetes.indexOf(col);
  const lignesCorr = c.lignes
    .map((l) => ({ l, i: idx(l.colonne) }))
    .filter((x) => x.i >= 0);
  const colIsin = lignesCorr.find((x) => x.l.champ === "isin")?.i ?? -1;
  const colNom = lignesCorr.find((x) => x.l.champ === "name")?.i ?? -1;
  const colType = lignesCorr.find((x) => x.l.champ === "product_type")?.i ?? -1;

  const ecarts: Ecart[] = [];
  const gardees = new Map<string, { ligne: number; fonds: FondsConverti; ecarts: Ecart[]; brutes: Map<ChampCible, number> }>();

  t.lignes.forEach((row, k) => {
    const ligne = k + 1;
    const isin = (colIsin >= 0 ? (row[colIsin] ?? "") : "").replace(ESPACES, "").toUpperCase();
    if (!isin || estAbsent(isin)) return void ecarts.push({ ligne, motif: "isin_absent" });
    if (!isValidIsin(isin)) return void ecarts.push({ ligne, motif: "isin_invalide" });
    const nom = colNom >= 0 ? (row[colNom] ?? "").trim() : "";
    if (!nom || estAbsent(nom)) return void ecarts.push({ ligne, motif: "nom_absent" });
    if (colType >= 0 && HORS_PERIMETRE.has(sansAccents(row[colType] ?? ""))) {
      return void ecarts.push({ ligne, motif: "hors_perimetre" });
    }

    const fonds: FondsConverti = { isin };
    const propres: Ecart[] = [];
    const brutes = new Map<ChampCible, number>();
    for (const { l, i } of lignesCorr) {
      if (l.champ === "isin") continue;
      const lu = l.champ === "name" ? { valeur: nom } : convertirCellule(l, row[i] ?? "");
      if (!lu) continue;
      if (typeof lu.valeur === "number" && GARDES[l.champ]) brutes.set(l.champ, lu.valeur);
      if (lu.horsBornes) {
        propres.push({ ligne, motif: "valeur_hors_bornes", champ: l.champ });
        continue;
      }
      fonds[l.champ] = lu.valeur;
    }

    const avant = gardees.get(isin);
    if (avant) {
      ecarts.push({ ligne: avant.ligne, motif: "doublon" });
      gardees.delete(isin);
    }
    gardees.set(isin, { ligne, fonds, ecarts: propres, brutes });
  });

  const fonds: FondsConverti[] = [];
  const valeursGarde = new Map<ChampCible, number[]>();
  for (const g of gardees.values()) {
    fonds.push(g.fonds);
    ecarts.push(...g.ecarts);
    for (const [champ, v] of g.brutes) {
      const l = valeursGarde.get(champ) ?? [];
      l.push(v);
      valeursGarde.set(champ, l);
    }
  }
  ecarts.sort((a, b) => a.ligne - b.ligne);

  // Médianes sur les valeurs converties lisibles (avant contrôle des bornes : une colonne dans la
  // mauvaise unité sort justement des bornes), au moins 5 valeurs.
  const alertes: AlerteUnite[] = [];
  for (const [champ, [min, max]] of Object.entries(GARDES) as [ChampCible, [number, number]][]) {
    const vals = valeursGarde.get(champ);
    if (!vals || vals.length < 5) continue;
    const med = mediane(vals);
    if (med >= min && med <= max) continue;
    const declare = c.lignes.find((l) => l.champ === champ)?.source;
    // Médiane si l'autre unité était la bonne : déclaré pourcent → x100, déclaré fraction → /100.
    const autre = declare === "pourcent" ? med * 100 : med / 100;
    const alerte: AlerteUnite = { champ, mediane: med };
    if (autre >= min && autre <= max) alerte.proposition = declare === "pourcent" ? "fraction" : "pourcent";
    alertes.push(alerte);
  }

  let dateDonnees: string | null = null;
  const colDate = c.dateDonnees ? idx(c.dateDonnees.colonne) : -1;
  if (colDate >= 0) {
    for (const row of t.lignes) {
      const d = lireDate(row[colDate] ?? "");
      if (d && (!dateDonnees || d > dateDonnees)) dateDonnees = d;
    }
  }
  return { fonds, ecarts, alertes, dateDonnees };
}
