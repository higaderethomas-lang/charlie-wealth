// ─── Agrégation look-through (transparence portefeuille) ──────────────────────
// Logique pure (testable) de l'API /api/portfolio/lookthrough : exposition
// agrégée équipondérée + détection de doublons. Les poids en entrée sont des
// fractions (0-1) ; la sortie est en % (0-100).

// `key` (optionnel) = identité d'agrégation stable inter-sources (ex. code ISO
// pays) : deux libellés différents d'une même entité (« Germany »/« Allemagne »,
// tous deux code `DE`) fusionnent en une seule ligne au lieu d'être double-comptés.
// Absent → on agrège par `label` (rétrocompatible).
export type ExpoRow = { isin: string; label: string; weight: number; key?: string };
export type Expo = { label: string; weight: number };

/**
 * Le reliquat, partout le même mot. Il désigne DEUX choses qui doivent finir dans
 * la même part : ce que la source classe elle-même « Other / Autre », et la traîne
 * que `topSlices` tronque. Deux libellés différents pour un reliquat donnent deux
 * parts grises dans la même légende, et le lecteur croit à deux catégories.
 */
export const OTHER_LABEL = "Autres";

/** Libellé canonique d'une clé = le plus fréquent dans le panier (tie-break alpha). */
function pickLabel(votes: Map<string, number>): string {
  return Array.from(votes.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
}

// Lignes génériques / non identifiables → exclues de la détection de doublons.
const GENERIC_POSITIONS = new Set([
  "autre", "autres", "other", "others", "cash", "liquidités", "liquidites",
  "divers", "n/a", "na", "non communiqué", "non communique", "-",
]);

// ─── Canonicalisation des secteurs ────────────────────────────────────────────
// La base mélange 3 taxonomies de secteurs : Morningstar (« Technology »), GICS
// (« Information Technology ») et des traductions FR (« Technologie »). Sans
// canonicalisation, un panier multi-sources triple-compte le même secteur. On
// rabat les variantes dominantes (clé = nom en minuscules) sur un libellé FR
// unique. La longue traîne GICS fine (« Aerospace & Defense »…) et les secteurs
// obligataires (« Treasury »…) passent tels quels (collisions rares à 1-4 fonds).
const SECTOR_CANON: Record<string, string> = {
  "technology": "Technologie", "information technology": "Technologie", "technologie": "Technologie",
  "financial services": "Services financiers", "financials": "Services financiers",
  "financial": "Services financiers", "services financiers": "Services financiers",
  "healthcare": "Santé", "health care": "Santé", "santé": "Santé",
  "consumer cyclical": "Consommation cyclique", "consumer discretionary": "Consommation cyclique",
  "consumer, cyclical": "Consommation cyclique", "biens de consommation cycliques": "Consommation cyclique",
  "consumer defensive": "Consommation défensive", "consumer staples": "Consommation défensive",
  "consumer non-cyclical": "Consommation défensive", "consumer, non-cyclical": "Consommation défensive",
  "biens de consommation non cycliques": "Consommation défensive",
  "industrials": "Industrie", "industrial": "Industrie", "industrie": "Industrie",
  "basic materials": "Matériaux", "materials": "Matériaux", "matières premières": "Matériaux",
  "communication services": "Communication", "communication": "Communication",
  "communications": "Communication", "télécommunication": "Communication",
  "telecommunications": "Communication", "telecommunication services": "Communication",
  "energy": "Énergie", "énergie": "Énergie",
  "utilities": "Services aux collectivités",
  "real estate": "Immobilier", "immobilier": "Immobilier", "reits": "Immobilier",
  // 🛑 DEUX POUBELLES, DONT UNE EN ANGLAIS. La base porte « Autre » (481 lignes)
  // ET « Other » (28) ; ni l'une ni l'autre n'était canonicalisée, et `topSlices`
  // ajoute par-dessus son propre reliquat « Autres ». Un camembert affichait donc
  // « Other 20 % » entre Technologie et Santé, plus un « Autres 16,6 % » — deux
  // reliquats, dont un non traduit, présentés comme deux secteurs. Ils se rabattent
  // maintenant sur le MÊME libellé que le reliquat de troncature, qui les absorbe.
  "other": OTHER_LABEL, "others": OTHER_LABEL, "autre": OTHER_LABEL, "autres": OTHER_LABEL,
  "n/a": OTHER_LABEL, "na": OTHER_LABEL, "non classé": OTHER_LABEL, "unclassified": OTHER_LABEL,
  "not classified": OTHER_LABEL, "non communiqué": OTHER_LABEL,
};
// Junk évident à NE PAS afficher comme secteur (artefacts d'enrichers).
const ISIN_LIKE = /^[A-Z]{2}[A-Z0-9]{9}\d$/;
const SECTOR_JUNK = new Set(["unknown", "fx", "volatilité sur 1 an (en eur)"]);

/** Libellé de secteur canonique (FR) ; null si junk (ISIN collé, artefact) à écarter. */
export function canonicalSector(name: string | null): string | null {
  if (!name) return null;
  const t = name.trim();
  if (!t || ISIN_LIKE.test(t)) return null;
  const low = t.toLowerCase();
  if (SECTOR_JUNK.has(low)) return null;
  return SECTOR_CANON[low] ?? t;
}

// ─── Traduction des libellés géographiques ────────────────────────────────────
// La ventilation géo de Morningstar arrive en anglais et mélange deux niveaux :
// des super-régions (« Greater Europe », « Americas ») et des pays (« Italy »).
// On rabat tout sur un libellé FR pour l'affichage. La clé d'agrégation reste le
// code pays (dans fetchGeoRows), donc traduire le libellé ne double-compte rien.
const GEO_LABEL_FR: Record<string, string> = {
  // Super-régions et grandes régions Morningstar
  "americas": "Amériques",
  "greater europe": "Europe",
  "greater asia": "Asie",
  "north america": "Amérique du Nord",
  "latin america": "Amérique latine",
  "central & latin america": "Amérique latine",
  // Morningstar émet les deux ordres de mots (« Europe Developed » ET
  // « Developed Asia ») selon la région : on mappe les deux pour tout couvrir.
  "europe developed": "Europe développée",
  "developed europe": "Europe développée",
  "europe emerging": "Europe émergente",
  "emerging europe": "Europe émergente",
  "africa/middle east": "Afrique / Moyen-Orient",
  "middle east": "Moyen-Orient",
  "africa": "Afrique",
  "asia developed": "Asie développée",
  "developed asia": "Asie développée",
  "asia emerging": "Asie émergente",
  "emerging asia": "Asie émergente",
  // Australasia (Morningstar) = Australie + Nouvelle-Zélande. « Australasie »
  // est exact mais obscur sur un document client : « Océanie » se comprend seul.
  "australasia": "Océanie",
  "eurozone": "Zone euro",
  "developed markets": "Marchés développés",
  "emerging markets": "Marchés émergents",
  // Les six libellés ci-dessous comblent les trous de la table. Mesuré sur
  // `investissement_fund_geos` : sans eux, 96,9 % des lignes sont traduites, et le repli rend le
  // libellé SOURCE tel quel — donc de l'anglais, en clair, dans une ventilation française.
  // « Europe - ex Euro » pèse à lui seul 1 388 lignes, plus que tous les autres trous
  // réunis. Les tirets et l'ordre des mots viennent de la source : on mappe la forme
  // exacte qu'elle émet, pas celle qu'on aurait écrite.
  "europe - ex euro": "Europe hors zone euro",
  "europe ex euro": "Europe hors zone euro",
  "world": "Monde",
  "world ex-europe": "Monde hors Europe",
  "world ex europe": "Monde hors Europe",
  // Troisième orthographe de la Corée du Sud émise par les sources, après
  // « South Korea » et « Korea ».
  "korea (south)": "Corée du Sud",
  "pakistan": "Pakistan",
  // Pas une zone : la poche de liquidités d'un fonds. Elle apparaît telle quelle dans la
  // ventilation géographique et se lisait « Cash ».
  "cash": "Liquidités",
  // Pays
  "united states": "États-Unis", "usa": "États-Unis", "us": "États-Unis",
  "united kingdom": "Royaume-Uni", "uk": "Royaume-Uni", "great britain": "Royaume-Uni",
  "italy": "Italie", "germany": "Allemagne", "france": "France", "spain": "Espagne",
  "switzerland": "Suisse", "netherlands": "Pays-Bas", "belgium": "Belgique",
  "sweden": "Suède", "denmark": "Danemark", "norway": "Norvège", "finland": "Finlande",
  "ireland": "Irlande", "portugal": "Portugal", "austria": "Autriche",
  "luxembourg": "Luxembourg", "greece": "Grèce", "poland": "Pologne",
  "czech republic": "Tchéquie", "hungary": "Hongrie", "russia": "Russie",
  "turkey": "Turquie", "israel": "Israël",
  "japan": "Japon", "china": "Chine", "hong kong": "Hong Kong",
  "south korea": "Corée du Sud", "korea": "Corée du Sud", "taiwan": "Taïwan",
  "india": "Inde", "singapore": "Singapour", "indonesia": "Indonésie",
  "thailand": "Thaïlande", "malaysia": "Malaisie", "philippines": "Philippines",
  "vietnam": "Viêt Nam", "saudi arabia": "Arabie saoudite",
  "united arab emirates": "Émirats arabes unis", "qatar": "Qatar", "kuwait": "Koweït",
  "australia": "Australie", "new zealand": "Nouvelle-Zélande",
  "canada": "Canada", "mexico": "Mexique", "brazil": "Brésil",
  "argentina": "Argentine", "chile": "Chili", "colombia": "Colombie",
  "peru": "Pérou", "south africa": "Afrique du Sud", "egypt": "Égypte",
  // Reliquats
  "other": "Autres", "others": "Autres", "n/a": "Autres",
};

/** Libellé géographique en français (super-région ou pays) ; inchangé si inconnu. */
export function frGeoLabel(label: string | null): string {
  if (!label) return OTHER_LABEL;
  const t = label.trim();
  return GEO_LABEL_FR[t.toLowerCase()] ?? t;
}

// ─── Une seule granularité géographique par camembert ─────────────────────────
//
// 🛑 LA SOURCE MÉLANGE TROIS NIVEAUX, ET UN PORTEFEUILLE LES AGRÉGEAIT TELS QUELS.
// Morningstar ventile un fonds à UN seul niveau, mais pas le même d'un fonds à
// l'autre : mesuré sur `investissement_fund_geos`, 2 460 fonds ne
// portent que des super-régions (« Americas », « Greater Europe »), 8 301 des
// grandes régions (« Europe Developed », « North America »), 977 des pays seuls.
// Agréger le tout donnait la légende qu'un CGP ne peut pas lire : « États-Unis
// 46,8 % » ET « Amériques 3,8 % », « Europe développée 31,3 % » ET « Europe 12 % ».
// Un pays et la région qui le contient, côte à côte, comme s'ils s'excluaient.
//
// La correction est de choisir UN niveau pour tout le camembert : le plus fin que
// TOUTES les lignes du portefeuille savent exprimer. Trois lignes ne sont d'aucun
// niveau — « Monde », « Liquidités », « Autres » ne se rabattent sur rien et ne se
// subdivisent pas — elles ne pèsent donc pas dans ce choix et traversent tel quel.

/** Où une zone se range à chacun des trois niveaux (`null` = ce niveau lui manque). */
type GeoChain = { pays: string | null; region: string | null; continent: string };

const AME = "Afrique / Moyen-Orient";
/** Zone non localisable : présente à l'identique aux trois niveaux. */
const partout = (l: string): GeoChain => ({ pays: l, region: l, continent: l });
const region = (r: string, c: string): GeoChain => ({ pays: null, region: r, continent: c });
const pays = (p: string, r: string, c: string): GeoChain => ({ pays: p, region: r, continent: c });

// Clé = libellé FR canonique (sortie de `frGeoLabel`), pour n'avoir qu'une seule
// table à tenir quelle que soit la langue et l'orthographe de la source. Le code
// pays de la base ne peut pas servir de clé : « Australasia » et « Australia »
// y portent tous deux `AU`, « World » et « World ex-Europe » tous deux `WD`.
const GEO_TREE: Record<string, GeoChain> = {
  // Super-régions Morningstar : un continent, rien de plus fin.
  "Amériques": { pays: null, region: null, continent: "Amériques" },
  "Europe": { pays: null, region: null, continent: "Europe" },
  "Asie": { pays: null, region: null, continent: "Asie-Pacifique" },
  // Grandes régions.
  "Amérique du Nord": region("Amérique du Nord", "Amériques"),
  "Amérique latine": region("Amérique latine", "Amériques"),
  "Europe développée": region("Europe développée", "Europe"),
  "Europe émergente": region("Europe émergente", "Europe"),
  "Zone euro": region("Europe développée", "Europe"),
  "Europe hors zone euro": region("Europe développée", "Europe"),
  "Asie développée": region("Asie développée", "Asie-Pacifique"),
  "Asie émergente": region("Asie émergente", "Asie-Pacifique"),
  "Océanie": region("Océanie", "Asie-Pacifique"),
  "Afrique / Moyen-Orient": region(AME, AME),
  "Moyen-Orient": region(AME, AME),
  "Afrique": region(AME, AME),
  // Amérique du Nord.
  "États-Unis": pays("États-Unis", "Amérique du Nord", "Amériques"),
  "Canada": pays("Canada", "Amérique du Nord", "Amériques"),
  // Amérique latine.
  "Mexique": pays("Mexique", "Amérique latine", "Amériques"),
  "Brésil": pays("Brésil", "Amérique latine", "Amériques"),
  "Argentine": pays("Argentine", "Amérique latine", "Amériques"),
  "Chili": pays("Chili", "Amérique latine", "Amériques"),
  "Colombie": pays("Colombie", "Amérique latine", "Amériques"),
  "Pérou": pays("Pérou", "Amérique latine", "Amériques"),
  // Europe développée.
  "Royaume-Uni": pays("Royaume-Uni", "Europe développée", "Europe"),
  "France": pays("France", "Europe développée", "Europe"),
  "Allemagne": pays("Allemagne", "Europe développée", "Europe"),
  "Italie": pays("Italie", "Europe développée", "Europe"),
  "Espagne": pays("Espagne", "Europe développée", "Europe"),
  "Pays-Bas": pays("Pays-Bas", "Europe développée", "Europe"),
  "Belgique": pays("Belgique", "Europe développée", "Europe"),
  "Suisse": pays("Suisse", "Europe développée", "Europe"),
  "Suède": pays("Suède", "Europe développée", "Europe"),
  "Danemark": pays("Danemark", "Europe développée", "Europe"),
  "Norvège": pays("Norvège", "Europe développée", "Europe"),
  "Finlande": pays("Finlande", "Europe développée", "Europe"),
  "Irlande": pays("Irlande", "Europe développée", "Europe"),
  "Portugal": pays("Portugal", "Europe développée", "Europe"),
  "Autriche": pays("Autriche", "Europe développée", "Europe"),
  "Luxembourg": pays("Luxembourg", "Europe développée", "Europe"),
  // Europe émergente (classement Morningstar : la Grèce y figure).
  "Grèce": pays("Grèce", "Europe émergente", "Europe"),
  "Pologne": pays("Pologne", "Europe émergente", "Europe"),
  "Tchéquie": pays("Tchéquie", "Europe émergente", "Europe"),
  "Hongrie": pays("Hongrie", "Europe émergente", "Europe"),
  "Russie": pays("Russie", "Europe émergente", "Europe"),
  "Turquie": pays("Turquie", "Europe émergente", "Europe"),
  // Asie-Pacifique.
  "Japon": pays("Japon", "Japon", "Asie-Pacifique"),
  "Hong Kong": pays("Hong Kong", "Asie développée", "Asie-Pacifique"),
  "Singapour": pays("Singapour", "Asie développée", "Asie-Pacifique"),
  "Chine": pays("Chine", "Asie émergente", "Asie-Pacifique"),
  "Corée du Sud": pays("Corée du Sud", "Asie émergente", "Asie-Pacifique"),
  "Taïwan": pays("Taïwan", "Asie émergente", "Asie-Pacifique"),
  "Inde": pays("Inde", "Asie émergente", "Asie-Pacifique"),
  "Indonésie": pays("Indonésie", "Asie émergente", "Asie-Pacifique"),
  "Thaïlande": pays("Thaïlande", "Asie émergente", "Asie-Pacifique"),
  "Malaisie": pays("Malaisie", "Asie émergente", "Asie-Pacifique"),
  "Philippines": pays("Philippines", "Asie émergente", "Asie-Pacifique"),
  "Viêt Nam": pays("Viêt Nam", "Asie émergente", "Asie-Pacifique"),
  "Pakistan": pays("Pakistan", "Asie émergente", "Asie-Pacifique"),
  "Australie": pays("Australie", "Océanie", "Asie-Pacifique"),
  "Nouvelle-Zélande": pays("Nouvelle-Zélande", "Océanie", "Asie-Pacifique"),
  // Afrique / Moyen-Orient.
  "Israël": pays("Israël", AME, AME),
  "Arabie saoudite": pays("Arabie saoudite", AME, AME),
  "Émirats arabes unis": pays("Émirats arabes unis", AME, AME),
  "Qatar": pays("Qatar", AME, AME),
  "Koweït": pays("Koweït", AME, AME),
  "Afrique du Sud": pays("Afrique du Sud", AME, AME),
  "Égypte": pays("Égypte", AME, AME),
  // Non localisables : ni descendables, ni remontables.
  "Monde": partout("Monde"),
  "Monde hors Europe": partout("Monde"),
  "Marchés développés": partout("Monde"),
  "Marchés émergents": partout("Monde"),
  "Liquidités": partout("Liquidités"),
  [OTHER_LABEL]: partout(OTHER_LABEL),
};

/** Où se range une zone (libellé source, quelle que soit sa langue) dans l'arbre. */
function geoChain(label: string | null): GeoChain {
  return GEO_TREE[frGeoLabel(label)] ?? partout(OTHER_LABEL);
}

/**
 * Ramène toutes les lignes géo d'un panier à UNE seule granularité : la plus fine
 * que chacune sait exprimer. La clé d'agrégation devient le libellé retenu — c'est
 * elle qui fait fusionner « United States » et « North America » quand le panier
 * redescend au continent, là où le code pays de la base les gardait séparés.
 */
export function unifyGeoRows(rows: ExpoRow[]): ExpoRow[] {
  const chains = rows.map((r) => geoChain(r.label));
  // Seules les lignes qui PORTENT quelque chose décident du niveau : une part nulle
  // ne doit pas rabattre tout le camembert au continent.
  const parlantes = chains.filter((c, i) => Number.isFinite(rows[i].weight) && rows[i].weight > 0);
  const niveau: keyof GeoChain = parlantes.every((c) => c.pays)
    ? "pays"
    : parlantes.every((c) => c.region)
      ? "region"
      : "continent";
  return rows.map((r, i) => {
    const c = chains[i];
    const label = c[niveau] ?? c.continent;
    return { ...r, key: label, label };
  });
}

/**
 * Exposition agrégée PONDÉRÉE par les poids du portefeuille (pas équipondérée) :
 * contribution d'une ligne = poids du fonds × poids interne de la ligne. On
 * normalise sur les seuls fonds qui PORTENT la ventilation (somme de leurs poids),
 * afin que le total reste ~100 % sans révéler les fonds sans donnée. `fundWeights`
 * est en fraction de portefeuille (0-1) ; `weight` des lignes en fraction (0-1).
 * Sortie en % (0-100), triée décroissante, top `limit`.
 */
export function weightedExposure(
  rows: ExpoRow[],
  fundWeights: Record<string, number>,
  limit = 10,
): Expo[] {
  const acc = new Map<string, number>();
  const labelVotes = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (!r.label || !Number.isFinite(r.weight)) continue;
    const fw = fundWeights[r.isin] ?? 0;
    if (fw <= 0) continue;
    const key = r.key || r.label;
    acc.set(key, (acc.get(key) ?? 0) + fw * r.weight);
    const votes = labelVotes.get(key) ?? new Map<string, number>();
    votes.set(r.label, (votes.get(r.label) ?? 0) + 1);
    labelVotes.set(key, votes);
  }
  // 🛑 LE DIVISEUR EST CE QUI EST VENTILÉ, PAS LE POIDS DES FONDS QUI VENTILENT.
  // Il valait la somme des poids des fonds porteurs, ce qui suppose que chacun
  // ventile 100 % de son encours. Faux : la géo de `IE0002XZSHO1` s'arrête à
  // 78,5 %, et 1 139 fonds de la base ne somment même pas à 0,25. Les parts
  // affichées tombaient alors à 89,2 % sur un anneau FERMÉ, qui affirme donc
  // décrire un tout. Rapportées à ce qui est réellement ventilé, elles somment à
  // 100 % et l'anneau ne ment plus. Ce que la ventilation ne couvre pas ne se
  // dit pas ici : c'est le SEUIL de couverture qui décide de montrer ou de
  // masquer le graphe (cf. PortfolioExposure), conformément à design.md §7 qui
  // interdit d'exposer la couverture des données en interface.
  let ventile = 0;
  for (const sum of acc.values()) ventile += sum;
  if (ventile <= 0) return [];
  return Array.from(acc.entries())
    .map(([key, sum]) => ({ label: pickLabel(labelVotes.get(key)!), weight: Math.round((sum / ventile) * 1000) / 10 }))
    .filter((x) => x.weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, limit);
}

/**
 * Tronque une exposition (déjà triée décroissante, poids en %) aux `n` premières
 * parts et regroupe le reliquat en « Autres » : un camembert reste lisible à
 * ≤ 6 parts, et le total continue de refléter ~100 % de la ventilation.
 */
export function topSlices(expo: Expo[], n = 5, otherLabel = OTHER_LABEL): Expo[] {
  // 🛑 Le reliquat de la SOURCE rejoint celui de la troncature. La ventilation
  // porte déjà ses propres « Autres » (« Other », « Autre », « n/a », rabattus par
  // `canonicalSector`) : les laisser concourir avec les vrais postes donnait deux
  // parts du même nom dans la même légende, et le premier reliquat pouvait même
  // occuper une des cinq places réservées aux secteurs qui, eux, disent quelque
  // chose. Le reliquat sort donc du classement, absorbe la traîne, et se pose en
  // dernier — c'est sa place, il ne se compare pas aux autres.
  const reliquat = expo.filter((e) => e.label === otherLabel).reduce((s, e) => s + e.weight, 0);
  const nommes = expo.filter((e) => e.label !== otherLabel);
  const rest = Math.round((reliquat + nommes.slice(n).reduce((s, e) => s + e.weight, 0)) * 10) / 10;
  const top = nommes.slice(0, n);
  return rest > 0 ? [...top, { label: otherLabel, weight: rest }] : top;
}

type HoldingRow = { isin: string; position_name: string | null; ticker: string | null; weight: number | null };
type Overlap = {
  name: string; ticker: string | null; count: number;
  funds: { isin: string; weight: number }[]; max_weight: number;
};

/** Clé d'identité d'une ligne : ticker si présent, sinon nom normalisé. */
export function holdingKey(name: string, ticker: string | null): string {
  if (ticker) return ticker.toUpperCase();
  return name.toLowerCase().replace(/[.,]/g, "").replace(/\s+/g, " ").trim();
}

/** Lignes détenues par ≥ 2 fonds (double-emploi), triées par nb de fonds puis poids. */
export function findOverlaps(holdings: HoldingRow[], limit = 20): Overlap[] {
  const byKey = new Map<string, { name: string; ticker: string | null; funds: Map<string, number> }>();
  for (const h of holdings) {
    const name = (h.position_name ?? "").trim();
    if (!name || GENERIC_POSITIONS.has(name.toLowerCase())) continue;
    const ticker = h.ticker ? String(h.ticker).toUpperCase() : null;
    const key = holdingKey(name, ticker);
    if (!byKey.has(key)) byKey.set(key, { name, ticker, funds: new Map() });
    byKey.get(key)!.funds.set(h.isin, Number(h.weight) || 0);
  }
  return Array.from(byKey.values())
    .filter((p) => p.funds.size >= 2)
    .map((p) => ({
      name: p.name,
      ticker: p.ticker,
      count: p.funds.size,
      funds: Array.from(p.funds.entries()).map(([isin, weight]) => ({
        isin, weight: Math.round(weight * 1000) / 10,
      })),
      max_weight: Math.round(Math.max(...p.funds.values()) * 1000) / 10,
    }))
    .sort((a, b) => b.count - a.count || b.max_weight - a.max_weight)
    .slice(0, limit);
}
