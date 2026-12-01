// Registre des critères sur lesquels on sait CLASSER les fonds, et lecture de la
// question qui les nomme.
//
// Pendant exact de `partnerCriteria` pour le screener : « le fonds le moins cher
// de sa catégorie », « le meilleur Sharpe sur 5 ans », « la plus faible perte
// max » ne sont pas des recherches par nom, ce sont des classements. Ce fichier
// est la seule autorité sur ce qu'on sait classer côté supports — il sert de
// lexique (reconnaître la question), de garde pour la sortie du modèle, de
// libellé à l'écran, et de source du mapping écrit dans le prompt. Un critère
// absent d'ici n'existe nulle part ailleurs.
//
// Rien n'est calculé ici : le tri est fait par PostgREST (`sort_intent` →
// `sortFromIntent` → `/api/funds`), la réponse est nommée par le bandeau du
// screener depuis les lignes déjà reçues.
//
// 🛑 Trois pièges sont traités ici, et nulle part ailleurs :
//   1. la colonne dépend de l'HORIZON demandé (« sur 5 ans ») et tous les
//      horizons n'existent pas — on replie, et le libellé dit l'horizon RÉEL ;
//   2. la perte maximale est stockée NÉGATIVE : « la plus faible perte » est la
//      valeur la plus HAUTE, donc le sens humain s'inverse avant d'atteindre le
//      tri ;
//   3. le mot qui nomme une ENTITÉ de partenaire (« contrat », « assureur »,
//      « PER ») fait de la phrase une question de partenaire, pas de fonds.

import { normalize } from "./simulateurs/match";
import { readSuperlatif, demandeLePire, type Sens } from "./askSuperlatif";
import { readPartnerQuestion } from "./partnerCriteria";

/** Unité de la valeur classée : elle décide comment on l'écrit à l'écran. */
type UniteFonds = "pourcent" | "ratio" | "eur" | "etoiles" | "annees";

export interface CritereFonds {
  /** Clé stable du critère, indépendante de l'horizon (« performance »). */
  cle: string;
  /** Colonne triable par défaut, quand la phrase ne dit aucun horizon. */
  colonne: string;
  /**
   * Autres colonnes qui disent LE MÊME critère, et qu'un tri peut viser sans
   * passer par ce registre : un lien partagé, un clic sur l'en-tête, une sortie
   * de modèle. Elles ne sont pas proposées (une seule colonne se classe), mais
   * elles se relisent — sinon le tri d'une de ces colonnes n'aurait ni bandeau
   * ni garde, en silence.
   */
  colonnesEquivalentes?: readonly string[];
  /** Nom du critère, sans son sens ni son horizon (« ratio de Sharpe »). */
  libelle: string;
  unite: UniteFonds;
  /** Sens du « meilleur » pour ce critère, tel qu'un humain l'entend. */
  meilleurEst: Sens;
  /**
   * La colonne stocke une valeur NÉGATIVE (perte maximale). Le sens humain
   * (« la plus faible perte ») est alors l'inverse du sens de la colonne
   * (−5 % est plus HAUT que −30 %). Sans ça, « la plus petite perte » triait
   * par ordre croissant et sortait les fonds qui ont perdu 99 %.
   */
  valeurNegative?: true;
  /**
   * Une valeur à zéro sur ce critère dit « non renseigné », pas « nul » : le
   * bandeau de réponse refuse alors de nommer un gagnant (cf. le critère
   * `frais`). Les frais d'ENTRÉE échappent à la règle — un fonds sans droits
   * d'entrée, ça existe, et c'est même un filtre du screener.
   */
  zeroEstUnTrou?: true;
  /**
   * Sous cette valeur, on ne NOMME plus : le chiffre est trop improbable pour
   * être annoncé comme un record. Exprimé dans l'unité d'AFFICHAGE (celle que
   * l'API rend, donc des % pour les frais), pas dans celle de la base.
   *
   * 🛑 Ce plancher ne filtre RIEN : la liste garde son ordre, seul le bandeau se
   * tait. C'est un garde-fou d'affichage, comme les bornes de plausibilité de
   * `feeRates` et la garde des métriques aberrantes — pas une correction de
   * donnée, qui doit se faire à la source.
   */
  plancherPlausible?: number;
  /**
   * Le vocabulaire de ce critère ne peut désigner QU'UN SUPPORT : un ratio de
   * Sharpe, un drawdown, une note Morningstar, un alpha ne se disent pas d'un
   * contrat d'assurance vie. Ces critères suffisent donc à faire d'une question
   * une demande de screener, sans qu'aucun mot de fonds ne soit écrit — « le
   * meilleur Sharpe sur 5 ans » n'en porte aucun. Les autres (frais,
   * performance, rétrocession) se disent des deux : ils exigent la matière.
   */
  exclusif?: true;
  /**
   * Colonnes par horizon, en années. Un horizon absent de cette table n'est pas
   * triable : la lecture replie sur le plus proche disponible et le libellé
   * annonce celui-là (cf. `resoudreHorizon`).
   */
  horizons?: Readonly<Record<number, string>>;
  /** Le classement écrit en français, dans les deux sens. */
  superlatifs: { min: string; max: string };
  /**
   * Mots qui désignent ce critère, en mots entiers sur la phrase normalisée.
   * Le motif le plus LONG l'emporte : « frais d'entrée » est plus précis que
   * « frais », et doit gagner quand les deux répondent.
   *
   * Certains mots sont AUSSI des adjectifs d'orientation dans `askSuperlatif`
   * (« cher », « gros ») : ils nomment le critère et disent son sens à la fois,
   * exactement comme « cher » chez les partenaires.
   */
  motifs: readonly string[];
}

/**
 * Les critères classables, du plus demandé au plus rare.
 *
 * Les frais sont le défaut de « cher » et de « coût » : c'est la ligne que le
 * screener affiche et celle que le conseiller compare. `ter` et
 * `ongoing_charges` n'y font PAS deux critères — « frais courants » et « TER »
 * nomment la même chose en français, et deux critères indistinguables seraient
 * un piège. Une seule colonne classe, l'autre se relit (`colonnesEquivalentes`).
 */
export const CRITERES_FONDS: readonly CritereFonds[] = [
  {
    cle: "frais",
    // 🛑 `ongoing_charges`, pas `ter` : c'est la colonne que le tableau AFFICHE
    // (`ongoing_charges ?? ter`, sous l'en-tête « TER »), et les deux divergent
    // sur 268 fonds — de 0,25 point en moyenne, jusqu'à 8,9. Classer sur l'une
    // en montrant l'autre, c'est un bandeau qui annonce « 0,30 % » au-dessus
    // d'une ligne qui affiche 1,19 %. Les 19 fonds qui n'ont que `ter` sortent
    // du classement (garde `sort_defined`) mais restent dans la liste.
    colonne: "ongoing_charges",
    colonnesEquivalentes: ["ter"],
    libelle: "frais",
    unite: "pourcent",
    meilleurEst: "min",
    // 🛑 Un TER à zéro n'est pas un fonds gratuit, c'est un frais non renseigné :
    // 584 produits structurés et une poignée d'OPCVM portent 0,0000 en base. Le
    // tri les remonte, et c'est déjà discutable — mais les NOMMER « le fonds le
    // moins cher » serait un chiffre faux énoncé avec aplomb. Le bandeau se tait.
    zeroEstUnTrou: true,
    // 🛑 22 fonds portent 0,01 % de frais, dont des ETF dont le tarif public est
    // connu et différent : Xtrackers DAX (0,09 % réel), Xtrackers MSCI USA
    // Screened (0,07 %), Ossiam Shiller Barclays CAPE (0,65 %). Les sources de
    // champ sont `kid_pdf` et `euronext` — c'est un défaut de PARSING, à réparer
    // dans le pipeline de données. En attendant, on ne les couronne pas : le fonds le
    // moins cher d'Europe tourne autour de 0,03 % (SPDR S&P 500), en dessous
    // c'est un chiffre qu'aucun émetteur ne pratique.
    plancherPlausible: 0.03,
    superlatifs: { min: "les frais les plus bas", max: "les frais les plus élevés" },
    motifs: ["frais", "ter", "cout", "couts", "coute", "coutent", "cher", "chere", "chers", "cheres", "couteux", "couteuse", "tarif", "tarifs", "frais courants", "frais de gestion", "frais annuels", "low cost"],
  },
  {
    cle: "frais_entree",
    colonne: "entry_fee_max",
    libelle: "frais d'entrée",
    unite: "pourcent",
    meilleurEst: "min",
    superlatifs: { min: "les frais d'entrée les plus bas", max: "les frais d'entrée les plus élevés" },
    motifs: ["frais d entree", "droits d entree", "frais de souscription", "frais sur versement", "frais sur les versements"],
  },
  {
    cle: "performance",
    colonne: "performance_3y",
    libelle: "performance",
    unite: "pourcent",
    meilleurEst: "max",
    horizons: { 1: "performance_1y", 3: "performance_3y", 5: "performance_5y" },
    superlatifs: { min: "la performance la plus faible", max: "la meilleure performance" },
    motifs: ["performance", "performances", "perf", "performant", "performants", "performante", "performantes", "rendement", "rendements", "rapporte", "rapportent", "gagne", "hausse", "progression"],
  },
  {
    cle: "sharpe",
    colonne: "sharpe_3y",
    libelle: "ratio de Sharpe",
    unite: "ratio",
    meilleurEst: "max",
    exclusif: true,
    // Pas de Sharpe 5 ans en base : « le meilleur Sharpe sur 5 ans » se replie
    // sur 3 ans, et le bandeau écrit « sur 3 ans ». Rien ne ment.
    horizons: { 1: "sharpe_1y", 3: "sharpe_3y" },
    superlatifs: { min: "le ratio de Sharpe le plus faible", max: "le meilleur ratio de Sharpe" },
    motifs: ["sharpe", "ratio de sharpe", "rendement ajuste du risque", "couple rendement risque", "rapport rendement risque"],
  },
  {
    cle: "volatilite",
    colonne: "volatility_1y",
    libelle: "volatilité",
    unite: "pourcent",
    meilleurEst: "min",
    exclusif: true,
    // La volatilité 3 ans existe en base mais n'est pas triable par la route :
    // ne pas l'annoncer plutôt que de trier sur une colonne qu'elle refuse.
    horizons: { 1: "volatility_1y" },
    superlatifs: { min: "la volatilité la plus faible", max: "la volatilité la plus élevée" },
    // 🛑 « stable » et « régulier » N'Y SONT PAS, bien qu'ils nomment la même
    // chose : leur orientation (stable = peu de variation) n'est pas dans le
    // lecteur générique de superlatifs, partagé avec les partenaires — l'y
    // mettre ferait de « le taux le plus stable » une demande du taux le plus
    // BAS. « Le plus stable » reste donc lu comme une formulation entière par le
    // screener (cf. `searchBriefLexical`), là où le mot ne peut désigner que la
    // volatilité.
    motifs: ["volatilite", "volatil", "volatils", "volatile", "volatiles", "risque", "risques", "risquee", "risquees", "nerveux", "agite"],
  },
  {
    cle: "perte_max",
    colonne: "max_drawdown_3y",
    libelle: "perte maximale",
    unite: "pourcent",
    meilleurEst: "min",
    exclusif: true,
    // 🛑 Stockée négative (de −99,6 % à 0). Voir `valeurNegative`.
    valeurNegative: true,
    // Une perte maximale de 0,00 % sur trois ans, c'est un fonds qui n'a jamais
    // baissé : 85 lignes en base, et ce sont des séries de VL absentes, pas des
    // placements sans risque. Elles arrivaient en tête de « la plus faible perte ».
    zeroEstUnTrou: true,
    superlatifs: { min: "la plus faible perte maximale", max: "la plus forte perte maximale" },
    // « Recul » en est absent : le mot dit une baisse ET le recul d'un
    // historique, et deux critères se le disputaient.
    motifs: ["perte", "pertes", "perte max", "perte maximale", "drawdown", "baisse", "chute", "pire baisse"],
  },
  {
    cle: "encours",
    colonne: "aum_eur",
    libelle: "encours",
    unite: "eur",
    meilleurEst: "max",
    exclusif: true,
    superlatifs: { min: "le plus petit encours", max: "le plus gros encours" },
    // 🛑 « gros » et « grosse » n'y sont PAS, bien qu'ils disent l'encours dans
    // « les plus gros fonds » : ce sont d'abord des adjectifs d'ORIENTATION
    // (askSuperlatif), et un adjectif qualifie ce qu'il touche. « La plus grosse
    // perte » se classait par encours, le mot servant deux fois — même défaut que
    // « les contrats les moins chers » classés par nombre de contrats. La
    // formulation « les plus gros » reste lue telle quelle par le screener.
    motifs: ["encours", "encours sous gestion", "taille", "actif net", "actifs sous gestion", "capitalisation", "liquide", "liquides", "liquidite"],
  },
  {
    cle: "note",
    colonne: "morningstar_rating",
    libelle: "note Morningstar",
    unite: "etoiles",
    meilleurEst: "max",
    exclusif: true,
    superlatifs: { min: "la note Morningstar la plus basse", max: "la meilleure note Morningstar" },
    motifs: ["note", "notes", "notation", "notes morningstar", "etoile", "etoiles", "morningstar", "note morningstar"],
  },
  {
    cle: "anciennete",
    colonne: "track_record_years",
    libelle: "ancienneté",
    unite: "annees",
    meilleurEst: "max",
    exclusif: true,
    superlatifs: { min: "l'historique le plus court", max: "l'historique le plus long" },
    motifs: ["anciennete", "ancien", "anciens", "ancienne", "anciennes", "historique", "track record", "antecedents"],
  },
  {
    cle: "alpha",
    colonne: "alpha_3y",
    libelle: "alpha sur 3 ans",
    unite: "pourcent",
    meilleurEst: "max",
    exclusif: true,
    superlatifs: { min: "l'alpha le plus faible", max: "le meilleur alpha" },
    motifs: ["alpha", "surperformance", "surperforme", "surperforment", "ecart a l indice", "au dessus de son indice"],
  },
  {
    cle: "retrocession",
    colonne: "retrocession_cgp",
    libelle: "rétrocession",
    unite: "pourcent",
    meilleurEst: "max",
    superlatifs: { min: "la rétrocession la plus faible", max: "la meilleure rétrocession" },
    motifs: ["retrocession", "retrocessions", "retro", "commission", "commissions", "remuneration", "remunerateur", "remunerateurs"],
  },
] as const;

/** Un critère par sa clé (garde des entrées externes). */
export function critereFondsParCle(cle: string | null | undefined): CritereFonds | null {
  return CRITERES_FONDS.find((c) => c.cle === cle) ?? null;
}

/**
 * Critère et horizon derrière une COLONNE triée.
 *
 * Le bandeau de réponse ne connaît que la colonne : elle lui vient soit du
 * lexique, soit du modèle, soit d'une adresse partagée. Ce chemin de retour est
 * ce qui rend le libellé identique quel que soit le chemin d'aller.
 */
export function critereFondsParColonne(
  colonne: string | null | undefined,
): { critere: CritereFonds; horizon: number | null } | null {
  if (!colonne) return null;
  for (const critere of CRITERES_FONDS) {
    if (critere.colonne === colonne && !critere.horizons) return { critere, horizon: null };
    for (const [annees, col] of Object.entries(critere.horizons ?? {})) {
      if (col === colonne) return { critere, horizon: Number(annees) };
    }
    if (critere.colonne === colonne) return { critere, horizon: null };
    if (critere.colonnesEquivalentes?.includes(colonne)) return { critere, horizon: null };
  }
  return null;
}

/**
 * Colonne CANONIQUE d'un tri : celle que le registre propose pour ce critère.
 *
 * 🛑 Un tri peut arriver sur une colonne équivalente (`ter`) — d'un lien
 * partagé, d'un cache de session, d'une sortie de modèle. Sans cette
 * normalisation, l'écran triait bien mais son sélecteur n'avait plus d'option
 * correspondante et affichait « Pertinence » : le contrôle disait le contraire
 * de la liste.
 */
export function colonneCanonique(colonne: string): string {
  const critere = CRITERES_FONDS.find((c) => c.colonnesEquivalentes?.includes(colonne));
  return critere ? critere.colonne : colonne;
}

/** Toutes les colonnes que ce registre sait viser (garde et prompt). */
export function colonnesClassables(): string[] {
  const out = new Set<string>();
  for (const c of CRITERES_FONDS) {
    out.add(c.colonne);
    for (const col of Object.values(c.horizons ?? {})) out.add(col);
  }
  return [...out];
}

// ─── Horizon ──────────────────────────────────────────────────────────────────

/** « sur 5 ans », « à 3 ans », « sur un an » → 5, 3, 1. `null` sinon. */
export function readHorizon(text: string): number | null {
  const padded = ` ${normalize(text)} `;
  const chiffres = padded.match(/ (\d{1,2}) ans? /);
  if (chiffres) return Number(chiffres[1]);
  const mots: Record<string, number> = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10 };
  const enLettres = padded.match(/ (un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix) ans? /);
  return enLettres ? mots[enLettres[1]] : null;
}

/**
 * Colonne et horizon RÉELS pour un critère et un horizon demandé.
 *
 * Un horizon qu'aucune colonne ne porte (Sharpe 5 ans, volatilité 3 ans) se
 * replie sur le plus proche existant — le plus long en deçà, à défaut le plus
 * court. Le libellé rendu porte alors l'horizon de repli, jamais celui demandé :
 * annoncer « sur 5 ans » un classement fait sur 3 ans serait un chiffre faux
 * énoncé avec aplomb.
 */
export function resoudreHorizon(
  critere: CritereFonds,
  demande: number | null,
): { colonne: string; horizon: number | null } {
  const table = critere.horizons;
  if (!table) return { colonne: critere.colonne, horizon: null };
  const dispos = Object.keys(table).map(Number).sort((a, b) => a - b);
  if (demande != null && table[demande]) return { colonne: table[demande], horizon: demande };
  if (demande != null) {
    const enDeca = dispos.filter((h) => h < demande).pop();
    const choisi = enDeca ?? dispos[0];
    return { colonne: table[choisi], horizon: choisi };
  }
  // Aucun horizon demandé : la colonne par défaut, dont on retrouve l'horizon
  // pour que le libellé le dise quand même (« sur 3 ans »).
  const parDefaut = dispos.find((h) => table[h] === critere.colonne) ?? null;
  return { colonne: critere.colonne, horizon: parDefaut };
}

// ─── Lecture de la question ───────────────────────────────────────────────────

/**
 * Mots qui nomment la MATIÈRE du screener — un support, pas un contrat.
 *
 * Sert au routage : une question calculée n'est une demande de screener que si
 * elle nomme des fonds, faute de quoi « le moins cher » tout court pourrait
 * aussi bien parler d'un contrat. Symétrique de l'entité nommée qu'exige
 * `readPartnerQuestion`.
 */
const MOTS_FONDS: readonly string[] = [
  "fonds", "fond", "support", "supports", "etf", "etfs", "tracker", "trackers",
  "opcvm", "sicav", "fcp", "scpi", "scpis", "opci", "fcpr", "fcpi", "fip", "fpci",
  "unites de compte", "uc", "produit structure", "produits structures",
  "action", "actions", "obligation", "obligations", "monetaire", "monetaires",
];

/** La phrase nomme-t-elle un support ? */
export function nommeUnFonds(text: string): boolean {
  const padded = ` ${normalize(text)} `;
  return MOTS_FONDS.some((m) => padded.includes(` ${m} `));
}

export interface FundQuestion {
  critere: CritereFonds;
  /** Sens tel qu'un humain l'entend (une perte « faible » est un min). */
  sens: Sens;
  /** Colonne à trier, horizon résolu compris. */
  colonne: string;
  /** Horizon réellement classé, `null` pour un critère sans horizon. */
  horizon: number | null;
}

// Le NOMBRE demandé (« quels sont les 5… ») n'est pas repris ici, à la
// différence des partenaires : là-bas il décide d'ouvrir une fiche ou le
// comparateur, ici le screener rend une liste dans tous les cas. Un champ que
// personne ne lit finirait par mentir.

/** Le sens inverse — « le pire » d'un critère est le contraire de son meilleur. */
function inverse(s: Sens): Sens {
  return s === "min" ? "max" : "min";
}

/**
 * Question classante portée par une phrase, ou `null`.
 *
 * Deux lectures se composent, comme chez les partenaires : le SUPERLATIF dit le
 * sens, le CRITÈRE dit sur quoi. Il faut les deux.
 *
 * 🛑 Une phrase qui nomme une entité de partenaire (« le contrat le moins
 * cher », « le PER le plus performant ») n'est PAS une question de fonds : ses
 * mots répondent pourtant à ce registre. La préséance est décidée une seule
 * fois, ici, pour que le screener et le routage disent la même chose.
 */
export function readFundQuestion(text: string): FundQuestion | null {
  const superlatif = readSuperlatif(text);
  if (!superlatif) return null;
  if (readPartnerQuestion(text)) return null;

  const padded = ` ${normalize(text)} `;

  // Motif le plus long : « frais d'entrée » l'emporte sur « frais ».
  let gagnant: { critere: CritereFonds; longueur: number } | null = null;
  for (const critere of CRITERES_FONDS) {
    for (const motif of critere.motifs) {
      if (!padded.includes(` ${motif} `)) continue;
      if (!gagnant || motif.length > gagnant.longueur) gagnant = { critere, longueur: motif.length };
    }
  }
  if (!gagnant) return null;

  const critere = gagnant.critere;
  const naturel = demandeLePire(text) ? inverse(critere.meilleurEst) : critere.meilleurEst;
  const sens = superlatif.sens ?? naturel;
  const { colonne, horizon } = resoudreHorizon(critere, readHorizon(text));

  return { critere, sens, colonne, horizon };
}

// ─── Écriture ─────────────────────────────────────────────────────────────────

/**
 * Sens du TRI de la colonne, à partir du sens humain. Ils diffèrent sur les
 * grandeurs négatives (cf. `valeurNegative`).
 */
export function sensDeTri(critere: CritereFonds, sens: Sens): "asc" | "desc" {
  const surLaColonne = critere.valeurNegative ? inverse(sens) : sens;
  return surLaColonne === "min" ? "asc" : "desc";
}

/** L'inverse de `sensDeTri` : le sens humain que dit un tri de colonne. */
export function sensDepuisTri(critere: CritereFonds, dir: "asc" | "desc"): Sens {
  const surLaColonne: Sens = dir === "asc" ? "min" : "max";
  return critere.valeurNegative ? inverse(surLaColonne) : surLaColonne;
}

/**
 * Nom du classement tel qu'il s'écrit dans le bandeau de réponse : « les frais
 * les plus bas », « le meilleur ratio de Sharpe sur 3 ans ». Le sens est repris,
 * parce qu'un classement sans son sens ne veut rien dire, et l'horizon est celui
 * qu'on a RÉELLEMENT classé.
 */
export function libelleQuestionFonds(q: {
  critere: CritereFonds;
  sens: Sens;
  horizon?: number | null;
}): string {
  const base = q.critere.superlatifs[q.sens];
  return q.horizon ? `${base} sur ${q.horizon} an${q.horizon > 1 ? "s" : ""}` : base;
}

/**
 * Le mapping « critère → colonne + sens », écrit pour le prompt d'extraction.
 *
 * Généré depuis le registre plutôt que recopié à la main : le prompt listait dix
 * colonnes quand la route en accepte seize, et surtout il donnait
 * `max_drawdown_3y` sans dire que la colonne est NÉGATIVE — le modèle rendait
 * donc « la plus faible perte » en tri croissant, c'est-à-dire les fonds qui ont
 * perdu 99 %. Une seule source, un seul sens.
 */
export function documentationTri(): string {
  const lignes = CRITERES_FONDS.map((c) => {
    const colonnes = c.horizons
      ? Object.entries(c.horizons)
          .map(([h, col]) => `${h} an${Number(h) > 1 ? "s" : ""} → "${col}"`)
          .join(", ")
      : `"${c.colonne}"`;
    return `  • ${c.libelle} (${c.motifs.slice(0, 5).join(", ")}) : ${colonnes} ; « ${c.superlatifs[c.meilleurEst]} » → dir:"${sensDeTri(c, c.meilleurEst)}"`;
  });
  return lignes.join("\n");
}

/**
 * La phrase est-elle une question calculée QUI PARLE DE SUPPORTS ?
 *
 * C'est la règle de préséance du routage, symétrique de celle des partenaires :
 * elle tranche vers le screener une demande dont les mots pèsent ailleurs
 * (« cher » aux frais, « rendement » aux simulateurs). Deux façons de qualifier,
 * et il en faut une : la phrase nomme la matière (« le fonds le moins cher »),
 * ou son critère ne peut désigner qu'un support (« le meilleur Sharpe »).
 *
 * Un « le moins cher » nu n'en est donc pas une : rien n'y dit s'il s'agit d'un
 * fonds ou d'un contrat, et deviner enverrait une demande sur deux au mauvais
 * écran.
 */
export function demandeDeFonds(text: string): boolean {
  const question = readFundQuestion(text);
  if (!question) return false;
  return question.critere.exclusif === true || nommeUnFonds(text);
}

/** Intention de tri d'une question, dans la forme qu'attend le screener. */
export function triDeQuestion(q: FundQuestion): { field: string; dir: "asc" | "desc" } {
  return { field: q.colonne, dir: sensDeTri(q.critere, q.sens) };
}
