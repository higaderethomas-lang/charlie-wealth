// ─── Cabinet — partenariats assureurs, contrats et conventions de rétrocession ─
//
// Données STRUCTURELLES du cabinet (pas du client) : avec quels assureurs le
// CGP travaille, quels contrats il distribue, et ce que prévoient ses
// conventions de distribution. Saisies une fois dans l'onglet Cabinet,
// réutilisées partout — l'allocation n'a plus à demander « quel contrat ? »
// en saisie libre, et la rémunération estimée repose sur les vrais taux.
//
// Modèle des rétrocessions : CASCADE, comme les conventions réelles.
//  1. Exception par fonds (part des frais courants du fonds, ex 0,60) ;
//  2. sinon taux UC par défaut du contrat (ex 0,50 = « 50 % des frais de
//     gestion des UC ») ;
//  3. sinon estimation de place (cf. estimateRetrocession — ~50 % des frais
//     en gestion active, 0 sur l'indiciel).
// S'y ajoute la part des frais de gestion du CONTRAT (fraction d'encours/an,
// ex 0,005 = 0,50 %), identique pour toutes les lignes du contrat — elle ne
// départage donc pas les fonds entre eux, mais compte dans la rémunération.

interface FundRetroOverride {
  isin: string;
  /** Part des frais courants du fonds rétrocédée (0.6 = 60 %). */
  share: number;
}

/** Rétrocession libre : tout type de frais non couvert par les champs dédiés. */
interface CustomRetroFee {
  /** Intitulé libre (ex. « Commission sur encours SCPI »). */
  label: string;
  /** Taux en fraction (0.01 = 1 %) ; null tant que non renseigné. */
  rate: number | null;
}

export interface CabinetContract {
  /** Clé composite « Assureur::Contrat » (référencement de la base). */
  key: string;
  /**
   * Partenariat en vigueur. Un contrat désactivé n'est plus proposé nulle part
   * (univers, sélecteurs) mais GARDE sa convention : une gamme fermée à la
   * souscription se rouvre parfois, et retaper six taux pour cela n'a pas de
   * sens. Absent dans le stockage d'avant v3 → actif.
   */
  active: boolean;
  /** Contrat de référence du cabinet : proposé en tête des sélecteurs. */
  preferred: boolean;
  /** Part des frais de gestion du contrat reversée au cabinet (fraction d'encours/an, 0.005 = 0,50 %). */
  contractFeeShare: number | null;
  /** Part des frais courants des fonds (UC) rétrocédée (0.5 = 50 %). */
  ucRetroShare: number | null;
  /** Frais d'entrée reversés au cabinet (fraction des versements, une fois, 0.01 = 1 %). */
  entryFeeShare: number | null;
  /** Frais d'arbitrage reversés (fraction des montants arbitrés, 0.002 = 0,20 %). */
  arbitrageFeeShare: number | null;
  /** Rétrocession sur le fonds en euros (fraction d'encours euros/an). */
  eurosRetroShare: number | null;
  /** Autres rétrocessions, en saisie libre (intitulé + taux). */
  customFees: CustomRetroFee[];
  /** Exceptions par fonds (prioritaires sur ucRetroShare). */
  fundOverrides: FundRetroOverride[];
}

// ─── Identité du cabinet ──────────────────────────────────────────────────────
//
// Ce que le cabinet EST, par opposition à ce qu'il vend. Sert deux choses, et
// seulement deux : la ligne de mentions légales et le bloc de coordonnées portés
// par les documents remis au client. Rien ici n'entre dans un calcul.
//
// 🛑 Ces champs ne sont ni vérifiés ni complétés : un numéro ORIAS saisi faux
// s'imprimera faux. Le cabinet est seul responsable de ses mentions, Charlie ne
// les invente pas et n'en ajoute aucune de son côté.

/** Statuts réglementaires, tels qu'ils s'écrivent en pied de document. */
export const CABINET_STATUSES: { key: string; label: string; long: string }[] = [
  { key: "cif", label: "CIF", long: "Conseiller en investissements financiers" },
  { key: "coa", label: "COA", long: "Courtier en assurance" },
  { key: "iobsp", label: "IOBSP", long: "Intermédiaire en opérations de banque" },
  { key: "cip", label: "CIP", long: "Conseiller en investissements participatifs" },
  { key: "carte-t", label: "Carte T", long: "Transactions sur immeubles" },
];

export interface CabinetIdentity {
  /** Conseiller référent : signataire des documents. */
  advisorName: string;
  /** Fonction affichée sous le nom (« Conseiller en gestion de patrimoine »). */
  advisorRole: string;
  email: string;
  phone: string;
  /** Adresse postale, sur une ligne. */
  address: string;
  /** Numéro d'immatriculation ORIAS (8 chiffres). */
  orias: string;
  /** Statuts portés (clés de CABINET_STATUSES). */
  statuses: string[];
  /** Association professionnelle d'adhésion (CNCGP, ANACOFI…). */
  association: string;
  /** SIREN ou mention RCS, en saisie libre. */
  siren: string;
  /** Médiateur de la consommation compétent. */
  mediateur: string;
}

// ─── Politique d'univers ──────────────────────────────────────────────────────
//
// Les règles de sélection du cabinet, celles qui valent pour TOUS ses dossiers :
// « on ne loge pas au-dessus de 1,5 % de frais », « pas de fonds de moins de
// trois ans », « article 8 minimum ». Elles s'appliquent en plus du profil
// client et du cahier des charges du portefeuille, et TOUJOURS dans le sens
// restrictif : la politique du cabinet resserre, elle n'élargit jamais.
//
// Ce qui est posé sur un portefeuille précis prime — un réglage maison est un
// défaut de maison, pas un verrou.

/**
 * Périmètre de référencement des portefeuilles CONSTRUITS.
 *
 * Ne touche pas la recherche de fonds, qui a sa propre règle : elle borne déjà
 * ses résultats à la distribution du cabinet, avec une sortie par recherche
 * (« voir tout l'univers »). Deux écrans, deux gestes ; les mêler ferait qu'un
 * réglage posé pour une proposition changerait aussi ce qu'on voit en cherchant.
 */
export type UniverseScope = "libre" | "partenaires" | "contrats";

export const UNIVERSE_SCOPES: { key: UniverseScope; label: string; hint: string }[] = [
  { key: "libre", label: "Tout l'univers", hint: "Aucune restriction de référencement." },
  { key: "partenaires", label: "Partenaires", hint: "Les contrats des assureurs partenaires." },
  { key: "contrats", label: "Contrats déclarés", hint: "Les seuls contrats déclarés et distribués." },
];

export interface CabinetUniverse {
  /** Périmètre de référencement retenu à défaut de choix sur le portefeuille. */
  scope: UniverseScope;
  /** Frais courants maximum, en POURCENTAGE (1.5 = 1,5 %). */
  terMax: number | null;
  /** Plafond de SRI par support (1 à 7). */
  sriMax: number | null;
  /** Exigence de durabilité minimale. */
  esg: "art8" | "art9" | "labelise" | null;
  /** Exclusions sectorielles de place du cabinet (clés de SPEC_EXCLUSIONS). */
  exclusions: string[];
  /** Styles de gestion admis. Vide = les deux. */
  managementStyles: ("actif" | "passif")[];
  /** Encours minimum d'un support, en MILLIONS d'euros. */
  minAum: number | null;
  /** Ancienneté minimum d'un support, en années. */
  minTrackRecord: number | null;
  /** ISIN que le cabinet ne propose jamais, quoi qu'il arrive. */
  blacklist: string[];
}

// ─── Documents remis au client ────────────────────────────────────────────────
//
// De quoi personnaliser ce qui sort de Charlie sans toucher à la charte : ce
// qu'on montre, ce qu'on écrit en pied, et les mentions du cabinet. La forme des
// slides, elle, reste décidée dans lib/pptx (cf. design.md).

/** Sections des documents que le cabinet peut retirer. Le reste (couverture,
 *  allocation, supports retenus) fait le document : rien à en retirer. */
export type DeckSectionKey =
  | "projets" | "exposition" | "risque" | "correlation" | "historique" | "roles" | "etapes";

export const DECK_SECTIONS: { key: DeckSectionKey; label: string; hint: string }[] = [
  { key: "projets", label: "Projets du client", hint: "Objectifs chiffrés et probabilité d'atteinte." },
  { key: "exposition", label: "Exposition réelle", hint: "Répartition géographique et sectorielle par transparence." },
  { key: "risque", label: "Profil de risque", hint: "Répartition des SRI et des articles SFDR." },
  { key: "correlation", label: "Corrélation des supports", hint: "Matrice des corrélations deux à deux." },
  { key: "historique", label: "Historique", hint: "Back-test du portefeuille face à son indice." },
  { key: "roles", label: "Rôle de chaque support", hint: "Une phrase par ligne du portefeuille." },
  { key: "etapes", label: "Prochaines étapes", hint: "La frise de clôture. Les mentions restent." },
];

/** Les trois étapes de clôture, quand le cabinet n'écrit pas les siennes. */
export const DEFAULT_NEXT_STEPS = [
  "Nous échangeons sur cette proposition",
  "Vous validez le dossier",
  "Nous mettons en place, puis nous suivons",
];

export interface CabinetDocuments {
  /** Mention en haut de couverture. Vide = aucune. */
  confidentialMention: string;
  /** Mention du pied de page, sur toutes les slides. Vide = aucune. */
  footerNote: string;
  /** Sections retirées des documents. */
  hiddenSections: DeckSectionKey[];
  /** Étapes de la page de clôture. Vide = DEFAULT_NEXT_STEPS. */
  nextSteps: string[];
  /**
   * Mentions du cabinet, AJOUTÉES aux quatre mentions réglementaires du
   * document. Ces quatre-là ne se retirent pas : elles portent une obligation,
   * pas une préférence de présentation.
   */
  extraDisclaimers: string[];
  /** Porter les coordonnées du conseiller sur la page de clôture. */
  showContact: boolean;
  /** Porter les mentions légales du cabinet sous les mentions du document. */
  showLegal: boolean;
}

export interface CabinetSettings {
  /** Assureurs partenaires (mêmes valeurs que le référencement). */
  insurers: string[];
  /** Contrats distribués, avec leur convention. */
  contracts: CabinetContract[];
  /** Identité et mentions légales, portées par les documents. */
  identity: CabinetIdentity;
  /** Règles de sélection valables pour tous les dossiers du cabinet. */
  universe: CabinetUniverse;
  /** Réglages des documents remis au client. */
  documents: CabinetDocuments;
  /**
   * Honoraire de conseil PONCTUEL facturé au client (€, hors rétrocession) —
   * bilan patrimonial, mission de conseil. 100 % revenu cabinet, en SUS des
   * frais du contrat. Politique par défaut du cabinet, surchargeable par étude.
   */
  honoraireForfait: number | null;
  /**
   * Honoraire de conseil RÉCURRENT (fraction de l'encours/an, 0.005 = 0,50 %/an) —
   * suivi annuel, mandat de conseil. 100 % revenu cabinet, facturé en SUS.
   */
  honoraireAnnuel: number | null;
}

export const EMPTY_IDENTITY: CabinetIdentity = {
  advisorName: "",
  advisorRole: "",
  email: "",
  phone: "",
  address: "",
  orias: "",
  statuses: [],
  association: "",
  siren: "",
  mediateur: "",
};

export const EMPTY_UNIVERSE: CabinetUniverse = {
  scope: "libre",
  terMax: null,
  sriMax: null,
  esg: null,
  exclusions: [],
  managementStyles: [],
  minAum: null,
  minTrackRecord: null,
  blacklist: [],
};

/** Réglages de document par défaut : ce que produisait Charlie avant qu'on
 *  puisse les régler. Un cabinet qui n'ouvre jamais cette section garde
 *  exactement les documents qu'il connaît. */
export const DEFAULT_DOCUMENTS: CabinetDocuments = {
  confidentialMention: "CONFIDENTIEL",
  footerNote: "Document confidentiel",
  hiddenSections: [],
  nextSteps: [],
  extraDisclaimers: [],
  showContact: true,
  showLegal: true,
};

export const EMPTY_CABINET: CabinetSettings = {
  insurers: [],
  contracts: [],
  identity: EMPTY_IDENTITY,
  universe: EMPTY_UNIVERSE,
  documents: DEFAULT_DOCUMENTS,
  honoraireForfait: null,
  honoraireAnnuel: null,
};

export function emptyContract(key: string): CabinetContract {
  return {
    key,
    active: true,
    preferred: false,
    contractFeeShare: null,
    ucRetroShare: null,
    entryFeeShare: null,
    arbitrageFeeShare: null,
    eurosRetroShare: null,
    customFees: [],
    fundOverrides: [],
  };
}

/**
 * Complète un contrat stocké avant l'ajout des nouveaux types de rétrocession
 * (frais d'entrée, arbitrage, fonds euros, saisie libre) : les champs absents
 * du localStorage reçoivent leur valeur vide au lieu de rester `undefined`.
 */
export function normalizeContract(c: Partial<CabinetContract> & { key: string }): CabinetContract {
  return {
    ...emptyContract(c.key),
    ...c,
    // 🛑 Le seul champ dont l'absence NE VAUT PAS la valeur vide : un contrat
    // stocké avant v3 n'a pas de drapeau `active`, et le lire comme « inactif »
    // retirerait d'un coup tous les contrats déjà déclarés de l'univers.
    active: c.active !== false,
    preferred: c.preferred === true,
    fundOverrides: c.fundOverrides ?? [],
    customFees: c.customFees ?? [],
  };
}

// ─── localStorage (même pattern que le profil client) ────────────────────────

const STORAGE_KEY = "charlie_cabinet_settings";
// v2 : les contrats sont ajoutés un à un via la recherche — fin du rattachement
// d'office de tout le catalogue d'un assureur partenaire.
// v3 : identité et mentions, politique d'univers, réglages des documents, et
// deux drapeaux par contrat (actif, contrat de référence). Les réglages absents
// d'un stockage v2 reçoivent leur défaut, qui reproduit le comportement d'avant.
const STORAGE_VERSION = 3;
/** Événement interne (même onglet) : storage ne se déclenche que cross-onglet. */
export const CABINET_EVENT = "charlie:cabinet";

export function loadStoredCabinet(): CabinetSettings {
  if (typeof window === "undefined") return EMPTY_CABINET;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_CABINET;
    const { v, ...parsed } = JSON.parse(raw) as Partial<CabinetSettings> & { v?: number };
    // Contrats saisis avant l'ajout des nouveaux types de rétrocession.
    const contracts = (parsed.contracts ?? []).map(normalizeContract);
    return {
      ...EMPTY_CABINET,
      ...parsed,
      // Les trois volets ajoutés en v3 : fusionnés champ à champ, jamais
      // remplacés en bloc. Un `{ ...EMPTY, ...parsed }` de premier niveau
      // laisserait `documents` à `undefined` sur un stockage v2, et le premier
      // lecteur du réglage planterait sur un objet absent.
      identity: { ...EMPTY_IDENTITY, ...(parsed.identity ?? {}) },
      universe: { ...EMPTY_UNIVERSE, ...(parsed.universe ?? {}) },
      documents: { ...DEFAULT_DOCUMENTS, ...(parsed.documents ?? {}) },
      // Avant v2, TOUS les contrats d'un assureur partenaire étaient rattachés
      // d'office (convention vierge) : on ne garde que ceux réellement
      // renseignés. À partir de v2, chaque contrat listé a été choisi par le
      // CGP — on les conserve tels quels, même vierges.
      contracts: v == null ? contracts.filter(hasAnyConvention) : contracts,
    };
  } catch {
    return EMPTY_CABINET;
  }
}

export function saveStoredCabinet(c: CabinetSettings): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...c, v: STORAGE_VERSION }));
  // Prévient le fournisseur de cabinet dans le MÊME onglet (storage est cross-onglet) :
  // recherche, portefeuilles, frais et pastille du rail se resynchronisent en direct.
  window.dispatchEvent(new CustomEvent(CABINET_EVENT));
}

// ─── Résolution de la cascade ─────────────────────────────────────────────────

/** Convention du contrat `key`, ou null si le cabinet ne l'a pas renseignée. */
export function cabinetContract(
  cab: CabinetSettings,
  key: string,
): CabinetContract | null {
  return cab.contracts.find((c) => c.key === key) ?? null;
}

/**
 * Part des frais courants rétrocédée pour un fonds donné : exception par fonds,
 * sinon taux UC par défaut du contrat, sinon `null` (l'appelant retombe alors
 * sur l'estimation de place).
 */
export function resolveUcRetroShare(
  contract: CabinetContract | null,
  isin: string,
): number | null {
  if (!contract) return null;
  const ov = contract.fundOverrides.find(
    (o) => o.isin.toUpperCase() === isin.toUpperCase(),
  );
  if (ov) return ov.share;
  return contract.ucRetroShare;
}

/**
 * Rétrocession UC d'un fonds (fraction d'encours/an) via la cascade :
 * part résolue × frais courants du fonds — ou `fallback` (estimation de place)
 * quand la convention ou les frais manquent. La part contrat
 * (`contractFeeShare`) n'est PAS incluse ici : elle est uniforme sur le
 * contrat et s'ajoute au niveau du portefeuille.
 */
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/**
 * Contrats d'un assureur proposables à l'ajout dans l'onglet Cabinet :
 * référencés chez `company`, pas encore rattachés au cabinet, filtrés par la
 * recherche (casse et accents ignorés), tronqués à `limit`. Les contrats sont
 * ajoutés un à un — certains assureurs en référencent soixante, tout afficher
 * d'office rendait la page illisible. Exportée pour être testée isolément.
 */
export function searchInsurerContracts<T extends { company: string; key: string }>(
  referenced: T[],
  company: string,
  existingKeys: Set<string>,
  query: string,
  limit = 8,
): T[] {
  const q = norm(query.trim());
  return referenced
    .filter((o) => o.company === company && !existingKeys.has(o.key))
    .filter((o) => q === "" || norm(o.key).includes(q))
    .sort((a, b) => a.key.localeCompare(b.key, "fr"))
    .slice(0, limit);
}

/** Vrai si au moins un taux (ou une exception) est renseigné sur la convention. */
export function hasAnyConvention(contract: CabinetContract | null): boolean {
  if (!contract) return false;
  return (
    contract.contractFeeShare != null ||
    contract.ucRetroShare != null ||
    contract.entryFeeShare != null ||
    contract.arbitrageFeeShare != null ||
    contract.eurosRetroShare != null ||
    contract.customFees.some((f) => f.rate != null) ||
    contract.fundOverrides.length > 0
  );
}

// ─── Ce que le cabinet dit de lui sur un document ─────────────────────────────

/** Libellé court d'un statut réglementaire (« CIF »), ou la clé si inconnue. */
function statusLabel(key: string): string {
  return CABINET_STATUSES.find((s) => s.key === key)?.label ?? key;
}

/**
 * Ligne de mentions légales du cabinet : « Cabinet X · SIREN 123 · CIF, COA ·
 * ORIAS n° 12345678 · adhérent CNCGP · Médiateur … ».
 *
 * Montée des SEULS champs renseignés, dans cet ordre. Un cabinet qui n'a saisi
 * que son ORIAS obtient une ligne d'un segment, pas un gabarit à trous. `null`
 * quand rien n'est renseigné : le document n'a alors pas de ligne vide à porter.
 */
export function cabinetLegalLine(id: CabinetIdentity, orgName?: string | null): string | null {
  const parts: string[] = [];
  const name = (orgName ?? "").trim();
  if (name) parts.push(name);
  if (id.siren.trim()) parts.push(id.siren.trim());
  if (id.address.trim()) parts.push(id.address.trim());
  if (id.statuses.length) parts.push(id.statuses.map(statusLabel).join(", "));
  if (id.orias.trim()) parts.push(`ORIAS n° ${id.orias.trim()}`);
  if (id.association.trim()) parts.push(`adhérent ${id.association.trim()}`);
  if (id.mediateur.trim()) parts.push(`Médiateur : ${id.mediateur.trim()}`);
  return parts.length ? parts.join(" · ") : null;
}

/** Bloc de coordonnées du conseiller (nom, fonction, téléphone, e-mail), ou
 *  null si le cabinet n'a renseigné aucun des quatre. */
export function cabinetContactLines(id: CabinetIdentity): string[] {
  const head = [id.advisorName.trim(), id.advisorRole.trim()].filter(Boolean).join(", ");
  const tail = [id.phone.trim(), id.email.trim()].filter(Boolean).join("   ·   ");
  return [head, tail].filter(Boolean);
}

// ─── Partenariats : ce qui est réellement distribué ───────────────────────────

/** Contrats du cabinet dont le partenariat est en vigueur. */
function activeContracts(cab: CabinetSettings): CabinetContract[] {
  return cab.contracts.filter((c) => c.active);
}

/**
 * Périmètre de référencement que la politique du cabinet impose par défaut.
 *
 * `contrats` sans aucun contrat actif retombe sur les assureurs partenaires, et
 * `partenaires` sans partenaire retombe sur l'univers libre : une politique qui
 * viderait l'univers ne construirait plus rien, et un écran qui ne construit
 * plus n'apprend au conseiller ni pourquoi ni où le corriger.
 */
export function cabinetScope(cab: CabinetSettings): { insurers: string[]; contracts: string[] } {
  const vide = { insurers: [], contracts: [] };
  if (cab.universe.scope === "libre") return vide;
  if (cab.universe.scope === "contrats") {
    const keys = activeContracts(cab).map((c) => c.key);
    if (keys.length) return { insurers: [], contracts: keys };
  }
  return cab.insurers.length ? { insurers: cab.insurers, contracts: [] } : vide;
}

/** ISIN de la liste noire, normalisés (majuscules, sans doublon). */
export function blacklistedIsins(cab: CabinetSettings): string[] {
  return [...new Set(cab.universe.blacklist.map((i) => i.trim().toUpperCase()).filter(Boolean))];
}

/** Vrai dès qu'un réglage d'univers est posé (pastille des sections repliées). */
export function hasUniversePolicy(u: CabinetUniverse): boolean {
  return (
    u.scope !== "libre" ||
    u.terMax != null ||
    u.sriMax != null ||
    u.esg != null ||
    u.exclusions.length > 0 ||
    u.managementStyles.length > 0 ||
    u.minAum != null ||
    u.minTrackRecord != null ||
    u.blacklist.length > 0
  );
}

/** Vrai dès qu'un champ d'identité est renseigné. */
export function hasIdentity(id: CabinetIdentity): boolean {
  return Object.values(id).some((v) => (Array.isArray(v) ? v.length > 0 : String(v).trim() !== ""));
}

/** Vrai dès qu'un réglage de document s'écarte du défaut. */
export function hasDocumentPolicy(d: CabinetDocuments): boolean {
  return (
    d.confidentialMention !== DEFAULT_DOCUMENTS.confidentialMention ||
    d.footerNote !== DEFAULT_DOCUMENTS.footerNote ||
    d.hiddenSections.length > 0 ||
    d.nextSteps.length > 0 ||
    d.extraDisclaimers.length > 0 ||
    !d.showContact ||
    !d.showLegal
  );
}

export function resolveFundRetrocession(
  contract: CabinetContract | null,
  isin: string,
  fundFees: number | null,
  fallback: number | null,
): number | null {
  const share = resolveUcRetroShare(contract, isin);
  if (share == null || fundFees == null) return fallback;
  return share * fundFees;
}
