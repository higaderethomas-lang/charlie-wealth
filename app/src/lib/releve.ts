// Extraction des positions d'un relevé de situation d'assureur (texte de PDF).
// Cœur PUR de l'onglet « Analyse de l'existant » :
// on n'interprète PAS la mise en page (chaque assureur a la sienne, elle change)
// mais des INVARIANTS — un ISIN valide (clé Luhn) et les montants qui l'entourent
// sur la même ligne.

/** ISIN candidat : 2 lettres pays + 9 alphanumériques + 1 chiffre de contrôle. */
const ISIN_SCAN_RE = /\b([A-Z]{2}[A-Z0-9]{9}\d)\b/g;

/**
 * Vrai ISIN = clé de contrôle mod-10 (Luhn sur lettres→chiffres, A=10…Z=35).
 * Écarte les faux positifs du regex (codes internes assureur, n° de contrat).
 */
export function isValidIsin(isin: string): boolean {
  if (!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(isin)) return false;
  let digits = "";
  for (const ch of isin) {
    if (ch >= "0" && ch <= "9") digits += ch;
    else digits += String(ch.charCodeAt(0) - 55);
  }
  let total = 0;
  const rev = digits.split("").reverse();
  for (let i = 0; i < rev.length; i++) {
    let n = Number(rev[i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    total += n;
  }
  return total % 10 === 0;
}

/**
 * Montant au format français : « 12 345,67 », « 1.234,56 € », espaces insécables
 * (U+00A0/U+202F) compris. Retourne la valeur en euros, ou null.
 */
export function parseFrenchAmount(raw: string): number | null {
  const cleaned = raw
    .replace(/[  \s]/g, "")
    .replace(/€|EUR/gi, "")
    .replace(/\./g, "")
    .replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

// Nombre « à la française » sur une ligne de relevé (avec ou sans décimales).
const AMOUNT_SCAN_RE = /-?\d{1,3}(?:[  \s.]\d{3})+(?:,\d{1,4})?(?:\s*(?:€|EUR))?|-?\d+(?:,\d{1,4})?(?:\s*(?:€|EUR))?/g;

/**
 * Un document dont AUCUNE position ne porte de montant n'est pas un relevé de
 * situation : c'est typiquement une annexe de frais/performances (loi PACTE)
 * qui liste des supports avec des pourcentages. Sert à avertir l'utilisateur
 * qu'il a déposé le mauvais document.
 */
export function looksLikeFeeDocument(positions: ExtractedPosition[]): boolean {
  return positions.length > 0 && positions.every((p) => p.amount === null);
}

/** Ligne extraite d'un relevé : une position candidate. */
export interface ExtractedPosition {
  isin: string;
  /** Libellé best-effort (texte avant l'ISIN sur la ligne, sinon après). */
  label: string;
  /** Montant retenu (le plus grand nombre de la ligne — heuristique : la valeur
   *  de la position domine VL et nombre de parts). Éditable dans l'UI. */
  amount: number | null;
}

// Libellé plausible : au moins 3 lettres, pas un en-tête de colonne.
const HEADER_WORDS = /\b(isin|code|libell[ée]|support|valeur|montant|part|quantit[ée]|unit[ée]s?)\b/i;

/**
 * ANONYMISATION déterministe d'un libellé : le seul texte libre qui sorte d'un
 * relevé est le libellé de la ligne de support — on y masque tout ce qui
 * pourrait identifier le client si l'assureur le fait figurer sur la ligne :
 *   - suites de ≥ 5 chiffres (n° d'adhérent/contrat — jamais un nom de fonds ;
 *     les millésimes type « Horizon 2030 » font 4 chiffres et sont préservés),
 *   - adresses e-mail,
 *   - civilités suivies d'un nom (« M. Dupont », « Madame Martin »).
 * Le reste du document (état civil, adresse…) n'est JAMAIS extrait : seules
 * les lignes porteuses d'un ISIN valide sont lues.
 */
export function scrubLabel(label: string): string {
  return label
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "•")
    .replace(/\b(?:M\.|Mr|Mme|Mlle|Monsieur|Madame|Mademoiselle)\s+[A-ZÀ-Ý][\wÀ-ÿ'-]*/g, "•")
    .replace(/\d{5,}/g, "•")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function plausibleLabel(s: string): string {
  const t = scrubLabel(
    s
      // Résidus de colonnes chiffrées retirées (montants/perf) : « % » et symboles
      // monétaires isolés ne font jamais partie d'un nom de fonds.
      .replace(/[%€]/g, " ")
      .replace(/\s{2,}/g, " ")
      .replace(/^[\s.·–—|-]+|[\s.·–—|:-]+$/g, "")
      .trim(),
  );
  if (t.length < 4 || !/[A-Za-zÀ-ÿ]{3}/.test(t) || HEADER_WORDS.test(t)) return "";
  return t.slice(0, 120);
}

/**
 * Meilleur montant d'une ligne : plus grand nombre ≥ 1 hors pourcentages
 * (perfs/frais), en ne retenant que les nombres À DÉCIMALES dès qu'il en
 * existe (les entiers secs appartiennent aux libellés : « S&P 500 »).
 */
function lineAmount(line: string): number | null {
  const candidates: { v: number; decimal: boolean }[] = [];
  AMOUNT_SCAN_RE.lastIndex = 0;
  let am: RegExpExecArray | null;
  while ((am = AMOUNT_SCAN_RE.exec(line)) !== null) {
    if (!am[0].trim()) continue;
    if (/^\s*%/.test(line.slice(am.index + am[0].length))) continue;
    const v = parseFrenchAmount(am[0]);
    if (v !== null && v >= 1) candidates.push({ v, decimal: /,\d/.test(am[0]) });
  }
  const pool = candidates.some((c) => c.decimal)
    ? candidates.filter((c) => c.decimal)
    : candidates;
  return pool.length ? Math.max(...pool.map((c) => c.v)) : null;
}

/**
 * Meilleur montant À DÉCIMALES d'une ligne (valorisation « à la française »),
 * hors pourcentages. Contrairement à `lineAmount`, N'ACCEPTE PAS les entiers
 * secs : sur une ligne SANS ISIN, un entier isolé appartient presque toujours au
 * libellé (« S&P 500 », « Horizon 2030 ») — exiger une décimale évite de prendre
 * un millésime pour un montant. Retourne le plus grand montant décimal, ou null.
 */
function decimalLineAmount(line: string): number | null {
  const vals: number[] = [];
  AMOUNT_SCAN_RE.lastIndex = 0;
  let am: RegExpExecArray | null;
  while ((am = AMOUNT_SCAN_RE.exec(line)) !== null) {
    if (!am[0].trim()) continue;
    if (/^\s*%/.test(line.slice(am.index + am[0].length))) continue;
    if (!/,\d/.test(am[0])) continue; // décimales obligatoires
    const v = parseFrenchAmount(am[0]);
    if (v !== null && v >= 1) vals.push(v);
  }
  return vals.length ? Math.max(...vals) : null;
}

// En-tête d'une colonne de VALORISATION (ce que vaut la position), par opposition
// aux colonnes VL/quantité/perf. Sert à choisir le bon montant quand le document
// est colonné (Excel/CSV, PDF bien aligné) — plus fiable que « le plus grand décimal ».
const VALO_HEADER_RE = /valorisation|contre[-\s]?valeur|valeur de rachat|valeur atteinte|montant|\bsolde\b|[ée]pargne\s+(?:acquise|constitu|atteinte)/i;
// Colonnes à NE PAS confondre avec la valorisation (même si « valeur » apparaît).
const VALO_EXCLUDE_RE = /liquidative|\bvl\b|quantit|parts?\b|nombre|cours\b|pourcentage|%/i;

/**
 * Index de la colonne de valorisation d'après la ligne d'en-tête (cellules jointes
 * par double espace, comme le reconstruit pdfToLines/csvToText/rowsToText), ou null.
 * On ne considère QUE des lignes d'en-tête (sans ISIN) pour ne pas prendre une
 * cellule de données pour un en-tête. Pur → testable.
 */
function detectValorisationColumn(text: string): number | null {
  for (const line of (text || "").split(/\r?\n/)) {
    ISIN_SCAN_RE.lastIndex = 0;
    if (ISIN_SCAN_RE.test(line)) continue; // une vraie ligne d'en-tête n'a pas d'ISIN
    const cells = line.split(/\s{2,}/);
    if (cells.length < 2) continue;
    for (let i = 0; i < cells.length; i++) {
      if (VALO_HEADER_RE.test(cells[i]) && !VALO_EXCLUDE_RE.test(cells[i])) return i;
    }
  }
  return null;
}

/** Montant de la cellule à l'index `col` d'une ligne (décimales d'abord), ou null. */
function columnAmount(line: string, col: number): number | null {
  const cells = line.split(/\s{2,}/);
  if (col < 0 || col >= cells.length) return null;
  return decimalLineAmount(cells[col]) ?? lineAmount(cells[col]);
}

/** Position candidate détectée par son NOM (aucun ISIN sur la ligne). */
export interface NamedPosition {
  /** Libellé nettoyé/anonymisé, à résoudre en base par recherche floue. */
  label: string;
  /** Montant à décimales retenu (valorisation). */
  amount: number;
}

/**
 * Positions détectées PAR LE NOM : lignes portant un libellé de fonds plausible
 * et un montant à décimales, mais SANS ISIN (relevés qui ne colonnent pas l'ISIN,
 * fonds euros). Le NOM sera ensuite résolu en base par recherche floue côté route
 * (inv_resolve_funds_by_name) — un seuil de confiance y écarte les faux positifs :
 * cette extraction peut donc être permissive, la base tranche. On écarte quand même
 * les lignes de total et d'en-tête, et on exige un libellé d'au moins 6 lettres.
 * Les libellés répétés (multi-poches) sont fusionnés en sommant. Fonction PURE.
 */
export function extractNamedPositions(text: string): NamedPosition[] {
  const byName = new Map<string, NamedPosition>();
  const valoCol = detectValorisationColumn(text);
  for (const line of (text || "").split(/\r?\n/)) {
    ISIN_SCAN_RE.lastIndex = 0;
    if (ISIN_SCAN_RE.test(line)) continue;                       // lignes à ISIN : traitées ailleurs
    if (TOTAL_LINE_RE.test(line) || TOTAL_EXCLUDE_RE.test(line)) continue; // totaux/frais/versements
    // Montant : la colonne de valorisation si le document est colonné, sinon le
    // plus grand décimal de la ligne (repli).
    const amount = (valoCol !== null ? columnAmount(line, valoCol) : null) ?? decimalLineAmount(line);
    if (amount === null) continue;
    // Isole le libellé : on retire les nombres (montants, quantités, VL) de la ligne.
    const label = plausibleLabel(line.replace(AMOUNT_SCAN_RE, " "));
    const norm = normalizeLabel(label);
    if (norm.length < 6) continue;
    const prev = byName.get(norm);
    if (prev) prev.amount += amount;
    else byName.set(norm, { label, amount });
  }
  return Array.from(byName.values());
}

/** Normalisation de libellé pour l'appariement par nom (2nde passe). */
function normalizeLabel(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

/**
 * Extrait les positions d'un texte de relevé, ligne à ligne.
 * Une même ligne peut porter VL + parts + montant : on retient le PLUS GRAND
 * nombre ≥ 1 (best-effort, corrigeable à l'écran). Les occurrences répétées
 * d'un ISIN (multi-poches d'un même support) sont fusionnées en sommant.
 *
 * `accept` décide quels codes sont des supports : par défaut un ISIN à clé
 * valide. La route y ajoute les codes CONNUS en base dont la clé est fausse
 * (260 des 447 SCPI en portent un, cf. `extractUnverifiedCodes`).
 */
export function extractPositions(
  text: string,
  accept: (code: string) => boolean = isValidIsin,
): ExtractedPosition[] {
  const byIsin = new Map<string, ExtractedPosition>();
  const lines = (text || "").split(/\r?\n/);
  // Colonne de valorisation détectée à l'en-tête (documents colonnés) : quand elle
  // existe, elle prime sur l'heuristique « plus grand décimal » (VL/parts écartées).
  const valoCol = detectValorisationColumn(text);
  for (const line of lines) {
    ISIN_SCAN_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = ISIN_SCAN_RE.exec(line)) !== null) {
      const isin = m[1];
      if (!accept(isin)) continue;

      const before = plausibleLabel(line.slice(0, m.index));
      const after = plausibleLabel(
        (line.slice(m.index + isin.length).trim().split(/\s{2,}/)[0] ?? ""),
      );
      const label = before || after;

      // Montants de la ligne HORS l'ISIN lui-même (sa terminaison numérique
      // matcherait le scan). On masque l'ISIN avant de chercher. Deux pièges
      // rencontrés sur relevés réels :
      //   - un nombre suivi de « % » est une performance ou des frais, JAMAIS
      //     un montant (annexes loi PACTE : « MSCI World … 11,32% ») ;
      //   - les libellés portent des entiers secs (« S&P 500 », « Horizon
      //     2030 ») : dès qu'un nombre À DÉCIMALES existe sur la ligne, seuls
      //     les nombres à décimales sont candidats (les colonnes chiffrées des
      //     relevés — VL, valorisation — sont toujours décimales).
      const masked = line.slice(0, m.index) + " ".repeat(isin.length) + line.slice(m.index + isin.length);
      // Colonne de valorisation si le document est colonné, sinon plus grand
      // montant de la ligne (ISIN masqué pour ne pas capter sa terminaison numérique).
      const amount = (valoCol !== null ? columnAmount(line, valoCol) : null) ?? lineAmount(masked);

      const prev = byIsin.get(isin);
      if (prev) {
        if (amount !== null) prev.amount = (prev.amount ?? 0) + amount;
        if (!prev.label && label) prev.label = label;
      } else {
        byIsin.set(isin, { isin, label, amount });
      }
    }
  }

  // 2nde passe — APPARIEMENT PAR NOM : certains relevés (ex. Afer trimestriel)
  // séparent la synthèse chiffrée (noms + montants, SANS ISIN) de l'annexe
  // performances (ISIN + noms, SANS montants). Pour chaque position restée sans
  // montant, on cherche son libellé sur les lignes dépourvues d'ISIN et on y
  // prend le meilleur montant (mêmes gardes : pas de %, décimales d'abord).
  const missing = Array.from(byIsin.values()).filter(
    (p) => p.amount === null && normalizeLabel(p.label).length >= 6,
  );
  if (missing.length > 0) {
    for (const line of lines) {
      ISIN_SCAN_RE.lastIndex = 0;
      if (ISIN_SCAN_RE.test(line)) continue; // lignes à ISIN : déjà traitées
      const norm = normalizeLabel(line);
      for (const p of missing) {
        if (p.amount !== null || !norm.includes(normalizeLabel(p.label))) continue;
        const v = (valoCol !== null ? columnAmount(line, valoCol) : null) ?? lineAmount(line);
        if (v !== null) p.amount = v;
      }
    }
  }

  return Array.from(byIsin.values());
}

/**
 * Lignes portant un code au FORMAT d'un ISIN dont la clé de contrôle est fausse.
 *
 * Elles étaient écartées en silence. Or 260 des 447 SCPI du catalogue sont
 * enregistrées sous un tel code (`SCPI00003809`, et même `FR0013251598` pour
 * Corum Origin, dont la clé ne tombe pas juste) : un relevé qui le reprend
 * perdait la ligne sans rien dire. La route confronte ces codes à la base — une
 * égalité EXACTE avec un code connu suffit, la clé ne sert qu'à écarter le bruit
 * d'un code qu'on ne connaît pas — et signale ceux qui restent inconnus.
 *
 * Seules les lignes SANS ISIN valide sont lues : un n° de contrat imprimé à côté
 * d'un vrai ISIN ne doit pas devenir une seconde position. Fonction PURE.
 */
export function extractUnverifiedCodes(text: string): ExtractedPosition[] {
  const lines = (text || "").split(/\r?\n/).filter((line) => {
    ISIN_SCAN_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = ISIN_SCAN_RE.exec(line)) !== null) if (isValidIsin(m[1])) return false;
    return true;
  });
  return extractPositions(lines.join("\n"), (code) => !isValidIsin(code));
}

/**
 * Lignes à code inconnu qui méritent d'être SIGNALÉES : un montant positif et un
 * libellé lisible. Un code isolé sans montant (n° d'adhérent, de contrat) n'est
 * pas une ligne de support perdue, il ne se signale pas. Fonction PURE.
 */
export function unrecognizedCodedLines(
  candidates: ExtractedPosition[],
  knownCodes: Set<string>,
): ExtractedPosition[] {
  return candidates.filter(
    (c) => !knownCodes.has(c.isin) && c.amount !== null && c.amount > 0 && normalizeLabel(c.label).length >= 3,
  );
}

// ── Lecture IA (Claude Vision) : validation + fusion avec la regex ──────────
// La regex ne lit pas les PDF scannés et éclate parfois les lignes/colonnes.
// On double donc la lecture des PDF par le modèle, mais SANS lui faire aveugle
// confiance : sa sortie repasse par la clé Luhn (anti-hallucination) puis est
// FUSIONNÉE avec la regex (union par ISIN). Les deux helpers sont purs (testés
// sans appeler le modèle) ; la route se contente d'orchestrer.

/** Position brute renvoyée par l'extraction IA d'un relevé (avant validation). */
interface AiRawPosition {
  isin?: unknown;
  label?: unknown;
  amount?: unknown;
}

/**
 * Valide la sortie de l'extraction IA : ne retient que les ISIN réellement
 * valides (clé Luhn — filet anti-hallucination : le modèle peut inventer un
 * code ou mal lire un caractère), nettoie/anonymise le libellé, et coerce le
 * montant (nombre JS, ou chaîne « à la française » via parseFrenchAmount ; les
 * valorisations négatives sont écartées). Fusionne les doublons d'ISIN en
 * sommant, comme extractPositions. Fonction PURE.
 */
export function sanitizeAiPositions(
  raw: unknown,
  accept: (code: string) => boolean = isValidIsin,
): ExtractedPosition[] {
  const arr = Array.isArray(raw) ? raw : [];
  const byIsin = new Map<string, ExtractedPosition>();
  for (const item of arr) {
    if (!item || typeof item !== "object") continue;
    const r = item as AiRawPosition;
    const isin = typeof r.isin === "string" ? r.isin.trim().toUpperCase() : "";
    if (!accept(isin)) continue;
    let amount: number | null = null;
    if (typeof r.amount === "number" && Number.isFinite(r.amount)) amount = r.amount;
    else if (typeof r.amount === "string") amount = parseFrenchAmount(r.amount);
    if (amount !== null && amount < 0) amount = null; // une valorisation est ≥ 0
    const label = typeof r.label === "string" ? scrubLabel(r.label).slice(0, 120) : "";
    const prev = byIsin.get(isin);
    if (prev) {
      if (amount !== null) prev.amount = (prev.amount ?? 0) + amount;
      if (!prev.label && label) prev.label = label;
    } else {
      byIsin.set(isin, { isin, label, amount });
    }
  }
  return Array.from(byIsin.values());
}

/**
 * Positions IA SANS ISIN valide (fonds euros, support nommé sans code) : on garde
 * leur libellé + montant pour les résoudre en base par le nom (comme la regex).
 * Complète sanitizeAiPositions (qui, elle, ne retient que les ISIN Luhn-valides).
 * Le montant négatif est écarté (une valorisation est ≥ 0). Fusionne les libellés
 * répétés en sommant. Fonction PURE.
 */
export function sanitizeAiNamed(
  raw: unknown,
  accept: (code: string) => boolean = isValidIsin,
): NamedPosition[] {
  const arr = Array.isArray(raw) ? raw : [];
  const byName = new Map<string, NamedPosition>();
  for (const item of arr) {
    if (!item || typeof item !== "object") continue;
    const r = item as AiRawPosition;
    const isin = typeof r.isin === "string" ? r.isin.trim().toUpperCase() : "";
    if (accept(isin)) continue; // porté par sanitizeAiPositions
    let amount: number | null = null;
    if (typeof r.amount === "number" && Number.isFinite(r.amount)) amount = r.amount;
    else if (typeof r.amount === "string") amount = parseFrenchAmount(r.amount);
    if (amount === null || amount < 0) continue;
    const label = typeof r.label === "string" ? scrubLabel(r.label).slice(0, 120) : "";
    const norm = normalizeLabel(label);
    if (norm.length < 6) continue;
    const prev = byName.get(norm);
    if (prev) prev.amount += amount;
    else byName.set(norm, { label, amount });
  }
  return Array.from(byName.values());
}

/**
 * Fusionne deux jeux de positions PAR NOM (union par libellé normalisé). Comme
 * mergePositions mais pour les NamedPosition : `primary` (IA) fait autorité sur le
 * montant, `secondary` (regex) ajoute les libellés que l'IA n'a pas vus. On NE
 * SOMME PAS d'une source à l'autre — une même ligne vue par les deux ne doit
 * compter qu'une fois (sinon double comptage à la résolution). Fonction PURE.
 */
export function mergeNamed(primary: NamedPosition[], secondary: NamedPosition[]): NamedPosition[] {
  const byName = new Map<string, NamedPosition>();
  for (const p of primary) byName.set(normalizeLabel(p.label), { ...p });
  for (const s of secondary) {
    const key = normalizeLabel(s.label);
    if (!byName.has(key)) byName.set(key, { ...s });
  }
  return Array.from(byName.values());
}

/**
 * Fusionne deux jeux de positions (union par ISIN). `primary` fait AUTORITÉ sur
 * le montant ; `secondary` COMPLÈTE — il comble les montants manquants et les
 * libellés vides, et ajoute les ISIN que `primary` n'a pas vus. Sert à réunir
 * la lecture IA (primary : comprend les colonnes, gère le scanné) et la lecture
 * regex déterministe (secondary : filet de rattrapage). Fonction PURE.
 */
export function mergePositions(
  primary: ExtractedPosition[],
  secondary: ExtractedPosition[],
): ExtractedPosition[] {
  const byIsin = new Map<string, ExtractedPosition>();
  for (const p of primary) byIsin.set(p.isin, { ...p });
  for (const s of secondary) {
    const prev = byIsin.get(s.isin);
    if (!prev) { byIsin.set(s.isin, { ...s }); continue; }
    if (prev.amount === null && s.amount !== null) prev.amount = s.amount;
    if (!prev.label && s.label) prev.label = s.label;
  }
  return Array.from(byIsin.values());
}

// ── Ingestion multi-format : CSV / grilles Excel → texte « lignes » ─────────
// Les extranets partenaires exportent les positions en tableur. On convertit
// vers le même texte ligne-à-ligne que les PDF (cellules jointes par double
// espace) pour réutiliser TEL QUEL extractPositions/extractDocumentTotal.

/**
 * CSV → texte lignes. Gère les délimiteurs français (« ; » et tabulation en
 * priorité — la virgule décimale interdit de couper naïvement sur « , ») et
 * les champs entre guillemets (délimiteur ignoré à l'intérieur).
 */
export function csvToText(raw: string): string {
  const out: string[] = [];
  for (const line of (raw || "").split(/\r?\n/)) {
    const delim = line.includes(";") ? ";" : line.includes("\t") ? "\t" : ",";
    const cells: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; continue; }
        inQuotes = !inQuotes;
      } else if (ch === delim && !inQuotes) {
        cells.push(cur); cur = "";
      } else {
        cur += ch;
      }
    }
    cells.push(cur);
    out.push(cells.map((c) => c.trim()).join("  "));
  }
  return out.join("\n");
}

/**
 * Grille tableur (lignes de cellules brutes) → texte lignes. Les nombres JS
 * sont rendus en décimales à VIRGULE (sinon « 1234.56 » serait lu comme
 * « 1 234 » suivi de « 56 » par le parseur de montants français).
 */
export function rowsToText(rows: unknown[][]): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          if (cell === null || cell === undefined) return "";
          if (typeof cell === "number") return String(cell).replace(".", ",");
          return String(cell).trim();
        })
        .join("  "),
    )
    .join("\n");
}

// Lignes de total d'un relevé (« TOTAL VALEUR DE RACHAT 9 255,86 Euros »,
// « TOTAL VALEURS FRANCAISES 459,92 »…). On écarte les totaux qui ne sont pas
// une valorisation du portefeuille (frais, versements, plus-values).
const TOTAL_LINE_RE = /\btotal\b/i;
const TOTAL_EXCLUDE_RE = /frais|versement|plus[- ]value|moins[- ]value|rachat[s]?\s+effectu/i;

/**
 * Total de valorisation imprimé sur le relevé (contrôle de cohérence) : plus
 * grand montant des lignes « TOTAL … » sans ISIN. Null si aucun total trouvé.
 */
export function extractDocumentTotal(text: string): number | null {
  let best: number | null = null;
  for (const line of (text || "").split(/\r?\n/)) {
    if (!TOTAL_LINE_RE.test(line) || TOTAL_EXCLUDE_RE.test(line)) continue;
    ISIN_SCAN_RE.lastIndex = 0;
    if (ISIN_SCAN_RE.test(line)) continue;
    const v = lineAmount(line);
    if (v !== null && (best === null || v > best)) best = v;
  }
  return best;
}

/** Verdict de réconciliation entre la somme des lignes et le total du relevé. */
export interface Reconciliation {
  status: "ok" | "gap";
  /** Écart (total du relevé, somme des lignes) — positif si des lignes manquent. */
  diff: number;
  total: number;
}

/**
 * Compare la somme des montants extraits/saisis au total imprimé sur le relevé.
 * Tolérance : 1 € ou 0,5 % du total (arrondis d'affichage du document).
 * Null si le document ne porte pas de total exploitable.
 */
export function reconcileTotal(sum: number, total: number | null): Reconciliation | null {
  if (total === null || total <= 0) return null;
  const diff = Math.round((total - sum) * 100) / 100;
  const tolerance = Math.max(1, total * 0.005);
  return { status: Math.abs(diff) <= tolerance ? "ok" : "gap", diff, total };
}

/** Position validée à l'écran (montant confirmé, fonds connu du catalogue). */
export interface ValidatedPosition {
  isin: string;
  name: string;
  amount: number;
}

/** Position enrichie renvoyée par /api/releve — contrat unique client ↔ serveur. */
export interface ReleveApiPosition {
  isin: string;
  label: string;
  amount: number | null;
  /** Présent dans investissement_funds (analysable) ? */
  known: boolean;
  name: string | null;
  ter: number | null;
  sri: number | null;
  /** Type de produit du catalogue (scpi, opcvm, etf…), null si non rattaché. La
   *  moyenne des frais du portefeuille analysé en dépend : ceux d'une SCPI se
   *  prélèvent sur les loyers et ne s'y moyennent pas (cf. isTerExempt). */
  productType?: string | null;
  /** Rétrocession de repli du fonds (FRACTION/an), hors convention cabinet ; null si inconnue. */
  retro?: number | null;
  /**
   * Écart au benchmark, en POINTS DE POURCENTAGE ANNUALISÉS (R5) — −2,4 pour
   * 2,4 points de retard par an. Null si le fonds n'a pas de benchmark rattaché
   * ou pas assez d'historique.
   *
   * 🛑 Unité différente du `ter` ci-dessus, qui arrive en % via `feeFracToPct` :
   * l'alpha est DÉJÀ en points en base, il ne se convertit pas. Les comparer
   * sans le savoir revient à opposer 1,8 à 0,018 — le test passe au vert sur
   * une comparaison qui n'a aucun sens.
   */
  alpha3y?: number | null;
  alpha5y?: number | null;
  /**
   * true quand le « benchmark » est un indice de CATÉGORIE (la moyenne des pairs)
   * et non un indice de marché réel. Ordre de grandeur mesuré en base : sur 7 519 OPCVM
   * comparables, **8** ont un indice réel — la catégorie est le cas quasi général,
   * et le diagnostic doit dire lequel des deux il compare.
   */
  benchmarkIsCategory?: boolean | null;
  /** Nom du repère utilisé (« MSCI World ») ; affiché pour qu'il soit jugeable. */
  benchmarkIndex?: string | null;
  /**
   * Comment la ligne a été rattachée — pilote le marquage « à vérifier » côté UI :
   *   'isin'     ISIN lu et trouvé au catalogue (confiance maximale) ;
   *   'name'     ISIN absent du document, résolu par recherche floue sur le nom ;
   *   'external' ISIN inconnu du catalogue, identité récupérée en externe (GECO/justETF) ;
   *   'none'     ni rattaché ni identifié (montant compté, à compléter à la main).
   */
  matchedBy?: "isin" | "name" | "external" | "none";
  /** Score de confiance du rattachement par nom (0-1) ; absent sinon. */
  confidence?: number | null;
}

/** Contrat reconnu pour un relevé, renvoyé par /api/releve. */
export interface ReleveContractMatch {
  company: string;
  contract: string;
  /** Part des ISIN connus du relevé couverts par l'univers du contrat (0-1). */
  coverage: number;
  matched: number;
}

/**
 * Consolide plusieurs relevés en un portefeuille pondéré : somme les montants
 * par ISIN puis convertit en poids (fractions, somme = 1). Les montants nuls ou
 * négatifs sont ignorés.
 */
export function consolidate(
  positions: ValidatedPosition[],
): { isin: string; name: string; amount: number; weight: number }[] {
  const byIsin = new Map<string, { isin: string; name: string; amount: number }>();
  for (const p of positions) {
    if (!Number.isFinite(p.amount) || p.amount <= 0) continue;
    const prev = byIsin.get(p.isin);
    if (prev) prev.amount += p.amount;
    else byIsin.set(p.isin, { isin: p.isin, name: p.name, amount: p.amount });
  }
  const total = Array.from(byIsin.values()).reduce((s, p) => s + p.amount, 0);
  if (total <= 0) return [];
  return Array.from(byIsin.values())
    .map((p) => ({ ...p, weight: p.amount / total }))
    .sort((a, b) => b.amount - a.amount);
}
