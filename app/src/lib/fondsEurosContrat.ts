// Le fonds euros d'un contrat, d'après les conditions du contrat (livrées avec
// l'outil) : son nom et son taux servi.
//
// Les données de fonds déposées décrivent les supports en euro sous un code interne,
// jamais rattaché aux listes de contrats (faites d'ISIN). Sans cette ligne, un
// portefeuille construit dans un contrat ne pouvait pas loger sa part de fonds
// euros : le moteur la redistribuait en actions et obligations.
import { FONDS_EUROS_VOL_CAP, type FundRow } from "./allocationInput";

const PREFIXE = "FE_";

/** Identifiant stable du fonds euros d'un contrat. Accepté partout où passe un ISIN. */
export function idFondsEuros(cle: string): string {
  // FNV-1a 32 bits : court, stable, sans dépendance.
  let h = 0x811c9dc5;
  for (const c of cle) {
    h ^= c.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${PREFIXE}${h.toString(36).toUpperCase()}`;
}

/** Cette ligne est-elle un fonds euros de contrat (et non un fonds de la base) ? */
export function estFondsEurosContrat(isin: string): boolean {
  return isin.startsWith(PREFIXE);
}

export type TermesEuro = {
  key: string;
  fonds_euros_nom: string | null;
  fonds_euros_taux_pct: number | string | null;
  fonds_euros_annee?: number | null;
  confidence?: string | null;
  as_of?: string | null;
};

const RANG: Record<string, number> = { scraped: 3, curated: 2 };

/** Une ligne de fonds euros par contrat dont les conditions donnent un taux servi. */
export function fondsEurosDesContrats(termes: TermesEuro[], contrats: string[]): FundRow[] {
  const voulus = new Set(contrats);
  const meilleur = new Map<string, TermesEuro>();
  for (const t of termes) {
    if (!voulus.has(t.key) || t.fonds_euros_taux_pct == null) continue;
    const prec = meilleur.get(t.key);
    const rang = (x: TermesEuro) => RANG[x.confidence ?? ""] ?? 1;
    if (
      !prec ||
      rang(t) > rang(prec) ||
      (rang(t) === rang(prec) && (t.as_of ?? "") > (prec.as_of ?? ""))
    ) {
      meilleur.set(t.key, t);
    }
  }
  const lignes: FundRow[] = [];
  for (const cle of contrats) {
    const t = meilleur.get(cle);
    if (!t) continue;
    const taux = Number(t.fonds_euros_taux_pct);
    if (!Number.isFinite(taux)) continue;
    const assureur = cle.split("::")[0] ?? "";
    lignes.push({
      isin: idFondsEuros(cle),
      name: `${t.fonds_euros_nom?.trim() || "Fonds euros"} (${assureur})`,
      product_type: "fonds_euros",
      asset_class_broad: "fonds_euros",
      category_normalized: "Fonds Euros",
      region_normalized: "europe",
      performance_1y: taux,
      performance_3y: ((1 + taux / 100) ** 3 - 1) * 100,
      // Le capital est garanti, mais une volatilité nulle rendrait la ligne non
      // optimisable : celle des fonds euros, plafonnée (cf. FONDS_EUROS_VOL_CAP).
      volatility_1y: FONDS_EUROS_VOL_CAP * 100,
      volatility_3y: FONDS_EUROS_VOL_CAP * 100,
      max_drawdown_3y: 0,
      risk_score: 1,
      currency: "EUR",
      data_completeness: 100,
    } as FundRow);
  }
  return lignes;
}
