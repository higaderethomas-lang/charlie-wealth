// La demande en une phrase de l'onglet Contrats, lue sans IA : enveloppe, assureur,
// Luxembourg, seuils de frais, de fonds euros et de nombre de supports, ordre de tri.
// Chaque exemple de la zone de demande doit donner au moins un critère (garde dans
// les tests) : un exemple est une promesse.
import type { ContratLigne, Enveloppe } from "./donnees";

export type Tri = "sharpe" | "perf" | "vol" | "frais" | "fondsEuros" | "supports";

export type DemandeContrat = {
  enveloppe?: Enveloppe;
  luxembourg?: boolean;
  assureurs: string[];
  fraisGestionMax?: number;
  fraisEntreeMax?: number;
  fondsEurosMin?: number;
  supportsMin?: number;
  sharpeMin?: number;
  tri?: Tri;
};

export const EXEMPLES_CONTRATS = [
  "Une assurance vie luxembourgeoise avec plus de 300 supports, classée par Sharpe.",
  "Un PER à moins de 0,6 % de frais de gestion.",
  "Une assurance vie sans frais d'entrée, fonds euros au-dessus de 2,5 %.",
  "Les contrats de capitalisation Generali, les moins chers d'abord.",
  "Un contrat dont les supports ont un Sharpe médian au-dessus de 0,5.",
];

const sansAccents = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const echappe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Un nom entier, pas un morceau de mot : « axa » ne se lit pas dans « taxation ». */
const mot = (s: string) => new RegExp(`(?:^|[^a-z0-9])${echappe(s)}(?![a-z0-9])`);
const nombre = (s: string) => Number(s.replace(/\s/g, "").replace(",", "."));

// Seuil numérique après un intitulé : « frais de gestion sous 0,6 % », « au-dessus de 2,5 % ».
const NB = "(\\d+(?:[.,]\\d+)?)";
const MAX = "(?:sous|moins de|inferieurs? a|au plus|max(?:imum)?|<=?|en dessous de|jusqu'a)";
const MIN = "(?:au[- ]dessus de|plus de|superieurs? a|au moins|min(?:imum)?|>=?|des)";

function seuil(t: string, intitule: string, borne: string): number | undefined {
  const avant = new RegExp(`${intitule}[^.;]{0,25}?${borne}\\s*${NB}`).exec(t);
  if (avant) return nombre(avant[1]);
  const apres = new RegExp(`${borne}\\s*${NB}\\s*%?\\s*(?:de |d')?${intitule}`).exec(t);
  return apres ? nombre(apres[1]) : undefined;
}

/** Ce que la phrase demande. `assureurs` : les noms connus de la base, pour les reconnaître. */
export function lireDemandeContrat(texte: string, assureurs: string[]): DemandeContrat {
  const t = sansAccents(texte).replace(/['’]/g, "'");
  const d: DemandeContrat = { assureurs: [] };

  if (/\bper\b|retraite|perin/.test(t)) d.enveloppe = "per";
  else if (/\bpea\b/.test(t)) d.enveloppe = "pea";
  else if (/capitalisation|\bcapi\b/.test(t)) d.enveloppe = "capi";
  else if (/assurance[- ]vie|\bav\b/.test(t)) d.enveloppe = "av";

  if (/luxembourg|\blux\b/.test(t)) d.luxembourg = true;

  // Le nom le plus long d'abord : « Generali Luxembourg » avant « Generali ».
  const connus = [...assureurs].sort((a, b) => b.length - a.length);
  let reste = t;
  for (const a of connus) {
    const motif = mot(sansAccents(a));
    if (a.length >= 3 && motif.test(reste)) {
      d.assureurs.push(a);
      reste = reste.replace(new RegExp(motif.source, "g"), " ");
    }
  }
  // Un nom de groupe (« Generali ») couvre ses entités (« Generali Vie », « Generali Retraite »).
  if (d.assureurs.length === 0) {
    for (const a of connus) {
      const premier = sansAccents(a).split(/\s+/)[0];
      if (premier.length >= 3 && mot(premier).test(t)) d.assureurs.push(a);
    }
  }

  if (/sans frais d'entree|frais d'entree (?:nuls?|a 0|offerts)|0 ?% de frais d'entree/.test(t)) d.fraisEntreeMax = 0;
  else {
    const e = seuil(t, "frais d'entree", MAX);
    if (e !== undefined) d.fraisEntreeMax = e;
  }
  const g = seuil(t, "frais (?:de gestion|sur (?:les )?uc)", MAX) ?? seuil(t, "de frais", MAX);
  if (g !== undefined) d.fraisGestionMax = g;
  const fe = seuil(t, "fonds (?:en )?euros?", MIN);
  if (fe !== undefined) d.fondsEurosMin = fe;
  const sup = /(?:plus de|au moins|minimum|>=?)\s*(\d+)\s*(?:supports|uc|unites de compte|fonds)/.exec(t);
  if (sup) d.supportsMin = Number(sup[1]);
  const sh = seuil(t, "sharpe(?: median)?", MIN);
  if (sh !== undefined) d.sharpeMin = sh;

  if (/par sharpe|meilleur sharpe|sharpe le plus/.test(t)) d.tri = "sharpe";
  else if (/moins chers?|par frais|frais les plus bas/.test(t)) d.tri = "frais";
  else if (/par performance|plus performants?|meilleure performance/.test(t)) d.tri = "perf";
  else if (/moins volatils?|par volatilite/.test(t)) d.tri = "vol";
  else if (/meilleurs? fonds euros|par fonds euros/.test(t)) d.tri = "fondsEuros";
  else if (/plus de choix|par nombre de supports|univers le plus large/.test(t)) d.tri = "supports";

  return d;
}

/** La demande a-t-elle retenu quelque chose ? */
export function demandeVide(d: DemandeContrat): boolean {
  return (
    d.enveloppe === undefined && d.luxembourg === undefined && d.assureurs.length === 0 &&
    d.fraisGestionMax === undefined && d.fraisEntreeMax === undefined && d.fondsEurosMin === undefined &&
    d.supportsMin === undefined && d.sharpeMin === undefined && d.tri === undefined
  );
}

/** Ce que la phrase a retenu, en pastilles. */
export function pastillesDemande(d: DemandeContrat): string[] {
  const fr = (n: number) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(n);
  const p: string[] = [];
  if (d.enveloppe) p.push(LIBELLE_ENVELOPPE[d.enveloppe]);
  if (d.luxembourg) p.push("Luxembourg");
  for (const a of d.assureurs) p.push(a);
  if (d.fraisGestionMax !== undefined) p.push(`Frais de gestion ≤ ${fr(d.fraisGestionMax)} %`);
  if (d.fraisEntreeMax !== undefined)
    p.push(d.fraisEntreeMax === 0 ? "Sans frais d'entrée" : `Frais d'entrée ≤ ${fr(d.fraisEntreeMax)} %`);
  if (d.fondsEurosMin !== undefined) p.push(`Fonds euros ≥ ${fr(d.fondsEurosMin)} %`);
  if (d.supportsMin !== undefined) p.push(`Plus de ${d.supportsMin} supports`);
  if (d.sharpeMin !== undefined) p.push(`Sharpe médian ≥ ${fr(d.sharpeMin)}`);
  if (d.tri) p.push(`Tri : ${LIBELLE_TRI[d.tri]}`);
  return p;
}

export const LIBELLE_ENVELOPPE: Record<Enveloppe, string> = {
  av: "Assurance vie",
  capi: "Capitalisation",
  per: "PER",
  pea: "PEA",
  pep: "PEP",
};

export const LIBELLE_TRI: Record<Tri, string> = {
  sharpe: "Sharpe",
  perf: "Performance",
  vol: "Volatilité",
  frais: "Frais",
  fondsEuros: "Fonds euros",
  supports: "Supports",
};

/**
 * Les contrats qui répondent. Un critère chiffré écarte un contrat dont la donnée
 * manque : on ne promet pas « moins de 0,6 % » sur un contrat dont on ignore les frais.
 * Les contrats fermés à la commercialisation ne sont gardés que sur demande.
 */
export function filtrerContrats(
  lignes: ContratLigne[],
  d: DemandeContrat,
  opts: { fermes?: boolean } = {},
): ContratLigne[] {
  const out = lignes.filter((c) => {
    if (!opts.fermes && c.ferme) return false;
    if (d.enveloppe && !c.enveloppes.includes(d.enveloppe)) return false;
    if (d.luxembourg && !c.luxembourg) return false;
    if (d.assureurs.length && !d.assureurs.includes(c.assureur)) return false;
    if (d.fraisGestionMax !== undefined && (c.fraisGestionUc === null || c.fraisGestionUc > d.fraisGestionMax)) return false;
    if (d.fraisEntreeMax !== undefined && (c.fraisEntree === null || c.fraisEntree > d.fraisEntreeMax)) return false;
    if (d.fondsEurosMin !== undefined && (c.fondsEurosTaux === null || c.fondsEurosTaux < d.fondsEurosMin)) return false;
    if (d.supportsMin !== undefined && c.supports < d.supportsMin) return false;
    if (d.sharpeMin !== undefined && (c.sharpe3 === null || c.sharpe3 < d.sharpeMin)) return false;
    return true;
  });
  return trierContrats(out, d.tri ?? "supports");
}

/** Tri par critère ; une valeur manquante va toujours en fin de liste. */
export function trierContrats(lignes: ContratLigne[], tri: Tri): ContratLigne[] {
  const cle: Record<Tri, (c: ContratLigne) => number | null> = {
    sharpe: (c) => c.sharpe3,
    perf: (c) => c.perf3,
    vol: (c) => (c.vol3 === null ? null : -c.vol3),
    frais: (c) => (c.fraisGestionUc === null ? null : -c.fraisGestionUc),
    fondsEuros: (c) => c.fondsEurosTaux,
    supports: (c) => c.supports,
  };
  const f = cle[tri];
  return [...lignes].sort((a, b) => {
    const va = f(a);
    const vb = f(b);
    if (va === null && vb === null) return a.assureur.localeCompare(b.assureur, "fr");
    if (va === null) return 1;
    if (vb === null) return -1;
    return vb - va || a.assureur.localeCompare(b.assureur, "fr");
  });
}
