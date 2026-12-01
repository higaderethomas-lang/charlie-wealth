// ─── Politique du cabinet appliquée au travail ────────────────────────────────
//
// Charnière entre les réglages de « Mon cabinet » et ce qui est réellement
// construit et remis : l'univers de sélection d'un côté, les documents de
// l'autre. Module PUR — aucun accès réseau ni stockage, testable seul.
//
// UNE SEULE RÈGLE, valable partout ici : **la politique du cabinet resserre,
// elle n'élargit jamais**. Un plafond de frais maison de 2 % posé au-dessus
// d'un client à 1 % laisserait entrer des fonds que le recueil d'adéquation
// écarte : ce serait un réglage de confort qui affaiblit une contrainte
// réglementaire. Chaque combinaison ci-dessous prend donc la borne la plus
// étroite, jamais la dernière écrite.
//
// Ce qui est posé sur UN portefeuille précis, lui, prime sur la maison : un
// réglage de cabinet est un défaut, pas un verrou (cf. portfolioSpec, règle de
// préséance).

import {
  DEFAULT_NEXT_STEPS,
  blacklistedIsins,
  cabinetContactLines,
  cabinetLegalLine,
  type CabinetSettings,
  type CabinetUniverse,
  type DeckSectionKey,
} from "./cabinet";

// ─── Univers ──────────────────────────────────────────────────────────────────

/** Réglages de sélection déjà résolus (portefeuille, sinon profil client). */
export interface UniverseInputs {
  /** Frais courants max, en POURCENTAGE. */
  terMax: number | null;
  /** Plafond de SRI par support. */
  sriMax: number | null;
  esg: string | null;
  exclusions: string[];
  managementStyles: string[];
  /** ISIN écartés à la main par le conseiller. */
  excludedIsins: string[];
}

export interface EffectiveUniverse extends UniverseInputs {
  /** Encours minimum, en MILLIONS d'euros (null = seuil du moteur). */
  minAum: number | null;
  /** Ancienneté minimum, en années (null = seuil du moteur). */
  minTrackRecord: number | null;
}

/** La plus étroite de deux bornes hautes, en ignorant celles qui manquent. */
function plusBas(a: number | null, b: number | null): number | null {
  if (a == null) return b;
  if (b == null) return a;
  return Math.min(a, b);
}

/**
 * Superpose la politique du cabinet aux réglages du dossier.
 *
 * Deux cas ne se combinent pas par un `min` et sont tranchés explicitement :
 *
 *  - **durabilité** : « article 8 », « article 9 » et « labellisé » ne sont pas
 *    trois crans d'une même échelle (un fonds labellisé ISR n'est pas
 *    nécessairement article 8). Sans ordre, on ne peut pas dire lequel est le
 *    plus étroit : le choix EXPLICITE du dossier l'emporte, la maison ne
 *    s'applique qu'à défaut.
 *  - **style de gestion** : l'intersection, sauf si elle est vide. Un cabinet
 *    « que du passif » et un portefeuille « que de l'actif » ne se recoupent
 *    pas ; vider l'univers renverrait « aucun fonds » sans dire pourquoi, alors
 *    que la demande du dossier, elle, a été formulée pour ce dossier.
 */
export function tightenUniverse(base: UniverseInputs, cab: CabinetUniverse): EffectiveUniverse {
  const styles = (() => {
    if (cab.managementStyles.length === 0) return base.managementStyles;
    if (base.managementStyles.length === 0) return [...cab.managementStyles];
    const inter = base.managementStyles.filter((s) => (cab.managementStyles as string[]).includes(s));
    return inter.length ? inter : base.managementStyles;
  })();
  // 🛑 « indifferent » N'EST PAS UN CHOIX, c'est la valeur du profil client
  // quand la question n'a pas été posée (cf. EMPTY_PROFILE.esg). Lu comme une
  // exigence, il gagnait contre la politique du cabinet : un cabinet
  // « article 8 minimum » ne filtrait donc RIEN tant que le conseiller n'avait
  // pas coché la durabilité dans chaque dossier, ce qui vide le réglage de son
  // sens. Le silence retombe sur la maison, comme partout ailleurs ici.
  const esgDossier = base.esg && base.esg !== "indifferent" ? base.esg : null;
  return {
    terMax: plusBas(base.terMax, cab.terMax),
    sriMax: plusBas(base.sriMax, cab.sriMax),
    esg: esgDossier ?? cab.esg,
    exclusions: [...new Set([...base.exclusions, ...cab.exclusions])],
    managementStyles: styles,
    excludedIsins: [...new Set(base.excludedIsins.map((i) => i.toUpperCase()))],
    minAum: cab.minAum,
    minTrackRecord: cab.minTrackRecord,
  };
}

/**
 * Univers effectif d'une construction : réglages du dossier resserrés par la
 * politique du cabinet, liste noire comprise.
 *
 * La liste noire n'est PAS une préférence : elle rejoint les exclusions
 * manuelles du conseiller, celles que le moteur n'assouplit jamais, même quand
 * l'univers restant ne suffit plus à diversifier.
 */
export function effectiveUniverse(base: UniverseInputs, cab: CabinetSettings): EffectiveUniverse {
  const out = tightenUniverse(base, cab.universe);
  return {
    ...out,
    excludedIsins: [...new Set([...out.excludedIsins, ...blacklistedIsins(cab)])],
  };
}

/**
 * Résumé d'une ligne de la politique appliquée, pour que l'atelier DISE d'où
 * vient une contrainte que le conseiller n'a pas posée. Vide = rien à annoncer.
 */
export function describeUniversePolicy(u: CabinetUniverse): string[] {
  const bits: string[] = [];
  if (u.scope === "partenaires") bits.push("partenaires du cabinet");
  if (u.scope === "contrats") bits.push("contrats déclarés");
  if (u.terMax != null) bits.push(`frais ≤ ${String(u.terMax).replace(".", ",")} %`);
  if (u.sriMax != null) bits.push(`SRI ≤ ${u.sriMax}`);
  if (u.esg === "art8") bits.push("article 8 minimum");
  if (u.esg === "art9") bits.push("article 9");
  if (u.esg === "labelise") bits.push("supports labellisés");
  if (u.managementStyles.length === 1) bits.push(`gestion ${u.managementStyles[0]}`);
  if (u.minAum != null) bits.push(`encours ≥ ${u.minAum} M€`);
  if (u.minTrackRecord != null) bits.push(`ancienneté ≥ ${u.minTrackRecord} ans`);
  if (u.exclusions.length) bits.push(`exclusions : ${u.exclusions.join(", ")}`);
  if (u.blacklist.length) {
    bits.push(`${u.blacklist.length} support${u.blacklist.length > 1 ? "s" : ""} sur liste noire`);
  }
  return bits;
}

// ─── Documents ────────────────────────────────────────────────────────────────

/**
 * Ce qu'un deck doit savoir des réglages du cabinet. Voyage DANS la présentation
 * (cf. AllocationPresentation.doc) plutôt qu'en argument : les documents sont
 * aussi refabriqués côté serveur, depuis une présentation sérialisée, par la
 * page de résultat envoyée par mail — un argument s'y serait perdu en route.
 */
export interface DeckDoc {
  /** Mention de couverture. Chaîne vide = aucune mention. */
  confidential?: string;
  /** Mention du pied de page. Chaîne vide = aucune. */
  footerNote?: string;
  /** Étapes de la page de clôture (déjà résolues, jamais vides si présentes). */
  nextSteps?: string[];
  /** Coordonnées du conseiller, en clôture. */
  contactLines?: string[];
  /** Mentions légales du cabinet, sous les mentions du document. */
  legalLine?: string;
  /** Sections retirées du document. */
  hidden?: DeckSectionKey[];
}

/** Réglages de document du cabinet, prêts pour les decks. */
export function cabinetDeckDoc(cab: CabinetSettings, orgName?: string | null): DeckDoc {
  const d = cab.documents;
  const steps = d.nextSteps.map((s) => s.trim()).filter(Boolean);
  const contact = d.showContact ? cabinetContactLines(cab.identity) : [];
  const legal = d.showLegal ? cabinetLegalLine(cab.identity, orgName) : null;
  return {
    confidential: d.confidentialMention,
    footerNote: d.footerNote,
    nextSteps: steps.length ? steps : DEFAULT_NEXT_STEPS,
    contactLines: contact,
    legalLine: legal ?? undefined,
    hidden: [...d.hiddenSections],
  };
}

/** Mentions du cabinet à ajouter aux quatre mentions réglementaires. */
export function cabinetExtraDisclaimers(cab: CabinetSettings): string[] {
  return cab.documents.extraDisclaimers.map((s) => s.trim()).filter(Boolean);
}

/**
 * Pose les réglages du cabinet sur une présentation déjà construite.
 *
 * Le document est bâti côté serveur (route d'optimisation) ou reconstruit côté
 * client (curseurs du conseiller) : dans les deux cas, le serveur ne connaît pas
 * le cabinet, qui ne vit que dans le navigateur. On applique donc ici, à la
 * frontière, plutôt qu'en option de `buildPresentation` — appliqué aux deux
 * endroits, l'ajout de mentions se ferait deux fois sur le même document.
 *
 * Générique et non typé sur `AllocationPresentation` : la restitution importe
 * déjà le type `DeckDoc` de ce module, et se citer l'un l'autre pour un seul
 * champ ne vaut pas le nœud.
 */
export function withCabinetDocument<T extends { disclaimers: string[] }>(
  pres: T,
  cab: CabinetSettings,
  orgName?: string | null,
): T & { doc: DeckDoc } {
  const extra = cabinetExtraDisclaimers(cab);
  return {
    ...pres,
    doc: cabinetDeckDoc(cab, orgName),
    disclaimers: extra.length ? [...pres.disclaimers, ...extra] : pres.disclaimers,
  };
}

/** Une section est-elle portée par le document ? */
export function showsSection(doc: DeckDoc | undefined, key: DeckSectionKey): boolean {
  return !doc?.hidden?.includes(key);
}
