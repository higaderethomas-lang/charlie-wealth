// Classement des catégories de fonds par règles de mots-clés, sans IA.
// Le vocabulaire de sortie est celui que la base et les filtres de recherche lisent déjà :
//  - classes d'actifs : ENUMS.asset_class de lib/screenerParams.ts (et db/schema.sql : 'diversifie',
//    'fonds_euros', 'obligation', 'crypto') ;
//  - zones : ENUMS.region (RPC get_top_performers, p_region = region_normalized) ;
//  - catégories normalisées : libellés stables du commentaire de category_normalized
//    (« Actions Zone Euro, Obligations EUR, Multi-Actifs Prudents »).
import type { FondsConverti } from "./conversion";

export const CLASSES_ACTIFS = Object.freeze({
  action: "action",
  obligation: "obligation",
  diversifie: "diversifie",
  monetaire: "monetaire",
  immobilier: "immobilier",
  matieresPremieres: "matieres_premieres",
  alternatif: "alternatif",
  fondsEuros: "fonds_euros",
} as const);

export const REGIONS = Object.freeze({
  monde: "world",
  europe: "europe",
  zoneEuro: "eurozone",
  usa: "usa",
  france: "france",
  emergents: "emerging",
  japon: "japan",
  asie: "asia",
  chine: "china",
  royaumeUni: "uk",
  allemagne: "germany",
  suisse: "switzerland",
  inde: "india",
  bresil: "brazil",
} as const);

export const CATEGORIES = Object.freeze({
  actionsMonde: "Actions Monde",
  actionsEurope: "Actions Europe",
  actionsZoneEuro: "Actions Zone Euro",
  actionsFrance: "Actions France",
  actionsUsa: "Actions USA",
  actionsEmergents: "Actions Émergentes",
  actionsAsie: "Actions Asie",
  actionsJapon: "Actions Japon",
  actionsSectorielles: "Actions Sectorielles",
  actions: "Actions",
  obligations: "Obligations",
  monetaire: "Monétaire",
  multiActifs: "Multi-Actifs",
  immobilier: "Immobilier",
  matieresPremieres: "Matières Premières",
  alternatif: "Alternatif",
  fondsEuros: "Fonds Euros",
} as const);

export type Classement = { asset_class_broad?: string; region_normalized?: string; category_normalized?: string };

/** Minuscules sans accents ni ponctuation, pour comparer des libellés. */
function normaliser(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9/+ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Ordre = priorité : la première règle qui correspond gagne.
const REGLES_REGION: Array<[RegExp, string]> = [
  [/\b(zone euro|euroland|eurozone|euro zone)\b|\bact\.? euro\b|\bactions? euro\b/, REGIONS.zoneEuro],
  // Avant la règle USA : « Amérique » seule y désigne les États-Unis.
  [/\bamerique latine\b|\blatam\b/, REGIONS.emergents],
  [/\b(etats unis|usa|us|amerique du nord|amerique nord|amerique)\b/, REGIONS.usa],
  [/\bjapon\b/, REGIONS.japon],
  [/\bchine\b/, REGIONS.chine],
  [/\binde\b/, REGIONS.inde],
  [/\bbresil\b/, REGIONS.bresil],
  [/\b(emergent|emergents|emergente|emergentes|emergence|pays emergents)\b/, REGIONS.emergents],
  [/\b(asie|pacifique|pacific)\b/, REGIONS.asie],
  [/\broyaume uni\b|\bgrande bretagne\b|\buk\b/, REGIONS.royaumeUni],
  [/\ballemagne\b/, REGIONS.allemagne],
  [/\bsuisse\b/, REGIONS.suisse],
  [/\bfrance\b|\bfrancaises?\b/, REGIONS.france],
  [/\beurope\b|\beuropeen/, REGIONS.europe],
  [/\b(monde|international|global|mondial|world)\b/, REGIONS.monde],
];

const CATEGORIE_ACTIONS_PAR_REGION: Record<string, string> = {
  [REGIONS.monde]: CATEGORIES.actionsMonde,
  [REGIONS.europe]: CATEGORIES.actionsEurope,
  [REGIONS.zoneEuro]: CATEGORIES.actionsZoneEuro,
  [REGIONS.france]: CATEGORIES.actionsFrance,
  [REGIONS.usa]: CATEGORIES.actionsUsa,
  [REGIONS.emergents]: CATEGORIES.actionsEmergents,
  [REGIONS.chine]: CATEGORIES.actionsEmergents,
  [REGIONS.inde]: CATEGORIES.actionsEmergents,
  [REGIONS.bresil]: CATEGORIES.actionsEmergents,
  [REGIONS.asie]: CATEGORIES.actionsAsie,
  [REGIONS.japon]: CATEGORIES.actionsJapon,
};

function regionDe(n: string): string | undefined {
  for (const [re, region] of REGLES_REGION) if (re.test(n)) return region;
  return undefined;
}

/**
 * Classe une catégorie CHARLIE (ex. « Act. Etats-Unis Ptes/Moy Cap ») dans le vocabulaire de la base.
 * Catégorie inconnue : `{}` (on ne devine pas).
 */
export function classerParRegles(categorie: string): Classement {
  const n = normaliser(categorie ?? "");
  if (!n) return {};

  if (/\bfonds euros?\b|\bfonds en euros\b/.test(n)) {
    return { asset_class_broad: CLASSES_ACTIFS.fondsEuros, category_normalized: CATEGORIES.fondsEuros };
  }
  if (/\bmonetaire/.test(n)) {
    return { asset_class_broad: CLASSES_ACTIFS.monetaire, category_normalized: CATEGORIES.monetaire };
  }
  if (/\b(immobilier|scpi|opci|pierre papier)\b|\bimmo\b/.test(n)) {
    return { asset_class_broad: CLASSES_ACTIFS.immobilier, category_normalized: CATEGORIES.immobilier };
  }
  if (/\b(matieres premieres|commodities|or et metaux|metaux precieux)\b/.test(n)) {
    return { asset_class_broad: CLASSES_ACTIFS.matieresPremieres, category_normalized: CATEGORIES.matieresPremieres };
  }
  if (/\b(diversifie|diversifiee|diversifies|multi actifs|multi asset|flexible|patrimonial|allocation|mixte)\b/.test(n)) {
    return { asset_class_broad: CLASSES_ACTIFS.diversifie, category_normalized: CATEGORIES.multiActifs };
  }
  if (/^oblig|\boblig\b|\bobligations?\b|\bobligataire/.test(n)) {
    const region = regionDe(n);
    return {
      asset_class_broad: CLASSES_ACTIFS.obligation,
      ...(region ? { region_normalized: region } : {}),
      category_normalized: CATEGORIES.obligations,
    };
  }
  if (/\b(alternatif|alternative|long short|performance absolue|market neutral|convertibles?)\b/.test(n)) {
    return { asset_class_broad: CLASSES_ACTIFS.alternatif, category_normalized: CATEGORIES.alternatif };
  }
  if (/^act\b|^act\.|\bactions?\b|\bequity\b/.test(n) || /^act /.test(n)) {
    const region = regionDe(n);
    const secteur = /\b(secteur|sectoriel|technologie|sante|energie|biotechnologie|financ|immobilier cote|environnement|luxe|infrastructures?)\b/.test(n);
    const categorie = secteur
      ? CATEGORIES.actionsSectorielles
      : region
        ? (CATEGORIE_ACTIONS_PAR_REGION[region] ?? CATEGORIES.actions)
        : CATEGORIES.actions;
    return {
      asset_class_broad: CLASSES_ACTIFS.action,
      ...(region ? { region_normalized: region } : {}),
      category_normalized: categorie,
    };
  }
  return {};
}

/** Type de produit CHARLIE → code de la base (universe : opcvm, etf, scpi...). Inconnu : texte en minuscules. */
export function normaliserTypeProduit(texte: string): string {
  const n = normaliser(texte);
  const table: Record<string, string> = {
    fonds: "opcvm",
    opcvm: "opcvm",
    "fonds ouvert": "opcvm",
    etf: "etf",
    tracker: "etf",
    scpi: "scpi",
    "fonds euros": "fonds_euros",
    "fonds en euros": "fonds_euros",
    "support en euro": "fonds_euros",
    "support en euros": "fonds_euros",
    "supports en euro": "fonds_euros",
    "supports en euros": "fonds_euros",
    fcpr: "fcpr",
    fcpi: "fcpi",
    fip: "fip",
    fpci: "fpci",
    fps: "fps",
    action: "action",
    actions: "action",
    crypto: "crypto",
    structure: "structuré",
    "produit structure": "structuré",
  };
  return table[n] ?? texte.trim().toLowerCase();
}

export type FondsDerive = FondsConverti & {
  asset_class?: string;
  asset_class_broad?: string;
  region_normalized?: string;
  category_normalized?: string;
  management_company_normalized?: string;
};

/**
 * Remplit les champs dérivés (classe, zone, catégorie normalisée, société normalisée) à partir de `category`
 * sans jamais écraser une valeur déjà présente. `asset_class` (classe fine, parfois un secteur) n'est pas
 * dérivée : aucun filtre ne la lit.
 */
export function deriverChamps(
  fonds: FondsConverti[],
  classement: (cat: string) => Classement = classerParRegles,
): FondsDerive[] {
  return fonds.map((f) => {
    const out: FondsDerive = { ...f };
    if (typeof out.product_type === "string") out.product_type = normaliserTypeProduit(out.product_type);
    // Un fonds euros l'est par son type, quelle que soit sa catégorie : sans cette
    // classe, le moteur d'allocation ne le trouve pas et redistribue sa part.
    if (out.product_type === "fonds_euros") {
      out.asset_class_broad ??= CLASSES_ACTIFS.fondsEuros;
      out.category_normalized ??= CATEGORIES.fondsEuros;
    }
    if (typeof f.category === "string" && f.category.trim() !== "") {
      const c = classement(f.category);
      if (out.asset_class_broad === undefined && c.asset_class_broad) out.asset_class_broad = c.asset_class_broad;
      if (out.region_normalized === undefined && c.region_normalized) out.region_normalized = c.region_normalized;
      if (out.category_normalized === undefined && c.category_normalized) out.category_normalized = c.category_normalized;
    }
    if (out.management_company_normalized === undefined && typeof f.management_company === "string" && f.management_company !== "") {
      out.management_company_normalized = f.management_company;
    }
    return out;
  });
}
