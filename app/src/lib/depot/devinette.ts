// Lecture d'un format inconnu SANS IA : chaque colonne est reconnue à son nom
// (français ou anglais), l'ISIN et le nom au besoin à leur contenu, l'unité des
// pourcentages aux valeurs. Le résultat n'est qu'une proposition : le CGP la
// vérifie et la complète dans l'aperçu avant que rien ne soit écrit.
import type { ChampCible, Correspondance, LigneCorrespondance, SourceUnite } from "./correspondance";
import { definitionChamp } from "./correspondance";
import { estAbsent, lireNombre } from "./conversion";
import type { Tableau } from "./lecture";

/** « Société de gestion (SdG) » → « societe de gestion sdg ». */
export function normaliser(entete: string): string {
  return entete
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Période d'un en-tête : 1, 3 ou 5 ans, sinon null. */
export function periode(h: string): 1 | 3 | 5 | null {
  if (/\b(1 ?(an|ans|y|yr|year|years|a)|12 ?m(ois)?)\b/.test(h)) return 1;
  if (/\b(3 ?(ans|an|y|yr|years|year|a)|36 ?m(ois)?)\b/.test(h)) return 3;
  if (/\b(5 ?(ans|an|y|yr|years|year|a)|60 ?m(ois)?)\b/.test(h)) return 5;
  return null;
}

type Regle = { champ: ChampCible; test: (h: string) => boolean };
const avecPeriode = (re: RegExp, p: 1 | 3 | 5) => (h: string) => re.test(h) && periode(h) === p;
const PERF = /\b(perf|performance|performances|rendement|return)\b/;
const VOL = /\b(volat\w*|vol|risque)\b/;
const DD = /\b(perte max\w*|max drawdown|drawdown|max dd|perte maximale)\b/;
const SHARPE = /\bsharpe\b/;

/** Ordre significatif : la règle la plus précise d'abord (SRRI avant SRI, PEA-PME avant PEA…). */
const REGLES: Regle[] = [
  { champ: "isin", test: (h) => /\bisin\b/.test(h) },
  { champ: "name", test: (h) => /\b(nom du fonds|nom du support|fund name|libelle|denomination|nom|name|fonds|support)\b/.test(h) && !/\b(societe|gestion|company|manager|indice|benchmark|label)\b/.test(h) },
  { champ: "management_company", test: (h) => /\b(societe de gestion|gestionnaire|management company|asset manager|promoteur|sdg)\b/.test(h) },
  { champ: "currency", test: (h) => /\b(devise|currency|ccy|monnaie)\b/.test(h) },
  { champ: "product_type", test: (h) => /\b(type de produit|product type|type d instrument|type de fonds|fund type|vehicule)\b/.test(h) },
  { champ: "benchmark_index", test: (h) => /\b(indice de reference|indice|benchmark)\b/.test(h) },
  { champ: "category", test: (h) => /\b(categorie|category|classe d actifs?|asset class)\b/.test(h) },
  { champ: "srri", test: (h) => /\bsrri\b/.test(h) },
  { champ: "sri", test: (h) => /\b(sri|indicateur de risque)\b/.test(h) },
  { champ: "morningstar_rating", test: (h) => /\b(morningstar|etoiles|star rating)\b/.test(h) },
  { champ: "min_subscription_eur", test: (h) => /\b(souscription minimale|minimum d investissement|investissement minimum|min subscription|minimum investment)\b/.test(h) },
  { champ: "aum_eur", test: (h) => /\b(encours|actif net|actifs?|aum|fund size|total assets|net assets)\b/.test(h) && !/\bclasse\b/.test(h) },
  { champ: "max_drawdown_1y", test: avecPeriode(DD, 1) },
  { champ: "max_drawdown_3y", test: avecPeriode(DD, 3) },
  { champ: "sharpe_1y", test: avecPeriode(SHARPE, 1) },
  { champ: "sharpe_3y", test: avecPeriode(SHARPE, 3) },
  { champ: "volatility_1y", test: avecPeriode(VOL, 1) },
  { champ: "volatility_3y", test: avecPeriode(VOL, 3) },
  { champ: "performance_1y", test: avecPeriode(PERF, 1) },
  { champ: "performance_3y", test: avecPeriode(PERF, 3) },
  { champ: "performance_5y", test: avecPeriode(PERF, 5) },
  { champ: "ter", test: (h) => /\b(ter|total expense ratio)\b/.test(h) },
  { champ: "ongoing_charges", test: (h) => /\b(frais courants|ongoing charges?|frais priips|frais de gestion|management fee)\b/.test(h) },
  { champ: "entry_fee_max", test: (h) => /\b(frais d entree|frais entree|frais de souscription|frais souscription|droits d entree|entry fee|entry charge)\b/.test(h) },
  { champ: "exit_fee_max", test: (h) => /\b(frais de sortie|frais sortie|frais de rachat|frais rachat|exit fee|exit charge|redemption fee)\b/.test(h) },
  { champ: "pea_pme_eligible", test: (h) => /\bpea pme\b/.test(h) },
  { champ: "pea_eligible", test: (h) => /\bpea\b/.test(h) },
  { champ: "per_eligible", test: (h) => /\bper\b/.test(h) },
  { champ: "av_fr_eligible", test: (h) => /\b(assurance vie|av)\b/.test(h) },
  { champ: "cto_eligible", test: (h) => /\b(compte titres|cto)\b/.test(h) },
  { champ: "sfdr_article", test: (h) => /\bsfdr\b/.test(h) },
  { champ: "labels", test: (h) => /\blabels?\b/.test(h) },
  { champ: "inception_date", test: (h) => /\b(date de creation|creation|inception|date de lancement|lancement|launch date)\b/.test(h) },
];
const DATE_DONNEES = /\b(date de calcul|date des donnees|date de valorisation|date de valeur|as of|as at|date)\b/;

const RE_ISIN = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;
const ECHANTILLON = 300;

function valeurs(t: Tableau, i: number): string[] {
  const out: string[] = [];
  for (const l of t.lignes) {
    const v = (l[i] ?? "").trim();
    if (v && !estAbsent(v)) out.push(v);
    if (out.length >= ECHANTILLON) break;
  }
  return out;
}

function mediane(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/**
 * Unité d'une colonne de pourcentages, lue sur ses valeurs : une cellule « % » la
 * déclare ; sinon des valeurs grandes sont des pourcentages (1,5 de frais = 1,5 %),
 * des petites des fractions (0,015). Seuil propre aux frais, plus bas.
 */
export function uniteDevinee(vals: string[], frais: boolean): "pourcent" | "fraction" {
  if (vals.some((v) => v.includes("%"))) return "pourcent";
  const ns = vals.map(lireNombre).filter((n): n is number => n !== null).map(Math.abs);
  if (ns.length === 0) return "pourcent";
  return mediane(ns) > (frais ? 0.2 : 1) ? "pourcent" : "fraction";
}

function sourcePour(champ: ChampCible, h: string, vals: string[]): Pick<LigneCorrespondance, "source" | "forme"> {
  const def = definitionChamp(champ);
  switch (def.type) {
    case "nombre": {
      if (!def.unite) return { source: "nombre" };
      const source: SourceUnite = uniteDevinee(vals, def.unite === "fraction");
      if (champ.startsWith("performance_") && def.periode && def.periode > 1) {
        return { source, forme: /\b(annualis\w*|annuel\w*|annualized|annualised|p ?a)\b/.test(h) ? "annualisee" : "cumulee" };
      }
      return { source };
    }
    default:
      return { source: def.type as SourceUnite };
  }
}

/** Part des valeurs qui ressemblent à un ISIN. */
function partIsin(vals: string[]): number {
  return vals.length ? vals.filter((v) => RE_ISIN.test(v.toUpperCase())).length / vals.length : 0;
}

/** Part des valeurs textuelles (ni nombre, ni ISIN), de longueur raisonnable pour un nom. */
function partNom(vals: string[]): number {
  if (vals.length === 0) return 0;
  const ok = vals.filter((v) => v.length >= 6 && lireNombre(v) === null && !RE_ISIN.test(v.toUpperCase()));
  return ok.length / vals.length;
}

/** Proposition de correspondance pour un fichier d'un format inconnu, sans IA. */
export function devinerCorrespondance(t: Tableau): Correspondance {
  const normes = t.entetes.map(normaliser);
  const prises = new Set<number>();
  const lignes: LigneCorrespondance[] = [];
  const ajouter = (champ: ChampCible, i: number) => {
    prises.add(i);
    lignes.push({ champ, colonne: t.entetes[i]!, ...sourcePour(champ, normes[i]!, valeurs(t, i)) });
  };

  for (const r of REGLES) {
    const i = normes.findIndex((h, j) => !prises.has(j) && r.test(h));
    if (i >= 0) ajouter(r.champ, i);
  }

  // ISIN et nom sont indispensables : à défaut d'en-tête parlant, on les cherche au contenu.
  if (!lignes.some((l) => l.champ === "isin")) {
    let meilleur = -1;
    let part = 0.6;
    t.entetes.forEach((_, i) => {
      const p = prises.has(i) ? 0 : partIsin(valeurs(t, i));
      if (p >= part) [meilleur, part] = [i, p];
    });
    if (meilleur >= 0) ajouter("isin", meilleur);
  }
  if (!lignes.some((l) => l.champ === "name")) {
    let meilleur = -1;
    let part = 0.6;
    t.entetes.forEach((_, i) => {
      const p = prises.has(i) ? 0 : partNom(valeurs(t, i));
      if (p > part) [meilleur, part] = [i, p];
    });
    if (meilleur >= 0) ajouter("name", meilleur);
  }

  const c: Correspondance = { origine: "manuelle", lignes };
  const iDate = normes.findIndex((h, j) => !prises.has(j) && DATE_DONNEES.test(h));
  if (iDate >= 0) c.dateDonnees = { colonne: t.entetes[iDate]! };
  return c;
}

/** Champs indispensables que la proposition n'a pas trouvés. */
export function champsManquants(c: Correspondance): ChampCible[] {
  return (["isin", "name"] as const).filter((ch) => !c.lignes.some((l) => l.champ === ch));
}
