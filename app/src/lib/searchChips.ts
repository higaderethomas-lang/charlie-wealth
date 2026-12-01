// ─── Étiquettes de ce que la phrase a compris ────────────────────────────────
// Les puces affichées sous la zone de demande sont DÉRIVÉES des filtres, elles ne
// sont plus produites à côté d'eux.
//
// Elles l'étaient : le modèle rendait un tableau `chips` de libellés libres, en
// parallèle des filtres, et l'écran affichait ce tableau. Deux conséquences, toutes
// deux vécues sur « un etf monde à risque éligible pea » :
//
//   • le « × » d'une puce ne retirait que le LIBELLÉ. Le filtre, lui, restait posé
//     — et devenait invisible, ce que la charte interdit explicitement (« Ce que la
//     phrase a compris s'affiche en Tag effaçables […] jamais en filtre invisible »).
//     Retirer « Risque faible » d'un écran à zéro résultat laissait donc `sri_max:3`
//     à l'œuvre : la puce disparaissait, la liste restait vide, sans rien à quoi
//     s'en prendre.
//   • rien ne garantissait que les libellés disent les filtres réellement appliqués.
//     La distribution du cabinet, posée par l'app et non par la phrase, n'a jamais eu
//     de puce ; un libellé inventé par le modèle en aurait eu une sans filtre derrière.
//
// Dériver ferme les deux d'un coup : une puce EXISTE parce qu'un filtre existe, et
// elle porte les clés à retirer. Fonction pure — testable sans modèle ni réseau.

import type { ParsedFilters } from "./types";
import { regionLabel } from "./format";

/** Une puce : ce qu'on lit, et les champs de filtre que son « × » retire. */
export type SearchChip = {
  label: string;
  /** Clés de `ParsedFilters` que le retrait de cette puce efface. */
  keys: (keyof ParsedFilters)[];
  /**
   * Valeur visée dans une clé de type TABLEAU. Une même clé porte alors plusieurs
   * puces — « Monde » et « Europe » viennent toutes deux de `region` — et le retrait
   * ne doit emporter que la sienne. Absente pour les clés scalaires, effacées d'un bloc.
   */
  value?: string | number;
};

// ─── Libellés de VALEUR ──────────────────────────────────────────────────────
// `filterLabel` (screenerParams) nomme le CRITÈRE — « Zone », « Univers » — ce
// qu'il faut au bandeau de relâchement, qui dit ce qu'il a lâché. Une puce, elle,
// dit la VALEUR retenue : « Monde », « ETF ». Deux besoins, deux tables.

const UNIVERSE_LABEL: Record<string, string> = {
  opcvm: "OPCVM", etf: "ETF", scpi: "SCPI", fps: "FPS",
  fonds_euros: "Fonds euros", action: "Actions en direct", crypto: "Crypto",
  "structuré": "Structurés", fcpr: "FCPR", fcpi: "FCPI", fip: "FIP", fpci: "FPCI",
};

const ASSET_CLASS_LABEL: Record<string, string> = {
  action: "Actions", obligation: "Obligataire", diversifie: "Diversifié",
  monetaire: "Monétaire", immobilier: "Immobilier",
  matieres_premieres: "Matières premières", alternatif: "Alternatif",
  fonds_euros: "Fonds euros",
};

// L'enveloppe se lit « éligible » là où l'éligibilité est la question (PEA, PER) et
// se nomme simplement là où elle désigne un contrat (assurance-vie, compte-titres).
const ENVELOPE_LABEL: Record<string, string> = {
  PEA: "PEA éligible", "PEA-PME": "PEA-PME éligible", PER: "PER éligible",
  "AV-FR": "Assurance-vie", "AV-LUX": "Assurance-vie luxembourgeoise", CTO: "Compte-titres",
};

const STYLE_LABEL: Record<string, string> = {
  passif: "Passif", actif: "Actif", smart_beta: "Smart beta", alternatif: "Alternatif",
};

const PROFILE_LABEL: Record<string, string> = {
  prudent: "Prudent", equilibre: "Équilibré", dynamique: "Dynamique", flexible: "Flexible",
};

const LABEL_LABEL: Record<string, string> = {
  isr: "Label ISR", greenfin: "Label Greenfin", finansol: "Label Finansol",
};

const TAX_SCHEME_LABEL: Record<string, string> = {
  fip: "FIP", fip_corse: "FIP Corse", fip_outremer: "FIP Outre-mer",
  fcpi: "FCPI", fcpr: "FCPR", fpci: "FPCI",
};

/** Nombre à la française : séparateur décimal virgule, zéros de queue ôtés. */
function num(v: number): string {
  return String(v).replace(".", ",");
}

/**
 * Les puces à afficher pour ces filtres, dans un ordre stable : ce qui cadre
 * l'univers d'abord (type, classe, zone), puis les contraintes, puis le texte libre.
 *
 * `insurers` / `contracts` n'ont VOLONTAIREMENT pas de puce : le référencement a
 * déjà son propre bandeau, avec son propre retrait (« Voir tout l'univers »). Une
 * puce de plus dirait deux fois la même chose au même endroit.
 */
export function chipsFromFilters(f: ParsedFilters): SearchChip[] {
  const out: SearchChip[] = [];
  const push = (label: string, ...keys: (keyof ParsedFilters)[]) => out.push({ label, keys });
  /** Puce issue d'une clé TABLEAU : elle retient sa valeur pour un retrait ciblé. */
  const pushVal = (label: string, key: keyof ParsedFilters, value: string | number) =>
    out.push({ label, keys: [key], value });

  // ── Ce qui cadre l'univers ────────────────────────────────────────────────
  for (const u of f.universe ?? []) pushVal(UNIVERSE_LABEL[u] ?? u, "universe", u);
  for (const a of f.asset_class ?? []) pushVal(ASSET_CLASS_LABEL[a] ?? a, "asset_class", a);
  for (const p of f.allocation_profile ?? []) pushVal(PROFILE_LABEL[p] ?? p, "allocation_profile", p);
  for (const t of f.tax_schemes ?? []) pushVal(TAX_SCHEME_LABEL[t] ?? t.toUpperCase(), "tax_schemes", t);
  for (const r of f.region ?? []) pushVal(regionLabel(r) ?? r, "region", r);
  for (const s of f.sector ?? []) pushVal(s, "sector", s);
  // « Marché large » cadre l'univers au même titre qu'un secteur : il dit ce que
  // la phrase a compris de « ETF monde » (l'indice large, pas les thématiques).
  // Sans puce, le CGP verrait 501 lignes au lieu de 780 sans savoir pourquoi.
  if (f.broad_market) push("Marché large", "broad_market");
  for (const e of f.envelopes ?? []) pushVal(ENVELOPE_LABEL[e] ?? e, "envelopes", e);
  for (const s of f.management_style ?? []) pushVal(STYLE_LABEL[s] ?? s, "management_style", s);

  // ── Exclusions ────────────────────────────────────────────────────────────
  // « Hors tech » plutôt que « Technologie exclue » : c'est ainsi qu'on le dit.
  //
  // La ZONE garde ses capitales, le SECTEUR les perd. Ce n'est pas une inconséquence :
  // une zone est un nom propre (« Hors États-Unis », « Hors Chine »), un secteur est un
  // nom commun (« hors technologie », « hors énergie »). Tout minuscler rendrait
  // « Hors états-unis ».
  for (const r of f.exclude_regions ?? []) pushVal(`Hors ${regionLabel(r) ?? r}`, "exclude_regions", r);
  for (const s of f.exclude_sectors ?? []) pushVal(`Hors ${s.toLowerCase()}`, "exclude_sectors", s);

  // ── Risque et durabilité ──────────────────────────────────────────────────
  // Le cran SRI est écrit en clair. « Risque faible » ne disait pas 3 et laissait
  // croire à une appréciation, alors que c'est un seuil qu'on peut vouloir bouger.
  if (f.sri_min != null && f.sri_max != null) push(`Risque ${f.sri_min} à ${f.sri_max}`, "sri_min", "sri_max");
  else if (f.sri_max != null) push(`Risque ${f.sri_max} au plus`, "sri_max");
  else if (f.sri_min != null) push(`Risque ${f.sri_min} au moins`, "sri_min");

  for (const a of f.sfdr ?? []) pushVal(`Article ${a}`, "sfdr", a);
  for (const l of f.labels ?? []) pushVal(LABEL_LABEL[l] ?? l, "labels", l);

  // ── Contraintes chiffrées ─────────────────────────────────────────────────
  if (f.ter_max != null)        push(`Frais ${num(f.ter_max)} % au plus`, "ter_max");
  if (f.no_entry_fee)           push("Sans frais d'entrée", "no_entry_fee");
  if (f.drawdown_max != null)   push(`Perte ${num(f.drawdown_max)} % au plus`, "drawdown_max");
  if (f.vol_max != null)        push(`Volatilité ${num(f.vol_max)} % au plus`, "vol_max");
  if (f.vol_3y_max != null)     push(`Volatilité 3 ans ${num(f.vol_3y_max)} % au plus`, "vol_3y_max");
  if (f.perf_1y_min != null)    push(`Perf 1 an ${num(f.perf_1y_min)} % au moins`, "perf_1y_min");
  if (f.perf_3y_min != null)    push(`Perf 3 ans ${num(f.perf_3y_min)} % au moins`, "perf_3y_min");
  if (f.perf_5y_min != null)    push(`Perf 5 ans ${num(f.perf_5y_min)} % au moins`, "perf_5y_min");
  if (f.sharpe_min != null)     push(`Sharpe ${num(f.sharpe_min)} au moins`, "sharpe_min");
  if (f.sharpe_3y_min != null)  push(`Sharpe 3 ans ${num(f.sharpe_3y_min)} au moins`, "sharpe_3y_min");
  if (f.beats_benchmark)        push("Bat son indice", "beats_benchmark");
  if (f.morningstar_min != null) push(`Morningstar ${f.morningstar_min} étoiles au moins`, "morningstar_min");
  if (f.aum_min != null)        push(`Encours ${num(f.aum_min)} M€ au moins`, "aum_min");
  if (f.track_record_min != null) push(`${num(f.track_record_min)} ans d'ancienneté au moins`, "track_record_min");
  if (f.retrocession_min != null) push(`Rétrocession ${num(f.retrocession_min)} % au moins`, "retrocession_min");
  if (f.has_kid)                push("Avec DICI", "has_kid");

  // ── Fonds à échéance ──────────────────────────────────────────────────────
  // Le millésime absorbe la puce « Fonds à échéance » quand il est posé : les deux
  // ensemble diraient deux fois qu'on cherche un fonds daté.
  const my0 = f.maturity_year_min, my1 = f.maturity_year_max;
  if (my0 != null && my1 != null && my0 === my1) push(`Échéance ${my0}`, "maturity_year_min", "maturity_year_max", "target_maturity");
  else if (my0 != null && my1 != null)           push(`Échéance ${my0} à ${my1}`, "maturity_year_min", "maturity_year_max", "target_maturity");
  else if (my0 != null)                          push(`Échéance à partir de ${my0}`, "maturity_year_min", "target_maturity");
  else if (my1 != null)                          push(`Échéance jusqu'à ${my1}`, "maturity_year_max", "target_maturity");
  else if (f.target_maturity)                    push("Fonds à échéance", "target_maturity");

  // ── Nommés ────────────────────────────────────────────────────────────────
  for (const g of f.gestionnaires ?? []) pushVal(g, "gestionnaires", g);
  if (f.manager_search) push(f.manager_search, "manager_search");
  for (const c of f.currency ?? []) pushVal(c, "currency", c);
  if (f.free_text) push(`« ${f.free_text} »`, "free_text");

  return out;
}

/**
 * Les filtres privés de ce que porte cette puce.
 *
 * Clé TABLEAU : on ôte la seule valeur de la puce, et la clé ne disparaît que
 * lorsqu'elle se retrouve vide — retirer « Monde » ne doit pas emporter « Europe ».
 * Clé SCALAIRE : effacée d'un bloc.
 */
export function removeChip(f: ParsedFilters, chip: SearchChip): ParsedFilters {
  const next: Record<string, unknown> = { ...f };
  for (const key of chip.keys) {
    const cur = next[key];
    if (Array.isArray(cur) && chip.value !== undefined) {
      const reste = cur.filter((v) => v !== chip.value);
      if (reste.length) next[key] = reste;
      else delete next[key];
    } else {
      delete next[key];
    }
  }
  return next as ParsedFilters;
}
