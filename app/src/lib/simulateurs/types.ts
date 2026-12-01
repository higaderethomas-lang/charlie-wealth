// Socle des simulateurs patrimoniaux : un simulateur = des champs typés + une
// fonction de calcul PURE et déterministe (aucune IA dans le calcul — l'IA ne
// sert qu'à router la demande et pré-remplir les champs, cf. /api/simulateurs).
// Chaque module de `defs/` exporte un SimulateurDef enregistré dans registry.ts.

type FieldType = "eur" | "pct" | "int" | "enum" | "bool" | "date";

/**
 * Sens métier d'un champ, DÉCLARÉ (jamais deviné d'après son nom). Deux champs
 * qui portent la même sémantique désignent la même grandeur : c'est ce qui
 * autorise le report d'une valeur d'un simulateur à l'autre, ou depuis le profil
 * client, même quand les clés diffèrent (`duree` ici, `horizon` là).
 *
 * Sans sémantique, aucun report automatique : `duree` d'un crédit n'est pas la
 * durée d'un plan d'épargne, et rien ne doit le laisser croire.
 */
export type FieldSemantic =
  | "capital_initial" // capital de départ d'une projection
  | "versement_mensuel" // épargne programmée mensuelle
  | "horizon_annees" // durée du projet, en années
  | "rendement_annuel_pct" // hypothèse de performance annuelle
  | "frais_annuels_pct" // frais de gestion annuels supportés
  | "tmi_pct" // tranche marginale d'imposition du foyer
  | "couple" // marié ou pacsé
  | "taux_credit_pct" // taux d'intérêt d'un emprunt (jamais un rendement)
  | "duree_credit_annees" // durée d'un emprunt (jamais l'horizon d'un placement)
  | "montant_emprunte" // capital emprunté (jamais un capital placé)
  | "prix_acquisition_bien" // valeur d'acquisition d'un bien immobilier
  | "revenu_imposable" // revenu net imposable annuel du foyer
  | "enfants_a_charge" // enfants comptés au quotient familial (≠ nombre d'héritiers)
  // Un versement sur un PER n'est ni un capital de départ (il se déduit du
  // revenu de l'année, il ne se projette pas), ni une épargne programmée : c'est
  // la grandeur que le CGP écrit en premier quand il parle retraite, et elle
  // n'atterrissait dans aucun champ.
  | "versement_per" // versement volontaire sur un PER, déductible du revenu
  | "valeur_bien_pp"; // valeur d'un bien en PLEINE propriété (nue-propriété)

interface FieldOption {
  value: string;
  label: string;
}

/** Valeurs saisies (formulaire) ou extraites (IA) — clé = FieldDef.key. */
export type CalcValues = Record<string, number | string | boolean | undefined>;

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  /** Choix pour type "enum". */
  options?: FieldOption[];
  /** Champ obligatoire pour lancer le calcul (défaut : true). */
  required?: boolean;
  /** Valeur proposée par défaut (pré-remplie, modifiable). */
  default?: number | string | boolean;
  /** Aide courte affichée sous le champ (unité, référence légale…). */
  help?: string;
  min?: number;
  max?: number;
  /** Champ conditionnel : affiché (et exigé) seulement si le prédicat est vrai. */
  showIf?: (values: CalcValues) => boolean;
  /**
   * Grandeur métier portée par le champ. À ne poser que si la valeur a
   * exactement le même sens ailleurs : elle devient alors reportable entre
   * simulateurs et depuis le profil client (cf. lib/simulateurs/handoff).
   */
  semantic?: FieldSemantic;
}

// ─── Restitution structurée ──────────────────────────────────────────────────
// Le résultat n'est JAMAIS un paragraphe : des blocs typés que l'UI sait rendre
// (tuiles KPI, tableaux de tranches, graphiques, notes d'hypothèses).

export interface CalcKpi {
  label: string;
  /** Valeur déjà formatée (ex. « 38 194 € ») — l'UI n'interprète pas. */
  value: string;
  // Pas de sous-titre sous la valeur : le bandeau montre des CHIFFRES, la
  // lecture vit dans les `diagnostics`. Une ligne d'explication sous chaque
  // tuile transformait la synthèse en paragraphe et faisait doublon avec eux.
  tone?: "ok" | "warn" | "bad";
}

export interface CalcTable {
  title?: string;
  columns: string[];
  rows: string[][];
  /** Ligne de total, détachée et mise en gras sous le corps du tableau. */
  total?: string[];
}

/**
 * Constat de conseil : ce que les chiffres impliquent, et quoi en faire.
 *
 * C'est la valeur ajoutée du CGP, pas le calcul. Un bilan qui affiche
 * « 24,49 % d'endettement » laisse le conseiller commenter seul ; un bilan qui
 * dit « capacité d'emprunt encore disponible » lui donne son accroche. Distinct
 * des `notes`, qui sont les hypothèses et limites du calcul (repliées).
 */
export interface CalcDiagnostic {
  /** Le constat, court et affirmatif. */
  label: string;
  /** Le chiffre qui le fonde et ce qu'on en fait. */
  detail: string;
  tone?: "ok" | "warn" | "bad";
}

interface CalcChartItem {
  label: string;
  value: number;
  /**
   * Ce que le poste VAUT pour le client, quand la teinte le dit à sa place.
   *
   * 🛑 SANS ÇA, LA COULEUR SUIT L'ORDRE D'ÉCRITURE ET DIT L'INVERSE DU CHIFFRE.
   * Les parts se teintent par index dans `CHART_FUND_SERIES`, dont la deuxième
   * couleur est un vert. Sur un comparatif de deux options, la moins chère
   * (29 500 €) serait donc en brun et la plus chère (38 194 €) en vert, avec en
   * prime la barre la plus longue — vert et long pour ce qu'il faut éviter. La charte réserve le vert au gain (§2, statuts) : un
   * poste qui porte un sens le déclare, les autres gardent la palette de séries.
   */
  tone?: "ok" | "bad";
}

/** Une série de la courbe temporelle (ex. « Capital », « Versements cumulés »). */
interface CalcSeries {
  name: string;
  /** Un point par abscisse de `xLabels` — valeurs en euros (l'UI formate). */
  points: number[];
  /**
   * Série de REPÈRE, pas de trajectoire : un objectif à atteindre, un seuil, un
   * plafond. Tracée en pointillé et en teinte discrète, elle ne concourt pas
   * avec les courbes qu'elle sert à situer.
   *
   * 🛑 Sans cette distinction, « Capital nécessaire » était tracé du même trait
   * plein et du même poids que « Capital projeté » : la slide montrait deux
   * trajectoires côte à côte, dont l'une était parfaitement horizontale, et le
   * conseiller devait expliquer à l'oral laquelle des deux était la cible.
   */
  reference?: boolean;
}

export interface CalcChart {
  /**
   * `progress` : barres horizontales libellées, chacune avec sa valeur et sa
   * part. Là où le donut sature au-delà de 3-4 parts et oblige à faire
   * l'aller-retour entre la légende et les secteurs, la barre garde le libellé
   * collé à la valeur et se lit de haut en bas. C'est la forme d'une ventilation
   * détaillée (poste par poste) ; le donut reste celle d'une répartition en 2-3
   * grandes masses.
   *
   * `area` : mêmes séries qu'une courbe, mais EMPILÉES et remplies. La forme
   * d'une décomposition qui évolue dans le temps — versements puis intérêts,
   * capital remboursé puis restant dû : l'épaisseur de chaque bande se lit
   * directement, là où deux courbes obligent à mesurer un écart à l'œil.
   *
   * `waterfall` : cascade. Un montant de départ, des ponctions et des apports
   * successifs, un montant d'arrivée. La forme d'un « de la valeur brute au net
   * transmis », que le tableau disait ligne à ligne sans jamais le montrer.
   */
  type: "bar" | "donut" | "line" | "progress" | "area" | "waterfall";
  title?: string;
  /** Barres / donut / progress : valeurs en euros (l'UI formate). */
  items?: CalcChartItem[];
  /**
   * `progress` : référence des barres. Absent, la plus grande barre fait 100 %
   * (comparaison entre postes) ; fourni, les barres se lisent contre ce repère
   * — un objectif, un plafond de déduction — et l'on voit la marge restante.
   * Le repère est TRACÉ, pas seulement sous-entendu : une jauge dont la borne
   * reste invisible ne dit pas contre quoi elle se mesure.
   */
  max?: number;
  /** `progress` : ce que le repère représente (« Objectif », « Plafond »). */
  maxLabel?: string;
  /**
   * `progress` : les postes sont des ALTERNATIVES, pas les parts d'un tout.
   *
   * 🛑 UNE PART DE RIEN. Sans repère, chaque barre annoncerait sa part de la somme
   * des barres. Entre une option A à 29 500 € et une option B à 38 194 €, cela
   * donnerait « 43,6 % » et « 56,4 % » : les parts d'un total de 67 694 € que
   * personne ne paiera jamais, puisque l'une EXCLUT l'autre.
   * On ne garde alors que les montants ; l'écart, lui, est déjà un chiffre clé.
   */
  compare?: boolean;
  /** Courbe (`line`, `area`) : abscisses (années) partagées par toutes les séries. */
  xLabels?: string[];
  /** Courbe (`line`, `area`) : une ou plusieurs séries superposées. */
  series?: CalcSeries[];
  /**
   * `waterfall` : montant de départ de la cascade. Les `items` qui suivent sont
   * des VARIATIONS signées (négatives pour une ponction), et le solde final se
   * déduit — il ne se saisit pas, sous peine de pouvoir contredire ses termes.
   */
  start?: { label: string; value: number };
  /** `waterfall` : intitulé du solde final. */
  endLabel?: string;
}

export interface CalcResult {
  kpis: CalcKpi[];
  tables?: CalcTable[];
  charts?: CalcChart[];
  /** Lecture du résultat : les constats à porter au client (cf. CalcDiagnostic). */
  diagnostics?: CalcDiagnostic[];
  /** Hypothèses et limites du calcul — affichées sous le résultat. */
  notes?: string[];
  /** Références légales (ex. « Art. 777 CGI »). */
  refs?: string[];
  /**
   * Grandeurs métier PRODUITES par le calcul, en valeur brute (jamais formatée),
   * reportables au simulateur suivant.
   *
   * Le report ne transportait que les champs SAISIS. « Impôt sur le revenu →
   * Plus-values mobilières » ne reprenait donc rien, alors que le premier venait
   * de calculer la TMI dont le second a besoin : le CGP la relisait à l'écran
   * pour la retaper d'un onglet à l'autre.
   *
   * À ne déclarer QUE si la grandeur garde exactement le même sens ailleurs.
   * Un capital projeté à 20 ans n'est pas le capital initial d'une autre
   * projection, une TMI après déduction n'est pas la TMI du foyer : dans le
   * doute, on ne déclare pas, et le champ reste à remplir à la main.
   */
  produced?: Partial<Record<FieldSemantic, number | string | boolean>>;
  /**
   * Valeurs réellement RETENUES par le calcul, quand elles diffèrent de ce que
   * porte le champ.
   *
   * Quelques simulateurs replient un champ facultatif laissé vide sur une autre
   * grandeur du dossier : `objectif_revenu || revenu_actuel` pour la retraite,
   * `revenus_pro || revenu` pour le PER. Le repli vivait dans `compute` et
   * n'était visible nulle part, si bien que le récapitulatif « Hypothèses
   * retenues » du document imprimait « Revenu souhaité : 0 € » sur la slide qui
   * suit celle où le même document venait d'écrire « 5 500 € souhaités ». Un
   * document remis à un client ne peut pas se contredire d'une page à l'autre.
   *
   * À ne déclarer QUE pour un champ dont la valeur retenue n'est pas celle du
   * champ. Un champ pris tel quel n'a rien à faire ici : le récapitulatif lit
   * déjà la saisie et son défaut.
   */
  valuesUsed?: CalcValues;
}

export type SimulateurCategory =
  | "patrimoine" // bilan patrimonial global (synthèse actif/passif)
  | "epargne" // capitalisation, versements programmés, comparateurs d'enveloppes
  | "fiscalite" // IR/TMI, PER, AV rachat, plus-values, défiscalisation
  | "retraite" // déficit de revenus, rente, taux de remplacement
  | "immobilier"; // crédit, capacité, plus-value immo, LMNP, déficit foncier, SCPI

/** Libellé de famille pour la grille du catalogue (ordre = ordre d'affichage). */
export const CATEGORY_LABELS: Record<SimulateurCategory, string> = {
  patrimoine: "Patrimoine",
  epargne: "Épargne et projection",
  retraite: "Retraite",
  fiscalite: "Fiscalité",
  immobilier: "Immobilier",
};

export const CATEGORY_ORDER: SimulateurCategory[] = [
  "patrimoine",
  "epargne",
  "retraite",
  "fiscalite",
  "immobilier",
];

export interface SimulateurDef {
  /** Slug stable (URL, routing IA). */
  id: string;
  title: string;
  /** Une phrase — sert à la carte UI ET au prompt de routing IA. */
  description: string;
  category: SimulateurCategory;
  /** Formulations alternatives pour aider le routing IA (« LMNP », « PER »…). */
  aliases?: string[];
  /** Simulateurs à proposer en « Aller plus loin » depuis le résultat (ids). */
  related?: string[];
  fields: FieldDef[];
  /**
   * Le formulaire a-t-il de quoi produire un résultat qui veuille dire quelque
   * chose ? Rend le message à afficher, ou `null` si tout va bien.
   *
   * `missingFields` juge CHAMP PAR CHAMP, ce qui ne suffit pas quand chaque
   * champ est légitimement optionnel mais qu'il en faut au moins un. Un bilan
   * patrimonial dont chaque ligne peut valoir zéro — « pas d'assurance-vie »,
   * « pas de dettes » — affichait « Patrimoine net : 0 € » sur un écran auquel
   * personne n'avait touché : rien d'inventé, mais un résultat sur un dossier
   * inexistant.
   *
   * Optionnel : les 41 autres simulateurs ont au moins un champ requis, leur
   * blocage se joue déjà au niveau du champ.
   */
  incomplet?: (values: CalcValues) => string | null;
  compute: (values: CalcValues) => CalcResult;
}

// ─── Helpers partagés (formatage, lecture des valeurs) ───────────────────────

// 🛑 L'espace qui précède l'unité est une FINE INSÉCABLE (U+202F), la règle de
// `design.md` et celle des helpers de `format.ts` : « 38 194 € » ne doit pas se
// couper en fin de ligne. Elle est écrite `\u202f` plutôt que collée telle
// quelle — à l'œil, U+202F et une espace ordinaire sont identiques, et un diff
// ne les distingue pas. En clair, personne ne la « corrige » par mégarde.

/** Format euro entier fr-FR (« 38 194 € »). */
export function eur(n: number): string {
  return `${Math.round(n).toLocaleString("fr-FR")}\u202f€`;
}

/** Format pourcentage (« 31,25 % »), sans zéros inutiles. */
export function pct(n: number): string {
  return `${n.toLocaleString("fr-FR", { maximumFractionDigits: 2 })}\u202f%`;
}

/** Lit un nombre depuis CalcValues (0 si absent/invalide — les champs requis sont validés en amont). */
export function num(v: CalcValues, key: string): number {
  const raw = v[key];
  const n = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(n) ? n : 0;
}

export function str(v: CalcValues, key: string): string {
  return typeof v[key] === "string" ? (v[key] as string) : "";
}

export function bool(v: CalcValues, key: string): boolean {
  return v[key] === true || v[key] === "true";
}

/**
 * Champs actifs pour des valeurs données (résout les showIf) — l'UI n'affiche
 * que ceux-là, la validation n'exige que ceux-là.
 */
export function activeFields(def: SimulateurDef, values: CalcValues): FieldDef[] {
  return def.fields.filter((f) => !f.showIf || f.showIf(values));
}

/** Clés des champs requis actifs encore manquants (bloquent le calcul). */
export function missingFields(def: SimulateurDef, values: CalcValues): FieldDef[] {
  return activeFields(def, values).filter((f) => {
    if (f.required === false) return false;
    const v = values[f.key];
    if (v === undefined || v === "") return f.default === undefined;
    return false;
  });
}

/**
 * Convertit et VALIDE des valeurs d'origine externe (sortie LLM, paramètres
 * d'URL, profil client stocké) contre les champs du simulateur : type, enum,
 * bornes. Point de passage unique — aucune valeur non contrôlée n'atteint un
 * formulaire, d'où qu'elle vienne.
 *
 * Une valeur hors bornes est ÉCARTÉE, jamais ramenée dans l'intervalle : une
 * aberration trahit une mauvaise lecture, et un champ vide vaut mieux qu'un
 * champ faux. Les champs conditionnels que la situation n'expose pas sont
 * retirés en fin de passe.
 */
export function coerceValues(def: SimulateurDef, raw: Record<string, unknown>): CalcValues {
  const out: CalcValues = {};
  for (const f of def.fields) {
    const v = raw[f.key];
    if (v === undefined || v === null || v === "") continue;
    switch (f.type) {
      case "eur":
      case "pct":
      case "int": {
        const n =
          typeof v === "number" ? v : Number(String(v).replace(/\s/g, "").replace(",", "."));
        if (!Number.isFinite(n)) break;
        if (f.min != null && n < f.min) break;
        if (f.max != null && n > f.max) break;
        out[f.key] = f.type === "int" ? Math.round(n) : n;
        break;
      }
      case "enum": {
        if (typeof v === "string" && f.options?.some((o) => o.value === v)) out[f.key] = v;
        break;
      }
      case "bool": {
        if (typeof v === "boolean") out[f.key] = v;
        else if (v === "true" || v === "false") out[f.key] = v === "true";
        break;
      }
      case "date": {
        if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) out[f.key] = v;
        break;
      }
    }
  }
  for (const f of def.fields) {
    if (f.showIf && out[f.key] !== undefined && !f.showIf(out)) delete out[f.key];
  }
  return out;
}

/** Valeurs complètes : saisies + défauts des champs actifs non renseignés. */
/**
 * Valeurs par défaut du formulaire, à l'ouverture. Sans elles, `values` est vide
 * et un `showIf` qui interroge un champ à défaut (« Nature = plus-value ») est
 * faux : les champs qu'il commande restent invisibles alors que le calcul, lui,
 * part bien sur ce défaut. Le CGP ne voit jamais l'option, et le sélecteur
 * n'affiche aucun choix actif.
 *
 * Tous les champs, y compris ceux qu'un `showIf` masque : un défaut de champ
 * masqué ne se voit pas et `activeFields` continue de faire le tri.
 */
export function defaultValues(def: SimulateurDef): CalcValues {
  const out: CalcValues = {};
  for (const f of def.fields) {
    if (f.default !== undefined) out[f.key] = f.default;
  }
  return out;
}

/**
 * Rien de ce qui est à l'écran n'a été posé par quelqu'un : tous les champs
 * actifs portent encore leur valeur type (les simulateurs calculent dès leur
 * ouverture).
 *
 * Se juge par ÉCART au défaut, comme les pastilles de rubrique de l'onglet
 * Frais — pas sur « non nul », sans quoi un écran auquel personne n'a touché se
 * déclarerait rempli. Un champ VIDÉ à la main n'affirme rien de plus qu'un
 * défaut : il ne compte pas comme une saisie, alors même que le calcul retombe
 * sur la valeur type.
 *
 * Sert au document : une simulation exportée sans qu'une valeur ait été saisie
 * doit le dire, au lieu de présenter des chiffres à l'euro près sur un dossier
 * qui n'existe pas.
 */
export function estDossierType(def: SimulateurDef, values: CalcValues): boolean {
  // Champs actifs résolus sur les valeurs COMPLÉTÉES (un `showIf` interrogeant
  // un champ à défaut serait faux sur la saisie brute), écart mesuré sur les
  // valeurs BRUTES (complétées, tout vaudrait son défaut et la réponse serait
  // toujours « oui »).
  return activeFields(def, withDefaults(def, values)).every((f) => {
    const v = values[f.key];
    if (v === undefined || v === "") return true;
    return v === f.default;
  });
}

export function withDefaults(def: SimulateurDef, values: CalcValues): CalcValues {
  const out: CalcValues = { ...values };
  for (const f of activeFields(def, values)) {
    if ((out[f.key] === undefined || out[f.key] === "") && f.default !== undefined) {
      out[f.key] = f.default;
    }
  }
  return out;
}
