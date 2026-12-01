// Demande écrite du CGP → filtres du screener, SANS modèle.
//
// La recherche était le dernier onglet dont le langage naturel dépendait
// ENTIÈREMENT du modèle : quand `/api/parse` ne répond pas — quota IA atteint,
// rafale d'une même IP, garde anti-robot, panne, clé absente — les filtres
// restaient vides et la phrase entière partait en recherche PAR NOM. « Je
// voudrais un fonds actions européennes performant avec peu de frais » n'est le
// nom d'aucun fonds : l'écran affichait le repli approchant, c'est-à-dire des
// fonds sans rapport, sous un bandeau qui disait seulement « filtres
// intelligents indisponibles ». Le portefeuille et les simulateurs avaient déjà
// leur plancher déterministe (`portfolioBriefLexical`, `simulateurs/match`) ;
// celui-ci met la recherche à la même doctrine.
//
// Il ne REMPLACE pas le modèle : `parseQuery` ne s'en sert que si le modèle n'a
// rien rendu. Le chemin nominal est inchangé.
//
// Règle de conduite, commune aux trois lexiques : NE RIEN EXTRAIRE VAUT MIEUX
// QU'EXTRAIRE FAUX. Un filtre inventé retire des fonds sans que personne ne
// puisse le deviner — c'est pire qu'un filtre absent, qui se voit.

import type { ParsedFilters } from "./types";
import { ENUMS } from "./screenerParams";
import { readFundQuestion, triDeQuestion } from "./fundCriteria";

// ─── Préparation ──────────────────────────────────────────────────────────────

/** Minuscules, sans accent ; « % », « € » et la virgule décimale conservés. */
function prepare(text: string): string {
  return ` ${text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[   ]/g, " ")
    .replace(/[^a-z0-9€%,.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()} `;
}

/** Mot entier dans la phrase préparée. */
function mot(t: string, ...mots: string[]): boolean {
  return new RegExp(`\\b(?:${mots.join("|")})\\b`).test(t);
}

/** « 1,5 » → 1.5 */
function toNumber(raw: string): number {
  return Number(raw.replace(",", "."));
}

/**
 * Marqueur de négation dans ce qui précède immédiatement un mot.
 *
 * Un secteur ou une zone CITÉS ne sont pas des critères EXCLUS : « sans énergies
 * fossiles » et « des fonds énergie » nomment le même secteur pour l'inverse
 * exact. Repris de `portfolioBriefLexical`, où la même confusion coûtait cher.
 */
const NEGATION = /\b(?:sans|hors|exclure|exclus|exclues|exclusion|pas de|pas d|aucun|aucune|ni|eviter|proscrire|peu expose|peu exposes)\b[^.;]{0,28}$/;

// ─── Vocabulaires ─────────────────────────────────────────────────────────────
// Les valeurs émises appartiennent toutes à `ENUMS` (lib/screenerParams), le
// vocabulaire fermé que la route PostgREST accepte. Une valeur hors liste ne
// filtrerait rien ou, pire, ramènerait zéro résultat en silence.

/** Type de produit. « fonds » nu n'y est pas : il désigne le screener entier. */
const UNIVERS: [string, string[]][] = [
  ["etf", ["etf", "etfs", "tracker", "trackers", "indiciel cote", "indiciels cotes"]],
  ["scpi", ["scpi", "scpis", "pierre papier"]],
  ["structuré", ["structure", "structures", "produit structure", "produits structures", "autocall", "phoenix", "athena"]],
  ["fcpr", ["fcpr", "private equity", "capital investissement", "non cote"]],
  ["fcpi", ["fcpi"]],
  ["fip", ["fip"]],
  ["fonds_euros", ["fonds euros", "fonds euro", "fonds en euros", "fonds en euro"]],
  ["opcvm", ["opcvm", "sicav", "fcp"]],
];

/**
 * Ce que « fonds » désigne quand le mot est employé sans nommer d'univers
 * précis : les placements COLLECTIFS, c'est-à-dire le vocabulaire du screener
 * privé des titres vifs (`action`) et des cryptomonnaies (`crypto`).
 *
 * 🛑 À tenir aligné sur `screenerParams.ENUMS.universe` : une valeur absente
 * d'ici serait silencieusement exclue de toute demande écrite avec le mot
 * « fonds », sans que rien ne le signale.
 */
const UNIVERS_COLLECTIFS: readonly string[] = [
  "opcvm", "etf", "scpi", "fonds_euros", "fps", "structuré",
  "fcpr", "fcpi", "fip", "fpci",
];

/** Classe d'actif large. Volontairement sans « immobilier » quand SCPI est cité :
 *  l'univers le dit déjà, et cumuler les deux filtres n'ajoute aucune précision. */
const CLASSES: [string, string[]][] = [
  // « equity » est écarté : il n'arrive presque jamais seul, et « private equity »
  // en faisait une demande d'actions cotées.
  ["action", ["actions", "action", "small cap", "large cap", "mid cap"]],
  ["obligation", ["obligations", "obligation", "obligataire", "obligataires", "bond", "bonds", "credit euro", "high yield", "investment grade"]],
  ["monetaire", ["monetaire", "monetaires", "tresorerie", "liquidites", "cash"]],
  ["diversifie", ["diversifie", "diversifies", "multi actifs", "flexible", "flexibles", "patrimonial", "patrimoniaux", "allocation"]],
  ["immobilier", ["immobilier", "immobiliere", "opci", "sci"]],
  ["matieres_premieres", ["matieres premieres", "or", "metaux precieux", "commodities"]],
  ["alternatif", ["alternatif", "alternatifs", "performance absolue", "long short"]],
];

const ZONES: [string, string[]][] = [
  ["eurozone", ["zone euro", "zone euros"]],
  ["usa", ["etats unis", "usa", "us", "americain", "americaine", "americaines", "americains", "amerique du nord", "sp 500", "s p 500", "nasdaq"]],
  ["emerging", ["emergents", "emergentes", "emergent", "pays emergents"]],
  ["japan", ["japon", "japonais", "japonaise", "nikkei"]],
  ["china", ["chine", "chinois", "chinoise"]],
  ["india", ["inde", "indien", "indienne"]],
  ["brazil", ["bresil", "bresilien"]],
  ["uk", ["royaume uni", "britannique", "britanniques", "ftse"]],
  ["germany", ["allemagne", "allemand", "allemande", "dax"]],
  ["switzerland", ["suisse", "suisses"]],
  ["asia", ["asie", "asiatique", "asiatiques", "pacifique"]],
  ["france", ["france", "francais", "francaise", "francaises", "hexagone", "cac 40", "cac40"]],
  ["europe", ["europe", "europeen", "europeenne", "europeennes", "europeens", "stoxx"]],
  ["world", ["monde", "mondial", "mondiale", "mondiales", "international", "internationale", "msci world", "world"]],
];

const SECTEURS: [string, string[]][] = [
  ["Technologie", ["technologie", "technologies", "tech", "numerique", "informatique", "semi conducteurs", "intelligence artificielle"]],
  ["Santé", ["sante", "pharmaceutique", "pharma", "biotech", "biotechnologie", "medical"]],
  // « assurance » est absent : neuf fois sur dix il ouvre « assurance vie »,
  // c'est-à-dire une enveloppe, pas le secteur bancaire.
  ["Finance", ["finance", "financier", "financieres", "bancaire", "banques"]],
  ["Consommation", ["consommation", "luxe", "distribution", "agroalimentaire"]],
  ["Industrie", ["industrie", "industriel", "industrielle", "aeronautique", "defense"]],
  ["Énergie", ["energie", "energies", "petrole", "gaz", "petrolier"]],
  ["Immobilier", ["foncier", "foncieres", "reit", "reits"]],
  ["Environnement", ["environnement", "transition energetique", "ecologie", "climat", "eau", "renouvelable", "renouvelables"]],
  ["Communication", ["communication", "medias", "telecoms", "telecommunications"]],
  ["Matériaux", ["materiaux", "chimie", "mines", "minier"]],
  ["Infrastructure", ["infrastructure", "infrastructures"]],
  ["Services publics", ["services publics", "utilities"]],
];

const ENVELOPPES: [string, string[]][] = [
  ["PEA-PME", ["pea pme"]],
  ["PEA", ["pea"]],
  ["PER", ["per", "plan epargne retraite", "plan d epargne retraite"]],
  ["AV-LUX", ["luxembourgeois", "luxembourgeoise", "assurance vie luxembourgeoise"]],
  ["AV-FR", ["assurance vie", "assurances vie", "contrat d assurance vie"]],
  ["CTO", ["cto", "compte titres"]],
];

/** Premier vocabulaire dont un mot est cité SANS négation devant lui. */
function citesSansNegation(t: string, table: [string, string[]][]): string[] {
  const out: string[] = [];
  for (const [cle, mots] of table) {
    for (const m of t.matchAll(new RegExp(`\\b(?:${mots.join("|")})\\b`, "g"))) {
      if (NEGATION.test(t.slice(0, m.index ?? 0))) continue;
      out.push(cle);
      break;
    }
  }
  return out;
}

/** Vocabulaire cité PRÉCÉDÉ d'une négation (« sans pétrole », « hors US »). */
function citesAvecNegation(t: string, table: [string, string[]][]): string[] {
  const out: string[] = [];
  for (const [cle, mots] of table) {
    for (const m of t.matchAll(new RegExp(`\\b(?:${mots.join("|")})\\b`, "g"))) {
      if (!NEGATION.test(t.slice(0, m.index ?? 0))) continue;
      out.push(cle);
      break;
    }
  }
  return out;
}

// ─── Formules d'amorce ────────────────────────────────────────────────────────

/**
 * Ce que la phrase dit du BESOIN et non du produit : « je cherche », « montre-moi
 * », « je voudrais trouver ». Retiré avant de chercher un nom de fonds — la
 * recherche texte du screener exige que TOUS les mots soient sous-chaînes d'un
 * même fonds, donc « je cherche Carmignac Patrimoine » ne trouvait « Carmignac
 * Patrimoine » que par le repli approchant, et « le fonds Carmignac » pas du tout.
 */
// Chaque verbe est borné (`\b`) : sans ça « trouve » se servait dans
// « trouver » et laissait un « r » orphelin en tête de la recherche.
const AMORCES = new RegExp(
  "^(?:" +
    [
      "\\s*(?:je|j)\\s*(?:voudrais|veux|cherche|recherche|souhaite|aimerais|ai besoin d[e']?)\\b\\s*",
      "\\s*(?:montre|montrez|trouve|trouver|trouvez|donne|donnez|affiche|affichez|liste|lister)\\b[- ]?(?:moi|nous)?\\b\\s*",
      "\\s*(?:quels?|quelles?|les|des|un|une|du|de la|le|la)\\s+(?:sont\\s+)?(?:fonds?|supports?|etf|produits?)\\b\\s+",
      "\\s*(?:il me faut|peux[- ]tu|pouvez[- ]vous)\\b\\s*",
    ].join("|") +
    ")+",
  "i",
);

/**
 * Ce qu'il reste d'utile dans une phrase quand aucun filtre n'y a été reconnu :
 * le nom propre qu'elle cite, débarrassé de la formule d'amorce.
 *
 * Rendu tel quel (accents et casse conservés) : c'est un nom de fonds, il part
 * en recherche texte, pas dans un vocabulaire fermé.
 */
export function texteUtile(text: string): string {
  const sansAmorce = text.trim().replace(AMORCES, "").trim();
  // Une phrase qui n'était QUE de l'amorce garde sa forme d'origine : mieux vaut
  // une recherche qui ne trouve rien qu'une recherche vide, qui ramène tout.
  return sansAmorce.length >= 2 ? sansAmorce : text.trim();
}

// ─── Lecture ──────────────────────────────────────────────────────────────────

/**
 * Filtres lus dans une demande écrite, sans appel au modèle. Objet vide quand
 * la phrase ne porte aucun critère reconnu — l'appelant retombe alors sur la
 * recherche par nom, qui reste le bon comportement pour « Carmignac Patrimoine ».
 */
export function lexicalSearchFilters(text: string): ParsedFilters {
  const t = prepare(text);
  const out: ParsedFilters = {};
  if (!t.trim()) return out;

  // ── Type de produit ────────────────────────────────────────────────────────
  const univers = citesSansNegation(t, UNIVERS);
  if (univers.length) out.universe = univers;

  // ── Classe d'actif ─────────────────────────────────────────────────────────
  // Écartée quand l'univers la porte déjà (SCPI/OPCI ⇒ immobilier, fonds euros) :
  // deux filtres pour une seule intention n'ajoutent que des occasions de rater.
  const classes = citesSansNegation(t, CLASSES).filter(
    (c) => !(c === "immobilier" && univers.includes("scpi")),
  );
  if (classes.length) out.asset_class = classes;

  // Profil d'allocation : ne veut dire quelque chose que POUR un diversifié —
  // « prudent » qualifie alors le fonds, pas le client. Sur une demande
  // d'actions, le même mot décrit celui à qui on la destine, et en faire un
  // filtre viderait l'écran.
  if (classes.includes("diversifie")) {
    const profil = ([
      ["prudent", ["prudent", "prudente", "defensif", "defensive", "securitaire"]],
      ["equilibre", ["equilibre", "equilibree", "modere", "moderee"]],
      ["dynamique", ["dynamique", "offensif", "offensive", "agressif"]],
      ["flexible", ["flexible", "flexibles", "opportuniste"]],
    ] as [string, string[]][]).filter(([, mots]) => mot(t, ...mots)).map(([k]) => k);
    if (profil.length) out.allocation_profile = profil;
  }

  // ── Zones ──────────────────────────────────────────────────────────────────
  const zones = citesSansNegation(t, ZONES);
  if (zones.length) out.region = zones;
  const zonesExclues = citesAvecNegation(t, ZONES);
  if (zonesExclues.length) out.exclude_regions = zonesExclues;

  // ── Secteurs ───────────────────────────────────────────────────────────────
  const secteurs = citesSansNegation(t, SECTEURS);
  if (secteurs.length) out.sector = secteurs;
  const secteursExclus = citesAvecNegation(t, SECTEURS);
  if (secteursExclus.length) out.exclude_sectors = secteursExclus;

  // ── Enveloppes ─────────────────────────────────────────────────────────────
  // « éligible PEA » est une contrainte de compte, pas un produit : c'est le
  // filtre le plus souvent écrit d'une phrase de recherche.
  const enveloppes = citesSansNegation(t, ENVELOPPES);
  if (enveloppes.length) out.envelopes = enveloppes;

  // ── Durabilité ─────────────────────────────────────────────────────────────
  // Un LABEL officiel se dit en le nommant (« labellisé ISR ») ; « ESG »,
  // « durable », « responsable » disent l'article SFDR. Les confondre filtrerait
  // sur une donnée déclarative là où le CGP attend un label vérifié, et
  // inversement.
  // Racine « label* » : le mot s'écrit labellisé, labellisés, labellisée, labelisé…
  // et énumérer les formes en oubliait toujours une.
  if (/\blabel[a-z]*\b[^.;]{0,20}\bisr\b|\bisr\b[^.;]{0,12}\blabel[a-z]*\b/.test(t)) {
    out.labels = ["isr"];
  } else if (mot(t, "greenfin")) out.labels = ["greenfin"];
  else if (mot(t, "finansol")) out.labels = ["finansol"];

  if (mot(t, "article 9")) out.sfdr = [9];
  else if (mot(t, "article 8")) out.sfdr = [8];
  else if (!out.labels && mot(t, "isr", "esg", "durable", "durables", "responsable", "responsables", "extra financier")) {
    out.sfdr = [8, 9];
  }

  // ── Style de gestion ───────────────────────────────────────────────────────
  // L'ETF est déjà un univers : le doubler d'un style « passif » retirerait les
  // ETF dont le style n'est pas renseigné, sans rien gagner.
  if (!univers.includes("etf") && mot(t, "indiciel", "indicielle", "gestion passive", "passif", "passive")) {
    out.management_style = ["passif"];
  } else if (mot(t, "gestion active", "gere activement", "geree activement", "geres activement", "activement", "conviction", "convictions", "stock picking")) {
    out.management_style = ["actif"];
  }

  // ── SRI ────────────────────────────────────────────────────────────────────
  // Le mot est exigé : un « 4 » nu n'est pas un indicateur de risque.
  const sri = t.match(/\b(?:sri|srri|risque)\b[^.;]{0,16}?([1-7])\b|\b([1-7])\b[^.;]{0,10}?\b(?:sri|srri)\b/);
  if (sri) {
    const v = toNumber(sri[1] ?? sri[2]);
    if (Number.isFinite(v)) out.sri_max = v;
  }

  // ── Frais ──────────────────────────────────────────────────────────────────
  // Un pourcentage n'est un plafond de frais que si la phrase nomme les frais.
  const ter = t.match(
    /\b(?:frais|ter|couts?)\b[^.;]{0,26}?(\d{1,2}(?:,\d+)?)\s*%|(\d{1,2}(?:,\d+)?)\s*%[^.;]{0,16}?\b(?:de frais|de ter)\b/,
  );
  if (ter) {
    const v = toNumber(ter[1] ?? ter[2]);
    if (Number.isFinite(v)) out.ter_max = v;
  }
  if (mot(t, "sans frais d entree", "zero frais d entree", "aucun frais d entree")) out.no_entry_fee = true;

  // ── Fonds à échéance ───────────────────────────────────────────────────────
  if (mot(t, "a echeance", "date", "dates", "datee", "datees", "fonds a echeance", "maturite")) {
    const annee = t.match(/\b(20[2-4]\d)\b/);
    if (annee || mot(t, "a echeance", "fonds a echeance", "datee", "datees")) {
      out.target_maturity = true;
      if (annee) {
        const y = Number(annee[1]);
        out.maturity_year_min = y;
        out.maturity_year_max = y;
      }
    }
  }

  // ── Intention de tri ───────────────────────────────────────────────────────
  // Le tri n'est PAS un filtre : il ne retire aucun fonds, il choisit par quoi
  // commencer la liste. Une demande superlative en porte presque toujours une, et
  // sans elle « les fonds les moins chers » s'ouvrait sur l'ordre de complétude.
  //
  // La QUESTION CALCULÉE d'abord : superlatif × critère × horizon, lus par le
  // registre (`fundCriteria`), qui est le même que celui du bandeau de réponse et
  // du prompt. Quatre formulations étaient jusque-là écrites en dur ici, et
  // « le meilleur Sharpe sur 5 ans » y tombait sur « meilleur » — donc sur la
  // performance à 3 ans, un critère que personne n'avait nommé.
  const question = readFundQuestion(text);
  if (question) {
    out.sort_intent = triDeQuestion(question);
  }
  // Les formulations SANS superlatif restent lues ici : « avec peu de frais »,
  // « un fonds performant », « encours important » ne portent ni « plus » ni
  // « moins », et le lecteur générique ne classe rien sans direction. « Le plus
  // stable » y reste aussi : l'orientation de cet adjectif n'appartient qu'au
  // screener (cf. la note du critère `volatilite`).
  // 🛑 Accorder en genre ET en nombre. Ces listes sont écrites à la main, et
  // l'entité dont on parle décide de l'accord : « le fonds le plus gros » se lit
  // ici, « la SCPI la plus grosse » n'y était pas et ne classait RIEN — le
  // conseiller recevait Corum Origin (3,8 Md€) alors qu'IMMORENTE en pèse 4,4.
  // Une forme oubliée ne se voit pas : elle ne trie simplement pas.
  else if (mot(t, "moins chers", "moins cher", "moins chere", "moins cheres",
                  "frais bas", "frais les plus bas", "peu de frais", "faibles frais")) {
    out.sort_intent = { field: "ongoing_charges", dir: "asc" };
  } else if (mot(t, "performant", "performants", "performante", "performantes", "meilleurs", "meilleures", "meilleur", "meilleure", "plus performants")) {
    out.sort_intent = { field: "performance_3y", dir: "desc" };
  } else if (mot(t, "moins volatil", "moins volatils", "moins volatile", "moins volatiles",
                  "moins risques", "moins risquee", "moins risquees",
                  "plus stable", "plus stables")) {
    out.sort_intent = { field: "volatility_1y", dir: "asc" };
  } else if (mot(t, "plus gros", "plus grosse", "plus grosses",
                  "plus grand", "plus grands", "plus grande", "plus grandes",
                  "plus gros encours", "encours important", "plus importants", "plus importantes")) {
    out.sort_intent = { field: "aum_eur", dir: "desc" };
  }

  // ── « fonds » restreint l'univers, comme « ETF » ou « SCPI » ────────────────
  // 🛑 Le superlatif honorait le critère mais pas le NOM du produit : « le fonds
  // le plus performant » rendait SANDISK (+3 613 %) et « le fonds le plus gros »
  // rendait Bitcoin. Aucun univers n'était posé, et la navigation neutre porte
  // sur TOUT le catalogue, titres vifs et cryptos compris. Le mot faisait
  // pourtant déjà son office pour « ETF » ou « SCPI » : c'est l'asymétrie qui
  // était le défaut.
  //
  // On ne pose pas un univers précis, on écarte ce qui n'est pas un placement
  // COLLECTIF. Une action et une cryptomonnaie n'en sont pas ; une SCPI, un
  // structuré, un fonds euros ou un FPS en sont, quoi qu'ils vaillent au
  // classement.
  //
  // 🛑 Conditionné à une intention de TRI, et c'est le cœur de la règle. Sans
  // elle, « le fonds R-co Valor » — une phrase qui ne fait que NOMMER un fonds —
  // partirait avec un filtre au lieu de la recherche par nom, qui est le bon
  // comportement. Le défaut ne vit que dans les demandes qui classent.
  //
  // Écarté aussi quand la phrase nomme déjà son univers, sinon « les ETF les
  // moins chers » deviendrait « ETF ou SCPI ou OPCVM… ». Et « fonds actions »
  // reste juste : `action` n'appartient pas au vocabulaire d'UNIVERS, il est lu
  // comme CLASSE d'actif — on rend donc les véhicules collectifs dont le
  // sous-jacent est actions, ce que la phrase demande.
  return garder(restreindreAuxFondsSiDemande(text, out));
}

/**
 * Applique la règle « fonds ⇒ placements collectifs » à des filtres DÉJÀ lus,
 * quelle que soit leur origine.
 *
 * 🛑 Exportée, et c'est tout l'enjeu. La règle vivait à l'intérieur de
 * `lexicalSearchFilters` — donc uniquement sur le FILET DE SECOURS, celui qui ne
 * sert que si `/api/parse` n'a rien rendu. En production le modèle répond, et
 * pour « le fonds le plus performant » il rend un tri SANS univers : la page
 * listait donc D-Wave Quantum, Rigetti et Carvana, des actions. Corriger le
 * lexique seul laissait le chemin nominal intact — vérifié au navigateur sur la
 * prod, pas déduit.
 *
 * Elle s'applique maintenant aux DEUX chemins, au point où ils convergent.
 */
export function restreindreAuxFondsSiDemande(
  text: string,
  filtres: ParsedFilters,
): ParsedFilters {
  // Conditionné à une intention de TRI : sans elle, « le fonds R-co Valor » —
  // une phrase qui ne fait que NOMMER — partirait avec un filtre au lieu de la
  // recherche par nom. Le défaut ne vit que dans les demandes qui CLASSENT.
  if (!filtres.sort_intent || filtres.universe?.length) return filtres;
  if (!mot(prepare(text), "fonds", "fond", "support", "supports", "opc", "opcs")) {
    return filtres;
  }
  return { ...filtres, universe: [...UNIVERS_COLLECTIFS] };
}

/**
 * Dernière barrière : aucune valeur hors du vocabulaire fermé ne sort d'ici.
 *
 * Les listes ci-dessus sont écrites à la main, donc une faute de frappe y est
 * possible ; elle atteindrait la grammaire PostgREST et ramènerait zéro résultat
 * en silence, exactement le risque contre lequel `sanitizeParsedFilters` protège
 * la sortie du modèle. Même règle pour les deux chemins.
 */
function garder(f: ParsedFilters): ParsedFilters {
  const filtre = (vals: string[] | undefined, allowed: readonly string[]) => {
    const kept = (vals ?? []).filter((v) => (allowed as readonly string[]).includes(v));
    return kept.length ? kept : undefined;
  };
  const out: ParsedFilters = { ...f };
  out.universe = filtre(f.universe, ENUMS.universe);
  out.asset_class = filtre(f.asset_class, ENUMS.asset_class);
  out.region = filtre(f.region, ENUMS.region);
  out.exclude_regions = filtre(f.exclude_regions, ENUMS.region);
  out.sector = filtre(f.sector, ENUMS.sector);
  out.exclude_sectors = filtre(f.exclude_sectors, ENUMS.sector);
  out.envelopes = filtre(f.envelopes, ENUMS.envelopes);
  out.allocation_profile = filtre(f.allocation_profile, ENUMS.allocation_profile);
  out.management_style = filtre(f.management_style, ENUMS.management_style);
  for (const k of Object.keys(out) as (keyof ParsedFilters)[]) {
    if (out[k] === undefined) delete out[k];
  }
  return out;
}
