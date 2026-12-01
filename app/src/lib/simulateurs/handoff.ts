// Passerelles vers les simulateurs : transporter le contexte déjà saisi, jamais
// le refaire taper. Un lien depuis le portefeuille, l'analyse ou les frais doit
// ouvrir le simulateur DÉJÀ RENSEIGNÉ des chiffres de la page d'origine ; il ne
// reste qu'à lancer le calcul.
//
// Trois sources de pré-remplissage, par ordre de préséance croissante :
//   1. profil client (contexte de fond, stocké localement),
//   2. lien entrant (chiffres explicites de la page d'origine),
//   3. demande en langage naturel (ce que le CGP vient d'écrire).
// Tout passe par `coerceValues` : une valeur hors bornes ou hors enum n'atteint
// jamais le formulaire, quelle que soit son origine.

import { SIMULATEUR_BY_ID } from "./registry";
import type { CalcResult, CalcValues, SimulateurDef, FieldSemantic } from "./types";
import { coerceValues, eur } from "./types";
import type { SimContext } from "./context";
import type { RichClientProfile } from "@/lib/clientProfile";

// ─── Provenance ──────────────────────────────────────────────────────────────
// Affichée en tête du formulaire : le CGP doit savoir d'où sortent les chiffres
// qu'il n'a pas tapés, et qu'il peut tous les corriger.

export type HandoffSource =
  | "portefeuille" | "analyse" | "frais" | "profil" | "demande" | "simulations";

export const HANDOFF_LABELS: Record<HandoffSource, string> = {
  portefeuille: "Valeurs reprises du portefeuille construit",
  analyse: "Valeurs reprises du portefeuille analysé",
  frais: "Valeurs reprises de la simulation de frais",
  profil: "Valeurs reprises du profil client",
  demande: "Valeurs reprises de votre demande",
  simulations: "Valeurs reprises de vos simulations précédentes",
};

function isHandoffSource(v: string | null): v is HandoffSource {
  // « demande » comprise : la phrase écrite sur la landing arrive elle aussi par
  // un lien entrant, et le formulaire doit annoncer d'où sortent ses chiffres.
  // « simulations » : le fil conducteur (./context), qui n'arrive par aucun lien
  // mais dont les chiffres doivent s'annoncer de la même façon.
  return v === "portefeuille" || v === "analyse" || v === "frais" ||
    v === "profil" || v === "demande" || v === "simulations";
}

// ─── Construction d'un lien entrant ──────────────────────────────────────────

/**
 * Lien vers un simulateur pré-rempli : `/simulateurs?sim=<id>&<champ>=<valeur>`.
 * Les valeurs sont validées contre les champs du simulateur AVANT sérialisation
 * (une valeur aberrante est omise, pas transportée), et les nombres arrondis
 * pour garder une URL lisible.
 */
export function simHref(
  simId: string,
  values: CalcValues = {},
  from?: HandoffSource,
): string {
  const def = SIMULATEUR_BY_ID[simId];
  if (!def) return "/simulateurs";

  const clean = coerceValues(def, values as Record<string, unknown>);
  const params = new URLSearchParams({ sim: simId });
  for (const [key, v] of Object.entries(clean)) {
    if (v === undefined) continue;
    params.set(key, typeof v === "number" ? String(round2(v)) : String(v));
  }
  if (from) params.set("from", from);
  return `/simulateurs?${params.toString()}`;
}

/** Deux décimales au plus : un rendement garde sa précision, pas un capital. */
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Grandeurs métier connues d'une page d'origine, indépendamment des simulateurs. */
export type SemanticValues = Partial<Record<FieldSemantic, number | string | boolean | undefined>>;

/**
 * Lien vers un simulateur rempli à partir de GRANDEURS métier : chaque valeur
 * atterrit dans le champ qui porte cette sémantique, quel que soit son nom dans
 * le simulateur visé (« Durée » ici, « Horizon » là), et les grandeurs que la
 * cible n'expose pas sont simplement ignorées.
 *
 * C'est la forme à utiliser depuis une page de l'app : elle décrit ce qu'elle
 * sait du client, pas la mécanique du simulateur d'en face.
 */
export function simHrefFor(
  simId: string,
  semantics: SemanticValues,
  from?: HandoffSource,
): string {
  const def = SIMULATEUR_BY_ID[simId];
  if (!def) return "/simulateurs";
  const values = valuesFromSemantics(simId, semantics);
  // Ce que la cible ne sait pas porter voyage à part, pour être DIT à l'arrivée
  // au lieu de disparaître (cf. `grandeursIgnorees`).
  const href = simHref(simId, values, from);
  const omis = grandeursIgnorees(simId, semantics, values);
  if (omis.length === 0) return href;
  return `${href}&omis=${encodeURIComponent(omis.map((o) => `${o.semantic}~${o.valeur}`).join(","))}`;
}

/**
 * Grandeurs métier → valeurs des champs d'un simulateur donné.
 *
 * Le cœur de `simHrefFor`, extrait pour servir aussi À L'ÉCRAN : l'onglet
 * Simulateurs route parfois sans lien (repli lexical quand le modèle est absent,
 * ou choix d'un simulateur parmi les candidats proposés) et ouvrait alors un
 * formulaire VIDE devant un CGP qui venait d'écrire « 100 000 € à 10 ans de la
 * retraite ». Les chiffres d'une phrase se lisent sans modèle : les jeter parce
 * que le modèle est indisponible, c'est faire ressaisir ce qu'on a déjà compris.
 */
export function valuesFromSemantics(simId: string, semantics: SemanticValues): CalcValues {
  const def = SIMULATEUR_BY_ID[simId];
  if (!def) return {};
  const values: CalcValues = {};
  for (const f of def.fields) {
    if (!f.semantic) continue;
    const v = semantics[f.semantic];
    if (v !== undefined) values[f.key] = v;
  }
  return values;
}

/** Nom courant d'une grandeur, pour la dire au CGP quand elle n'a pas servi. */
const SEMANTIC_LABELS: Record<FieldSemantic, string> = {
  capital_initial: "capital de départ",
  versement_mensuel: "versement mensuel",
  horizon_annees: "horizon",
  rendement_annuel_pct: "rendement annuel",
  frais_annuels_pct: "frais annuels",
  tmi_pct: "tranche marginale d'imposition",
  couple: "situation de couple",
  taux_credit_pct: "taux du crédit",
  duree_credit_annees: "durée du crédit",
  montant_emprunte: "montant emprunté",
  prix_acquisition_bien: "prix d'acquisition",
  revenu_imposable: "revenu imposable",
  enfants_a_charge: "enfants à charge",
  versement_per: "versement PER",
  valeur_bien_pp: "valeur en pleine propriété",
};

/**
 * Unité d'affichage d'une grandeur, déduite de son nom (pas de son champ).
 *
 * L'espace est une FINE INSÉCABLE (U+202F), comme dans les helpers de
 * `format.ts` — c'est la règle de `design.md` : « 41 % » ne doit pas se couper
 * en fin de ligne. Elle est écrite `\u202f` et non collée telle quelle : à
 * l'œil, U+202F et une espace ordinaire sont identiques, et un diff ne les
 * distingue pas. Écrite en clair, personne ne la « corrige » par mégarde.
 *
 * Sans danger pour le lien sortant (`&omis=tmi_pct~41 %`) : la valeur est
 * découpée sur `~` puis `trim()`, et cette espace-ci est au MILIEU de la chaîne.
 */
function uniteDe(s: FieldSemantic): string {
  if (s.endsWith("_pct")) return "\u202f%";
  if (s.endsWith("_annees")) return "\u202fans";
  if (
    s === "capital_initial" || s === "versement_mensuel" || s === "montant_emprunte" ||
    s === "prix_acquisition_bien" || s === "revenu_imposable" ||
    s === "valeur_bien_pp" || s === "versement_per"
  ) return "\u202f€";
  return "";
}

/**
 * Grandeurs lues dans la demande que le simulateur visé n'expose PAS.
 *
 * `simHrefFor` les laisse tomber en silence, ce qui est la bonne mécanique — un
 * simulateur ne peut pas porter un champ qu'il n'a pas — mais un silence est un
 * mensonge par omission quand la valeur perdue contredit celle qui reste :
 * « TMI 41 % » écrit dans la demande, et le PER qui chiffre sur un revenu par
 * défaut de 60 000 €, soit une tranche à 11 %. On rend donc la liste, à dire à
 * l'écran, pour que le CGP corrige au lieu de lire un chiffre faux.
 */
export function grandeursIgnorees(
  simId: string,
  semantics: SemanticValues,
  dejaRemplies: CalcValues = {},
): { semantic: FieldSemantic; label: string; valeur: string }[] {
  const def = SIMULATEUR_BY_ID[simId];
  if (!def) return [];
  const portees = new Set(def.fields.map((f) => f.semantic).filter(Boolean) as FieldSemantic[]);
  // Valeurs déjà à l'écran. Le pré-remplissage passe par DEUX chemins — les
  // sémantiques (`simHrefFor`) et le modèle, qui remplit des CLÉS de champ sans
  // sémantique déclarée. Sans ce filtre, le second faisait annoncer perdu ce que
  // le premier venait d'afficher : « capital de départ 5 000 € » sous un champ
  // « Versement PER envisagé » à 5 000 €.
  const affichees = new Set(
    Object.values(dejaRemplies)
      .filter((v) => typeof v === "number")
      .map((v) => Math.round((v as number) * 100) / 100),
  );
  return (Object.entries(semantics) as [FieldSemantic, unknown][])
    .filter(([s, v]) => {
      // Seuls les NOMBRES sont signalés : ce sont eux qui déplacent un résultat.
      // Un booléen ou un lien de parenté déduits d'une tournure (« 2 enfants »)
      // sont des inférences, pas des chiffres que le CGP a posés et perdus.
      if (typeof v !== "number" || !Number.isFinite(v)) return false;
      if (portees.has(s)) return false;
      return !affichees.has(Math.round(v * 100) / 100);
    })
    .map(([s, v]) => ({
      semantic: s,
      label: SEMANTIC_LABELS[s] ?? s,
      valeur: `${(v as number).toLocaleString("fr-FR")}${uniteDe(s)}`,
    }));
}

/**
 * Grandeurs omises relues d'un lien entrant (`&omis=tmi_pct~41 %`).
 *
 * Le libellé est reconstruit à partir du référentiel, jamais lu de l'URL : seule
 * la valeur voyage, et une clé inconnue est jetée. Rien de ce qui s'affiche à
 * l'écran ne vient donc du texte de l'adresse.
 */
function readOmis(raw: string | null): { semantic: FieldSemantic; label: string; valeur: string }[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((part) => {
      const [cle, ...reste] = part.split("~");
      const s = cle as FieldSemantic;
      const label = SEMANTIC_LABELS[s];
      const valeur = reste.join("~").trim();
      return label && valeur ? { semantic: s, label, valeur: valeur.slice(0, 24) } : null;
    })
    .filter((x): x is { semantic: FieldSemantic; label: string; valeur: string } => x !== null);
}

/** Lit un lien entrant (`?sim=…`) : simulateur visé, valeurs, provenance. */
export function readSimLink(
  search: string,
): {
  def: SimulateurDef;
  values: CalcValues;
  from: HandoffSource | null;
  omis: { semantic: FieldSemantic; label: string; valeur: string }[];
} | null {
  const params = new URLSearchParams(search);
  const simId = params.get("sim");
  const def = simId ? SIMULATEUR_BY_ID[simId] : null;
  if (!def) return null;

  const raw: Record<string, unknown> = {};
  for (const f of def.fields) {
    const v = params.get(f.key);
    if (v !== null) raw[f.key] = v;
  }
  const fromRaw = params.get("from");
  return {
    def,
    values: coerceValues(def, raw),
    from: isHandoffSource(fromRaw) ? fromRaw : null,
    omis: readOmis(params.get("omis")),
  };
}

// ─── Sorties vers les autres onglets ─────────────────────────────────────────

export interface SortieLink {
  href: string;
  label: string;
}

/**
 * Retour des passerelles : là où un simulateur RENVOIE dans l'app, une fois le
 * chiffre obtenu. Le portefeuille, l'analyse et les frais ouvrent déjà vers un
 * simulateur pré-rempli ; sans ce sens inverse, le parcours se termine en
 * cul-de-sac sur le résultat.
 *
 * Dérivé de la sémantique déclarée, comme le reste du maillage — pas d'une liste
 * tenue à la main : un simulateur qui manipule un CAPITAL À PLACER
 * (`capital_initial`) ouvre sur les deux onglets qui savent quoi en faire, le
 * construire (Portefeuille) et le chiffrer (Frais). Les autres n'en proposent
 * aucune : « construire un portefeuille » au bout d'un calcul de crédit
 * n'aurait rien à reprendre.
 *
 * Le capital suit vers les DEUX onglets : `?montant=` pour les frais,
 * `?amount=&horizon=` pour le portefeuille (lus par le formulaire de profil).
 * Sans montant connu les liens restent nus — mieux vaut une passerelle sèche
 * qu'un pré-remplissage promis et absent.
 *
 * Le capital vient du champ saisi OU d'une grandeur DÉRIVÉE par le calcul
 * (`produced`) : le bilan patrimonial n'a aucun champ de capital, mais son
 * résultat en produit un (l'épargne mobilisable). Sans ça, la première étape du
 * parcours CGP — celle qui donne le montant à placer — était la seule à ne
 * renvoyer nulle part.
 */
export function sortiesFor(
  def: SimulateurDef,
  values: CalcValues,
  produced?: CalcResult["produced"],
): SortieLink[] {
  const champCapital = def.fields.find((f) => f.semantic === "capital_initial");
  const derive = Number(produced?.capital_initial);
  const deriveOk = Number.isFinite(derive) && derive > 0;
  if (!champCapital && !deriveOk) return [];

  const saisi = champCapital ? Number(values[champCapital.key]) : NaN;
  const capital = Number.isFinite(saisi) && saisi > 0 ? saisi : deriveOk ? derive : null;
  const montant = capital != null ? Math.round(capital) : null;

  // L'horizon suit quand il existe : la construction démarre alors avec le
  // montant ET la durée du projet déjà en place.
  const champHorizon = def.fields.find((f) => f.semantic === "horizon_annees");
  const horizonRaw = champHorizon ? Number(values[champHorizon.key]) : Number(produced?.horizon_annees);
  const horizon = Number.isFinite(horizonRaw) && horizonRaw >= 1 ? Math.round(horizonRaw) : null;

  const qs = new URLSearchParams();
  if (montant != null) qs.set("amount", String(montant));
  if (montant != null && horizon != null) qs.set("horizon", String(horizon));
  const q = qs.toString();

  return [
    {
      href: q ? `/portefeuille?${q}` : "/portefeuille",
      label: montant != null ? "Construire le portefeuille avec ces montants" : "Construire un portefeuille",
    },
    { href: montant != null ? `/frais?montant=${montant}` : "/frais", label: "Chiffrer les frais" },
  ];
}

// ─── Report entre simulateurs ────────────────────────────────────────────────

/**
 * Valeurs à reporter d'un simulateur vers un autre (« Aller plus loin ») : les
 * champs de même clé, plus ceux qui portent la même sémantique déclarée quand
 * les clés diffèrent (durée d'épargne = horizon du comparateur). Aucun report
 * par ressemblance de nom : sans sémantique commune, la valeur ne suit pas.
 *
 * La clé identique ne suffit pas quand les deux champs déclarent des grandeurs
 * DIFFÉRENTES : `duree` désigne un emprunt ici et un plan d'épargne là. Dans ce
 * cas la sémantique tranche contre la clé, et rien ne se reporte.
 *
 * `produced` ajoute ce que le CALCUL a dérivé (cf. `CalcResult.produced`) : le
 * simulateur d'impôt sur le revenu apporte ainsi la TMI du foyer à la plus-value
 * mobilière, qui la réclame sans que personne ne l'ait tapée. Le saisi l'emporte
 * toujours sur le dérivé.
 */
export function carryValues(
  from: SimulateurDef,
  to: SimulateurDef,
  values: CalcValues,
  produced?: CalcResult["produced"],
): CalcValues {
  const carried: Record<string, unknown> = {};

  const sourceByKey = new Map(from.fields.map((f) => [f.key, f]));
  const targetByKey = new Map(to.fields.map((f) => [f.key, f]));
  for (const [k, v] of Object.entries(values)) {
    const cible = targetByKey.get(k);
    if (!cible) continue;
    const source = sourceByKey.get(k);
    if (source?.semantic && cible.semantic && source.semantic !== cible.semantic) continue;
    carried[k] = v;
  }

  const bySemantic = new Map<FieldSemantic, unknown>();
  for (const f of from.fields) {
    if (f.semantic && values[f.key] !== undefined) bySemantic.set(f.semantic, values[f.key]);
  }

  // Ce que le calcul a PRODUIT complète ce que le CGP a saisi, sans jamais le
  // recouvrir : une valeur tapée fait foi sur une valeur dérivée.
  if (produced) {
    for (const [sem, v] of Object.entries(produced) as [FieldSemantic, unknown][]) {
      if (v !== undefined && !bySemantic.has(sem)) bySemantic.set(sem, v);
    }
  }

  for (const f of to.fields) {
    if (f.semantic && carried[f.key] === undefined) {
      const v = bySemantic.get(f.semantic);
      if (v !== undefined) carried[f.key] = v;
    }
  }

  return coerceValues(to, carried);
}

// ─── Report depuis le profil client ──────────────────────────────────────────

/** Ce que le profil client sait dire, par grandeur métier. */
function profileSemantics(p: RichClientProfile): Partial<Record<FieldSemantic, unknown>> {
  const out: Partial<Record<FieldSemantic, unknown>> = {};
  if (p.amount_eur != null) out.capital_initial = p.amount_eur;
  if (p.horizon_years != null) out.horizon_annees = p.horizon_years;
  if (p.tmi != null) out.tmi_pct = Number(p.tmi);
  return out;
}

/**
 * Pré-remplissage de fond : ce que le profil client déjà saisi permet de
 * renseigner dans un simulateur ouvert sans lien entrant. Ne concerne que les
 * champs porteurs d'une sémantique connue du profil.
 */
export function prefillFromProfile(def: SimulateurDef, profile: RichClientProfile): CalcValues {
  const known = profileSemantics(profile);
  const raw: Record<string, unknown> = {};
  for (const f of def.fields) {
    if (!f.semantic) continue;
    const v = known[f.semantic];
    if (v !== undefined) raw[f.key] = v;
  }
  return coerceValues(def, raw);
}

// ─── Étape suivante recommandée (le chemin logique du CGP) ───────────────────
// Après chaque calcul, UNE suite s'impose dans le déroulé naturel d'un dossier :
// on fait le bilan (où en est le client), on compare les enveloppes (où placer),
// on construit le portefeuille (quoi mettre dedans). Les autres passerelles
// (`sortiesFor`) restent disponibles en dessous ; celle-ci est mise en avant,
// avec sa RAISON — un lien sec ne se suit pas, une raison métier oui.

export interface RecommendedNext {
  /** Simulateur à ouvrir (pré-rempli par le fil conducteur)… */
  simId?: string;
  /** …ou page de l'app (portefeuille) avec les grandeurs en query. */
  href?: string;
  label: string;
  /** La raison métier, montrée au CGP — jamais un lien sec. */
  hint: string;
}

/** Lien vers l'atelier Portefeuille, chargé des grandeurs du fil conducteur. */
function construireHref(ctx: SimContext): string {
  const qs = new URLSearchParams();
  const capital = Number(ctx.semantics.capital_initial);
  const horizon = Number(ctx.semantics.horizon_annees);
  if (Number.isFinite(capital) && capital > 0) qs.set("amount", String(Math.round(capital)));
  if (Number.isFinite(horizon) && horizon >= 1) qs.set("horizon", String(Math.round(horizon)));
  const q = qs.toString();
  return q ? `/portefeuille?${q}` : "/portefeuille";
}

export function recommendedNext(defId: string, ctx: SimContext): RecommendedNext | null {
  const capital = Number(ctx.semantics.capital_initial);
  const capitalTxt = Number.isFinite(capital) && capital > 0 ? ` (${eur(Math.round(capital))})` : "";
  switch (defId) {
    case "bilan-patrimonial":
      return {
        simId: "comparateur-enveloppes",
        label: "Comparer les enveloppes",
        hint: `Où placer l'épargne mobilisable${capitalTxt}.`,
      };
    case "comparateur-enveloppes":
      return {
        href: construireHref(ctx),
        label: "Construire le portefeuille",
        hint: "Quoi mettre dans l'enveloppe choisie.",
      };
    case "av-rachat":
      return {
        simId: "comparateur-enveloppes",
        label: "Replacer le net perçu",
        hint: "Où replacer le net perçu.",
      };
    case "retraite-deficit":
      return {
        simId: "epargne-capitalisation",
        label: "Chiffrer l'effort d'épargne",
        hint: "L'effort d'épargne mensuel qui comble le déficit.",
      };
    case "epargne-capitalisation":
      return {
        href: construireHref(ctx),
        label: "Construire le portefeuille",
        hint: "L'allocation qui sert l'objectif d'épargne.",
      };
    default:
      return null;
  }
}
