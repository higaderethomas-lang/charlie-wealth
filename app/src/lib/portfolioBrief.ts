// Demande en langage naturel de l'atelier Portefeuille : une phrase du CGP →
// le profil client ET les réglages du portefeuille, pré-remplis.
//
// Le CGP décrit son dossier comme il le dirait à un confrère (« couple de 52
// ans, 300 k€ à placer chez Generali, prudent, 60 % d'obligations, pas plus de
// 6 lignes, sans fossiles »). Une seule phrase porte donc les deux moitiés de
// l'atelier : QUI est le client, et À QUOI ressemble le portefeuille voulu. Le
// modèle les sépare, cette couche les valide en dur (une clé inventée ou une
// valeur hors vocabulaire n'atteint jamais le formulaire), et l'écran remplit
// les deux blocs — que le CGP reste libre de corriger.
//
// L'IA ne CALCULE rien : elle traduit du texte en réglages. L'allocation reste
// produite par le moteur déterministe.

import { PROFILE_JSON_SCHEMA, PROFILE_MAPPING_RULES, sanitizeClientProfile } from "./profileParse";
import { sanitizePortfolioSpec, type PortfolioSpec } from "./portfolioSpec";
import type { RichClientProfile } from "./clientProfile";

export interface PortfolioBrief {
  /** Moitié « qui est le client » : champs du profil réellement détectés. */
  profile: Partial<RichClientProfile>;
  /** Moitié « à quoi ressemble le portefeuille » : réglages détectés. */
  portfolio: Partial<PortfolioSpec>;
}

/** Schéma de la moitié portefeuille. Les noms d'assureurs et de contrats sont
 *  rendus TELS QUE CITÉS : le modèle ne connaît pas les clés du référentiel,
 *  c'est l'écran qui les rattache (resolveInsurerNames / resolveContractNames). */
const SPEC_JSON_SCHEMA = `{
  "insurers": [string],
  "contracts": [string],
  "minAssets": number,
  "maxAssets": number,
  "maxPerFund": number,
  "classTargets": { "actions": number, "obligations": number, "monetaire": number, "diversifie": number, "immobilier": number, "alternatif": number, "fonds_euros": number },
  "classBands": { "<classe>": { "min": number, "max": number } },
  "geoTargets": ["monde","europe","zone_euro","amerique_nord","emergents","asie","france"],
  "sriMax": number,
  "horizonYears": number,
  "terMax": number,
  "esg": "indifferent" | "art8" | "art9" | "labelise",
  "exclusions": ["tabac","armes","fossiles","jeux","alcool"],
  "managementStyles": ["actif","passif"],
  "preferHedged": boolean,
  "method": "sharpe" | "hrp",
  "retroTilt": boolean
}`;

const SPEC_MAPPING_RULES = `- insurers : assureurs cités (« chez Generali », « sur du Spirica ») → leur nom tel qu'écrit. contracts : contrats cités (« Himalia », « Linxea Spirit 2 ») → leur nom tel qu'écrit. Ne jamais inventer un assureur ou un contrat qui n'est pas dans la demande.
- minAssets / maxAssets : nombre de LIGNES du portefeuille (« 5 à 8 supports », « une dizaine de lignes », « portefeuille concentré » → maxAssets 5).
- maxPerFund : poids maximum d'une ligne, en % (« pas plus de 20 % par fonds »).
- classTargets : répartition VOULUE par classe, en % (« 60 % actions / 40 % obligations » → {"actions":60,"obligations":40}). N'inclure que si la demande donne des poids.
- classBands : bornes et non répartition (« au moins 20 % d'obligations », « maximum 10 % d'immobilier ») → {"obligations":{"min":20}}, {"immobilier":{"max":10}}.
- Classes : "actions" ; "obligations"/"obligataire"/"taux" ; "monetaire"/"liquidités"/"cash" ; "diversifie"/"multi-actifs"/"flexible" ; "immobilier"/"SCPI"/"OPCI"/"pierre-papier" ; "alternatif"/"private equity"/"non coté"/"performance absolue" ; "fonds_euros"/"fonds en euros".
- geoTargets : zones que le portefeuille doit COUVRIR (« exposé Europe et émergents »).
- sriMax : risque maximal admis, 1 à 7 (« SRI 4 max », « pas au-delà de 4 sur 7 »).
- horizonYears : horizon du PORTEFEUILLE en années, quand il est donné comme une caractéristique du portefeuille et non du client.
- terMax : frais courants maximum, en % (« frais sous 1 % »).
- esg : « ESG »/« durable »/« ISR » → art8 ; « article 9 »/« impact » → art9 ; « labellisé » → labelise.
- managementStyles : « que des ETF »/« indiciel »/« passif » → ["passif"] ; « gestion active »/« conviction » → ["actif"].
- preferHedged : « couvert en euro »/« hedgé » → true.
- method : « HRP »/« parité de risque »/« budgets de risque » → "hrp" ; sinon ne rien mettre.
- retroTilt : « privilégier les fonds les mieux rémunérés »/« à rétrocession » → true.`;

/**
 * Prompt système du parseur de demande. Il exige DEUX objets distincts pour que
 * la validation puisse rester séparée : ce qui décrit le client ne doit pas
 * contaminer les réglages du portefeuille, et réciproquement.
 */
export function buildBriefSystemPrompt(): string {
  return `Tu es l'assistant d'un conseiller en gestion de patrimoine (CGP). On te donne une demande en français décrivant un dossier : un client, un portefeuille à construire, ou les deux. Tu dois en extraire ce qui est RÉELLEMENT ÉCRIT, sans rien inventer.

Réponds UNIQUEMENT avec un objet JSON à deux clés :
{
  "profile": ${PROFILE_JSON_SCHEMA},
  "portfolio": ${SPEC_JSON_SCHEMA}
}

Règles générales :
- N'inclus QUE les champs réellement présents dans la demande. Un champ absent est omis, jamais rempli d'une valeur par défaut.
- NE DÉDUIS RIEN d'un autre champ. En particulier : un profil de risque n'implique NI une tolérance aux pertes ("perte_max"), NI une réaction à une baisse ("reaction_baisse"), NI des classes d'actifs ("asset_classes"), NI des zones géographiques ("geographies") — ce sont des réponses du client, pas des conséquences. Une demande qui dit seulement « client prudent » ne renseigne que "risk_profile". Un champ vide est le résultat ATTENDU quand la demande est courte : le conseiller le complétera.
- "profile" décrit LE CLIENT (qui il est, ce qu'il veut, ce qu'il supporte). "portfolio" décrit LE PORTEFEUILLE (univers, structure, répartition, filtres). Une demande peut ne porter que l'un des deux : renvoie alors l'autre vide.
- Montants en euros → nombre (« 300 k€ » → 300000, « 1,2 M€ » → 1200000). Pourcentages → nombre (« 30 % » → 30).
- Pas d'explication, pas de texte hors JSON.

Règles de mapping du profil client :
${PROFILE_MAPPING_RULES}

Règles de mapping du portefeuille :
${SPEC_MAPPING_RULES}`;
}

/**
 * Validation dure de la sortie du modèle : chaque moitié passe par son propre
 * validateur (celui du profil client est déjà partagé avec le dépôt de
 * documents). Une réponse illisible donne un brief vide, jamais une exception.
 */
export function sanitizePortfolioBrief(raw: unknown): PortfolioBrief {
  if (!raw || typeof raw !== "object") return { profile: {}, portfolio: {} };
  const r = raw as Record<string, unknown>;
  return {
    profile: sanitizeClientProfile(r.profile),
    portfolio: sanitizePortfolioSpec(r.portfolio),
  };
}

/** true si la demande n'a rien produit d'exploitable (les deux moitiés vides). */
export function isBriefEmpty(b: PortfolioBrief): boolean {
  return Object.keys(b.profile).length === 0 && Object.keys(b.portfolio).length === 0;
}
