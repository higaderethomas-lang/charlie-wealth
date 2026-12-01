import type pptxgen from "pptxgenjs";
import { C, FONT, FONT_TITLE, G, T, NC, cols, truncate, contrastRatio } from "./theme";

// Grammaire visuelle commune aux quatre decks : couverture, en-tête, pied,
// rangées de chiffres, tableaux, barres, camemberts. Tout passe par la palette
// `C` (teintée à la marque du cabinet en amont via applyBrandAccent) et par la
// grille `G`.
//
// Ce module existe parce que la même chose était dessinée quatre fois de quatre
// façons : trois barres horizontales, deux camemberts légendés, cinq tableaux
// avec des corps de 9 à 11 pt. Un document Charlie doit se reconnaître d'un deck
// à l'autre : la forme se décide ICI, pas dans le deck qui l'appelle.
//
// Parti pris de fond : pas de contour, pas d'aplat de remplissage, pas de
// zébrure. Ce qui structure la page est un FILET (un rectangle de quelques
// centièmes de pouce). Un cadre autour de chaque chiffre alourdit une page dont
// le sujet est le chiffre.

export interface DeckMeta {
  /** Ligne de pied de page à gauche (conseiller, cabinet…). */
  advisor?: string | null;
  /** Date « as of » du document (JJ/MM/AAAA). */
  asOf?: string | null;
  /** Mention de confidentialité du pied de page (défaut « Document confidentiel »). */
  note?: string;
  /** Numéro de page en pied à droite. Faux sur les couvertures. */
  page?: boolean;
}

/** Crée une slide au fond de la charte. À utiliser SYSTÉMATIQUEMENT : une slide
    créée sans fond sort blanche, au lieu du papier de la charte.

    Le fond est le `cream` de l'app, UNI. Pas d'image de fond ni de motif : ils
    ne portent aucune information, donc du décor, que le principe 2 de
    design.md interdit.

    Il n'y a pas de variante sombre : toutes les slides, couverture et clôture
    comprises, sont sur le papier. */
export function deckSlide(pptx: pptxgen): pptxgen.Slide {
  const s = pptx.addSlide();
  s.background = { color: C.cream };
  return s;
}

/**
 * Ratio largeur/hauteur d'une image PNG ou JPEG en data URI (1 si illisible).
 *
 * pptxgenjs exige largeur ET hauteur, et l'option `sizing: contain` est
 * ignorée par certains rendus : le logo carré du cabinet, forcé dans une boîte
 * large, sortait étiré sur la couverture. On lit les dimensions réelles dans
 * l'en-tête du fichier (IHDR pour PNG, SOF pour JPEG) et on pose la boîte au
 * bon ratio — l'image n'a plus jamais à se déformer.
 */
export function imageAspect(dataUri: string): number {
  try {
    const b64 = dataUri.slice(dataUri.indexOf("base64,") + 7);
    const bin = typeof atob === "function" ? atob(b64) : Buffer.from(b64, "base64").toString("binary");
    const u8 = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    if (u8[0] === 0x89 && u8[1] === 0x50) {
      const w = (u8[16] << 24) | (u8[17] << 16) | (u8[18] << 8) | u8[19];
      const h = (u8[20] << 24) | (u8[21] << 16) | (u8[22] << 8) | u8[23];
      return w > 0 && h > 0 ? w / h : 1;
    }
    if (u8[0] === 0xff && u8[1] === 0xd8) {
      let i = 2;
      while (i < u8.length - 9) {
        if (u8[i] !== 0xff) {
          i += 1;
          continue;
        }
        const m = u8[i + 1];
        const len = (u8[i + 2] << 8) | u8[i + 3];
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
          const h = (u8[i + 5] << 8) | u8[i + 6];
          const w = (u8[i + 7] << 8) | u8[i + 8];
          return w > 0 && h > 0 ? w / h : 1;
        }
        i += 2 + len;
      }
    }
  } catch {
    /* ratio neutre : mieux vaut un logo carré qu'un plantage d'export */
  }
  return 1;
}

/** Marque affichée en haut à droite des slides de contenu (wordmark du
    cabinet, comme sur la référence). Posée une fois par le deck, lue par
    deckHeader — même mécanique que applyBrandAccent pour la couleur. */
let DECK_BRAND: string | null = null;
export function setDeckBrand(name?: string | null): void {
  DECK_BRAND = name?.trim() || null;
}

/** Pied de page : identité · date · mention, en petit et discret. */
export function deckFooter(slide: pptxgen.Slide, meta: DeckMeta): void {
  const left = [meta.advisor, meta.asOf, meta.note ?? "Document confidentiel"]
    .filter(Boolean)
    .join("   ·   ");
  slide.addText(left, {
    x: G.M, y: G.FOOT, w: G.W - 0.8, h: 0.28, fontFace: FONT, fontSize: 8,
    color: C.muted, charSpacing: 1, margin: 0, valign: "middle",
  });
  if (meta.page !== false) {
    // Numéro porté par PowerPoint : reste juste si le CGP réordonne les slides.
    slide.slideNumber = {
      x: G.M + G.W - 0.7, y: G.FOOT, w: 0.7, h: 0.28, align: "right",
      fontFace: FONT, fontSize: 8, color: C.muted,
    };
  }
}

/**
 * En-tête de slide : section en capitales clay, titre, filet de séparation.
 *
 * `sub` ne porte qu'une DONNÉE que le titre ne dit pas (période, base de calcul,
 * un chiffre de cadrage). Pas de phrase qui reformule le titre : c'est le
 * réflexe que design.md §3 demande de couper en premier.
 */
export function deckHeader(slide: pptxgen.Slide, title: string, sub?: string): void {
  // UN SEUL titre par slide, en serif Cambria. L'étage « 05 · RISQUE » posé
  // au-dessus de « Profil de risque » dirait la même chose en plus petit :
  // chaque page porterait un double titre.
  // Le nom de la page suffit ; le wordmark du cabinet reste en haut à droite.
  slide.addText(title, {
    x: G.M, y: 0.5, w: G.W - 3.4, h: 0.62, fontFace: FONT_TITLE, fontSize: T.title,
    color: C.ink, margin: 0, valign: "middle",
  });
  if (sub) {
    slide.addText(sub, {
      x: G.M, y: 1.16, w: G.W - 3.4, h: 0.3, fontFace: FONT, fontSize: T.meta,
      color: C.muted, margin: 0, valign: "middle",
    });
  }
  if (DECK_BRAND) {
    slide.addText(DECK_BRAND, {
      x: G.M + G.W - 3.2, y: 0.52, w: 3.2, h: 0.55, fontFace: FONT_TITLE, fontSize: 17,
      color: C.ink2, italic: true, align: "right", margin: 0, valign: "middle",
    });
  }
}

/** Haut du contenu, selon que l'en-tête porte ou non une ligne de donnée. */
export function bodyTop(hasSub = false): number {
  return hasSub ? G.BODY_SUB : G.BODY;
}

/**
 * Répartit `n` éléments sur la hauteur utile : pas et ordonnée de départ.
 *
 * Les listes étaient posées à pas fixe depuis le haut : trois projets ou trois
 * niveaux de risque occupaient le tiers haut de la slide et laissaient une demi
 * page blanche sous eux. Le pas s'étire jusqu'à `max`, puis le bloc se recentre
 * dans ce qui reste, plutôt que de rester collé sous le titre.
 */
export function stack(
  n: number,
  opts: { top?: number; bottom?: number; min?: number; max?: number } = {},
): { step: number; y0: number } {
  const top = opts.top ?? G.BODY;
  const bottom = opts.bottom ?? G.BOTTOM;
  const avail = bottom - top;
  const raw = avail / Math.max(1, n);
  const step = Math.max(opts.min ?? 0, Math.min(opts.max ?? raw, raw));
  return { step, y0: top + Math.max(0, (avail - step * n) / 2) };
}

export interface CoverOptions {
  /** Data URI du logo (cabinet ou Charlie) — posé sur un badge clair, lisible sur fond sombre. */
  logo?: string;
  /** Nom de marque affiché en haut (défaut « Charlie »). */
  brandName?: string;
  eyebrow: string;
  title: string;
  subtitle?: string;
  /** Jusqu'à 4 chiffres clés : [valeur, libellé]. */
  tiles?: [string, string][];
  /** Mention en haut à droite (défaut « CONFIDENTIEL »). */
  confidential?: string;
  /**
   * Réserve du document, affirmée sous le sous-titre, dans la couleur d'accent.
   *
   * Sa seule raison d'être : les écrans de calcul partent d'un dossier TYPE,
   * et un document exporté sans qu'une valeur ait été saisie
   * porterait des chiffres à l'euro près sur un dossier qui n'existe pas. Ce
   * n'est pas un avertissement décoratif : il ne paraît que quand le document
   * ne repose sur rien de ce que le conseiller a apporté.
   */
  notice?: string;
}

/**
 * Couverture CLAIRE, au dessin de la référence du cabinet : marque centrée en
 * haut, grand titre serif centré, court filet, sous-titres centrés. Les
 * chiffres clés, absents de la référence mais précieux ici, se rangent en bas
 * de page : chiffres réguliers bleu nuit, intitulés ardoise, séparés par de
 * fins traits verticaux — lisibles sur fond clair, sans pavés.
 */
export function coverSlide(pptx: pptxgen, opts: CoverOptions): pptxgen.Slide {
  const { logo, brandName = "Charlie", eyebrow, title, subtitle, tiles = [], confidential = "CONFIDENTIEL", notice } = opts;
  const s = deckSlide(pptx);

  if (logo) {
    // Boîte posée au ratio RÉEL de l'image (cf. imageAspect) : un logo carré
    // reste carré, un logotype large reste large — jamais d'étirement.
    const ratio = imageAspect(logo);
    const lw = Math.min(2.6, 0.62 * ratio);
    const lh = lw / ratio;
    s.addImage({ data: logo, x: G.SW / 2 - lw / 2, y: 0.72 + (0.62 - lh) / 2, w: lw, h: lh });
  } else {
    // Sans logo : le nom du cabinet en wordmark serif italique, comme la
    // marque de la référence.
    s.addText(brandName, {
      x: G.M, y: 0.72, w: G.W, h: 0.62, fontFace: FONT_TITLE, fontSize: 26,
      color: C.ink2, italic: true, align: "center", margin: 0, valign: "middle",
    });
  }
  if (confidential) {
    s.addText(confidential, {
      x: G.M + G.W - 4, y: 0.4, w: 4, h: 0.4, fontFace: FONT, fontSize: T.label,
      color: C.muted, charSpacing: 2, align: "right", margin: 0, valign: "middle",
    });
  }

  // L'eyebrow annonce la NATURE du document : trop petit, il disparaît sous un
  // titre à 40 et le lecteur ne sait pas ce qu'il tient. 18 pt : net, sans
  // concurrencer.
  s.addText(eyebrow.toUpperCase(), {
    x: G.M, y: 2.4, w: G.W, h: 0.38, fontFace: FONT, fontSize: 18,
    color: C.muted, bold: true, charSpacing: 2.5, align: "center", margin: 0, valign: "middle",
  });
  s.addText(title, {
    x: G.M, y: 2.9, w: G.W, h: 1.0, fontFace: FONT_TITLE, fontSize: T.hero,
    color: C.ink, align: "center", margin: 0, valign: "middle",
  });
  // Court filet centré sous le titre, comme la référence.
  s.addShape("rect", { x: G.SW / 2 - 0.55, y: 4.12, w: 1.1, h: 0.014, fill: { color: C.line } });
  if (subtitle) {
    s.addText(subtitle, {
      x: G.M, y: 4.32, w: G.W, h: 0.34, fontFace: FONT, fontSize: 12.5,
      color: C.ink2, align: "center", margin: 0, valign: "middle",
    });
  }

  // Entre le sous-titre et les chiffres clés : la réserve (« dossier type »)
  // se lit avant eux, sous le filet du titre, dans un ton lisible sur la
  // couverture claire.
  if (notice) {
    s.addText(notice, {
      x: G.M, y: 4.78, w: G.W, h: 0.34, fontFace: FONT, fontSize: T.meta,
      color: C.clay, bold: true, align: "center", margin: 0, valign: "middle",
    });
  }

  const t = tiles.slice(0, 4);
  if (t.length > 0) {
    const top = 5.5;
    const { w, x } = cols(t.length, 0.3);
    t.forEach(([val, lab], i) => {
      if (i > 0) {
        s.addShape("rect", { x: x(i) - 0.15, y: top + 0.06, w: 0.01, h: 1.0, fill: { color: C.line } });
      }
      s.addText(val, {
        x: x(i), y: top + 0.08, w, h: 0.56, fontFace: FONT, fontSize: T.statHero,
        color: C.ink, align: "center", margin: 0, valign: "middle",
      });
      s.addText(lab.toUpperCase(), {
        x: x(i), y: top + 0.7, w, h: 0.28, fontFace: FONT, fontSize: T.label,
        color: C.muted, bold: true, charSpacing: 1.2, align: "center", margin: 0, valign: "middle",
      });
    });
  }

  return s;
}

// ── Chiffres clés ────────────────────────────────────────────────────────────

export interface Stat {
  value: string;
  label: string;
  /** Couleur du chiffre : réservée au SENS (gain, perte, rémunération). */
  color?: string;
}

/**
 * Rangée de chiffres clés : un filet d'accent, le chiffre, son intitulé.
 *
 * Sans cadre : le contour arrondi qu'on posait autour de chaque tuile dessinait
 * une grille de boîtes là où la page n'a que des chiffres à donner.
 *
 * Les tuiles dont la valeur vaut `n.c.` sont RETIRÉES, et les restantes se
 * repartagent la largeur. Ailleurs (une cellule de tableau, une ligne de
 * détail), « n.c. » porte une information : la case existe et on ne la connaît
 * pas. Ici, en pleine synthèse d'un document remis au client, elle n'annonce
 * qu'un trou — et une rangée entièrement inconnue disparaît d'elle-même.
 */
export function statRow(
  slide: pptxgen.Slide,
  tiles: Stat[],
  y: number,
  opts: { x?: number; w?: number; perRow?: number; rowH?: number } = {},
): number {
  const connus = tiles.filter((t) => t.value !== NC);
  if (connus.length === 0) return y;
  const x0 = opts.x ?? G.M;
  const total = opts.w ?? G.W;
  const perRow = Math.min(opts.perRow ?? connus.length, connus.length);
  const { w, x } = cols(perRow, 0.24, total, x0);
  const rowH = opts.rowH ?? 0.98;

  connus.forEach((t, i) => {
    const tx = x(i % perRow);
    const ty = y + Math.floor(i / perRow) * rowH;
    // Fin filet gris, chiffre à l'encre en graisse RÉGULIÈRE (en gras, une
    // rangée de quatre chiffres tasse la page), intitulé gris gras en capitales.
    slide.addShape("rect", {
      x: tx, y: ty, w, h: 0.014,
      fill: { color: C.line },
    });
    slide.addText(t.value, {
      x: tx, y: ty + 0.14, w, h: 0.46, fontFace: FONT, fontSize: T.stat,
      color: t.color ?? (C.ink), margin: 0, valign: "middle",
    });
    slide.addText(t.label.toUpperCase(), {
      x: tx, y: ty + 0.6, w, h: 0.26, fontFace: FONT, fontSize: T.label,
      color: C.muted, bold: true, charSpacing: 1.1, margin: 0, valign: "middle",
    });
  });
  return y + Math.ceil(connus.length / perRow) * rowH;
}

// ── Titres de bloc et notes ──────────────────────────────────────────────────

export function sectionTitle(slide: pptxgen.Slide, text: string, x: number, y: number, w = G.W): void {
  slide.addText(text, {
    x, y, w, h: 0.3, fontFace: FONT, fontSize: T.section,
    color: C.ink, bold: true, margin: 0, valign: "middle",
  });
}

/**
 * Filet d'accent d'un bloc mis en avant, posé à sa gauche. Le contenu se cale à
 * `x + CALLOUT_INSET`.
 *
 * Ces blocs portaient un APLAT d'accent sur toute leur surface. C'était déjà une
 * entorse au « filet, pas cadre » de design.md, et la charte Charlie l'a rendue
 * visible : le clay éclairci à 78 % vire au saumon, et un rectangle saumon de
 * 12 pouces de large est la première chose que l'œil voit en ouvrant la page —
 * avant le chiffre qu'il est censé mettre en avant. Même grammaire que les
 * bandes de constat des simulateurs, qui n'ont jamais eu d'aplat.
 */
export const CALLOUT_INSET = 0.26;
export function calloutRule(slide: pptxgen.Slide, x: number, y: number, h: number): void {
  slide.addShape("rect", { x, y, w: 0.045, h, fill: { color: C.clay } });
}

/** Note de bas de slide (mention légale, base de calcul). Position constante. */
export function footnote(slide: pptxgen.Slide, text: string): void {
  slide.addText(text, {
    x: G.M, y: G.NOTE, w: G.W, h: 0.36, fontFace: FONT, fontSize: T.micro,
    color: C.muted, margin: 0, valign: "top",
  });
}

// ── Tableaux ─────────────────────────────────────────────────────────────────

type Align = "left" | "right" | "center";

export interface TableCol {
  label: string;
  w: number;
  align?: Align;
}

export type Cell = string | { text: string; color?: string; bold?: boolean; size?: number };

function cellOf(c: Cell): { text: string; color?: string; bold?: boolean; size?: number } {
  return typeof c === "string" ? { text: c } : c;
}

// pptxgenjs attend un tuple [haut, droite, bas, gauche], jamais un tableau libre.
type Borders = [pptxgen.BorderProps, pptxgen.BorderProps, pptxgen.BorderProps, pptxgen.BorderProps];
const NO_BORDER: pptxgen.BorderProps = { type: "none" };
const ruleUnder = (pt: number, color: string): Borders => [NO_BORDER, NO_BORDER, { pt, color }, NO_BORDER];
const ruleOver = (pt: number, color: string): Borders => [{ pt, color }, NO_BORDER, NO_BORDER, NO_BORDER];

/**
 * Tableau de données, style unique.
 *
 * En-tête sans aplat (capitales discrètes sur filet d'encre) et lignes séparées
 * par un filet clair, au lieu du bandeau noir plein et des zébrures d'avant : à
 * l'échelle d'une page de rendez-vous, le bandeau pesait plus lourd que les
 * chiffres et la zébrure ajoutait six aplats gris pour six lignes.
 *
 * Renvoie l'ordonnée de fin.
 */
export function dataTable(
  slide: pptxgen.Slide,
  opts: {
    cols: TableCol[];
    rows: Cell[][];
    y: number;
    x?: number;
    total?: Cell[];
    rowH?: number;
    fontSize?: number;
  },
): number {
  const x = opts.x ?? G.M;
  const rowH = opts.rowH ?? 0.4;
  const fontSize = opts.fontSize ?? T.meta;
  const w = opts.cols.reduce((a, c) => a + c.w, 0);

  const head: pptxgen.TableRow = opts.cols.map((c) => ({
    text: c.label.toUpperCase(),
    options: {
      fontSize: T.label, color: C.muted, bold: true, charSpacing: 0.8,
      align: c.align ?? "left", valign: "middle",
      border: ruleUnder(1, C.ink),
    },
  }));

  const body: pptxgen.TableRow[] = opts.rows.map((r) =>
    r.map((raw, ci) => {
      const c = cellOf(raw);
      return {
        text: c.text,
        options: {
          fontSize: c.size ?? fontSize, color: c.color ?? C.ink2, bold: c.bold ?? false,
          align: opts.cols[ci]?.align ?? "left", valign: "middle",
          border: ruleUnder(0.75, C.lineSoft),
        },
      } as pptxgen.TableCell;
    }),
  );

  const totalRow: pptxgen.TableRow[] = opts.total
    ? [
        opts.total.map((raw, ci) => {
          const c = cellOf(raw);
          return {
            text: c.text,
            options: {
              fontSize, color: c.color ?? C.ink, bold: c.bold ?? true,
              align: opts.cols[ci]?.align ?? "left", valign: "middle",
              border: ruleOver(1, C.ink),
            },
          } as pptxgen.TableCell;
        }),
      ]
    : [];

  slide.addTable([head, ...body, ...totalRow], {
    x, y: opts.y, w,
    colW: opts.cols.map((c) => c.w),
    rowH, valign: "middle", fontFace: FONT, margin: [0, 0.08, 0, 0.08],
  });

  return opts.y + (1 + opts.rows.length + (opts.total ? 1 : 0)) * rowH;
}

/**
 * Matrice de valeurs dont l'INTENSITÉ est portée par la couleur du fond.
 *
 * C'est la seule forme du produit où un aplat est légitime : ici la teinte EST
 * la donnée, elle ne décore pas une cellule qui se lirait aussi bien sans. La
 * règle « filet, pas cadre » vise les contours et les zébrures, c'est-à-dire des
 * aplats qui ne portent rien.
 *
 * `intensite` rend, pour une valeur, une position sur [0, 1] : 0 = la cellule
 * reste sur le papier, 1 = le pas le plus soutenu de l'échelle. L'encre passe au
 * papier sur la moitié haute de l'échelle, où le texte sombre ne tiendrait plus
 * le contraste.
 *
 * Rendu en formes et non en `addTable` : une cellule de tableau pptxgenjs ne
 * prend un fond qu'au prix d'une bordure qui redessine la grille, et c'est
 * exactement ce que la charte refuse.
 */
export function heatTable(
  slide: pptxgen.Slide,
  opts: {
    x: number; y: number; w: number;
    /** Intitulés des lignes ET des colonnes (matrice carrée). */
    labels: string[];
    /** `matrix[i][j]`, `null` = case non calculable. */
    matrix: (number | null)[][];
    /** Valeur → [0, 1]. */
    intensite: (v: number) => number;
    /** Valeur → texte de la case. */
    texte: (v: number) => string;
    /**
     * Échelle de l'accent telle que `ramp()` la rend : du PLUS SOUTENU
     * (indice 0) au plus clair. C'est l'ordre de `ramp`, pas l'inverse — s'y
     * tromper peint la case la plus intense dans le ton le plus pâle et rend
     * les chiffres illisibles (encre sombre sur fond sombre).
     */
    echelle: string[];
    /** Hauteur disponible ; la case s'y ajuste. */
    h: number;
  },
): void {
  const { x: x0, y, w, labels, matrix, echelle, h } = opts;
  const n = labels.length;
  if (n === 0) return;
  // La colonne des intitulés prend ce qu'il faut pour un nom de fonds tronqué,
  // sans jamais manger plus du tiers de la largeur.
  const nomW = Math.min(2.9, w * 0.34);
  // 🛑 CASES CARRÉES, MATRICE CENTRÉE. Étalée de force sur la largeur utile,
  // une matrice à cinq entrées donnait des cases de 1,84 po de large sur 0,86
  // de haut : des rectangles écrasés, où la diagonale ne se lit plus comme une
  // diagonale. La case prend le plus petit des deux côtés disponibles, et le
  // bloc se recentre dans ce qui reste.
  const cote = Math.min((w - nomW) / n, (h - 0.42) / n);
  const caseW = cote;
  const caseH = cote;
  const x = x0 + Math.max(0, (w - (nomW + cote * n)) / 2);

  // En-tête : les mêmes noms, en colonnes. Tronqués court (la largeur d'une
  // case), la matrice se lit par sa diagonale et par ses lignes.
  labels.forEach((l, j) => {
    slide.addText(truncate(l, Math.max(6, Math.floor(caseW / 0.055))), {
      x: x + nomW + j * caseW, y, w: caseW, h: 0.38, fontFace: FONT, fontSize: 7,
      color: C.muted, bold: true, align: "center", margin: 0, valign: "bottom",
    });
  });

  const top = y + 0.42;
  labels.forEach((l, i) => {
    slide.addText(truncate(l, Math.max(10, Math.floor(nomW / 0.062))), {
      x, y: top + i * caseH, w: nomW - 0.12, h: caseH, fontFace: FONT, fontSize: T.micro,
      color: C.ink2, margin: 0, valign: "middle",
    });
    matrix[i]?.forEach((v, j) => {
      const cx = x + nomW + j * caseW;
      const cy = top + i * caseH;
      if (v == null) {
        slide.addText(NC, {
          x: cx, y: cy, w: caseW, h: caseH, fontFace: FONT, fontSize: 7.5,
          color: C.muted, align: "center", margin: 0, valign: "middle",
        });
        return;
      }
      const t = Math.max(0, Math.min(1, opts.intensite(v)));
      // Index INVERSÉ : `ramp()` rend l'échelle du plus soutenu au plus clair,
      // donc une intensité de 1 vise l'indice 0.
      const pas = Math.min(echelle.length - 1, Math.round((1 - t) * (echelle.length - 1)));
      slide.addShape("rect", {
        x: cx + 0.015, y: cy + 0.015, w: caseW - 0.03, h: caseH - 0.03,
        fill: { color: echelle[pas] },
      });
      // 🛑 L'ENCRE SE CHOISIT PAR MESURE, PAS PAR SEUIL. Un « au-delà de la
      // moitié de l'échelle, on passe au papier » laissait les pas du MILIEU
      // porter de l'encre sombre sur un fond déjà soutenu : le chiffre s'y
      // devinait. On garde celle des deux qui contraste le plus avec la case
      // réellement peinte — et la teinte des cases dépend de la marque du
      // cabinet, donc aucun seuil fixe ne peut être juste pour toutes.
      const fond = echelle[pas];
      slide.addText(opts.texte(v), {
        x: cx, y: cy, w: caseW, h: caseH, fontFace: FONT, fontSize: 8,
        color: contrastRatio(C.paper, fond) >= contrastRatio(C.ink, fond) ? C.paper : C.ink,
        bold: true, align: "center", margin: 0, valign: "middle",
      });
    });
  });
}

// ── Barres ───────────────────────────────────────────────────────────────────

/**
 * Barre horizontale : intitulé, valeur, part, jauge. Forme unique.
 *
 * Elle existait en trois versions (répartition SRI, ventilation des frais,
 * ventilation d'un simulateur) avec trois épaisseurs et trois façons de placer
 * la valeur. Hauteur totale : 0,52.
 */
export function barRow(
  slide: pptxgen.Slide,
  opts: {
    x: number; y: number; w: number;
    label: string; value: string; frac: number;
    share?: string; color?: string; strong?: boolean;
  },
): void {
  const { x, y, w, label, value, frac } = opts;
  const color = opts.color ?? C.clay;
  const strong = opts.strong ?? false;
  const shareW = opts.share ? 0.62 : 0;
  const valW = 1.5;

  slide.addText(label, {
    x, y, w: w - valW - shareW - 0.1, h: 0.26, fontFace: FONT, fontSize: T.body,
    color: strong ? C.ink : C.ink2, bold: strong, margin: 0, valign: "middle",
  });
  slide.addText(value, {
    x: x + w - valW - shareW, y, w: valW, h: 0.26, fontFace: FONT, fontSize: T.body,
    color: C.ink, bold: true, align: "right", margin: 0, valign: "middle",
  });
  if (opts.share) {
    slide.addText(opts.share, {
      x: x + w - shareW, y, w: shareW, h: 0.26, fontFace: FONT, fontSize: T.micro,
      color: C.muted, align: "right", margin: 0, valign: "middle",
    });
  }
  slide.addShape("rect", { x, y: y + 0.3, w, h: 0.09, fill: { color: C.paper2 } });
  // Un poste à zéro ne reçoit aucun remplissage : le trait résiduel qu'on
  // dessinait pour « au moins quelque chose » se lisait comme un artefact
  // d'impression à côté d'un « 0 € ».
  if (Math.abs(frac) > 0.0005) {
    slide.addShape("rect", {
      x, y: y + 0.3, w: Math.max(0.04, Math.min(1, Math.abs(frac)) * w), h: 0.09,
      fill: { color },
    });
  }
}

// ── Camemberts ───────────────────────────────────────────────────────────────

/**
 * Camembert + légende ordonnée (libellé, valeur), forme unique.
 *
 * La légende est indispensable : sans elle, un anneau à cinq tranches n'est
 * qu'une figure. Elle est calée sur le centre vertical de l'anneau, et les
 * tranches suivent l'échelle séquentielle de `theme.ts` (la plus grosse est la
 * plus foncée), donc l'ordre de la légende dit déjà l'ordre des tranches.
 */
export function donutWithLegend(
  slide: pptxgen.Slide,
  opts: {
    x: number; y: number;
    /** Diamètre de l'anneau. */
    size: number;
    /** Largeur totale (anneau + légende). */
    w: number;
    items: { label: string; value: number; text: string }[];
    colors: string[];
    title?: string;
  },
): void {
  const { x, y, size, w, items, colors } = opts;
  if (items.length === 0) return;
  if (opts.title) sectionTitle(slide, opts.title, x, y - 0.42, w);

  slide.addChart(
    "doughnut",
    [{ name: opts.title ?? "", labels: items.map((i) => i.label), values: items.map((i) => i.value) }],
    {
      x, y, w: size, h: size,
      chartColors: colors, holeSize: 64,
      showLegend: false, showTitle: false, showValue: false,
      dataBorder: { pt: 2, color: C.cream },
    },
  );

  const rowH = 0.34;
  const legendX = x + size + 0.26;
  const legendW = w - size - 0.26;
  const top = y + (size - items.length * rowH) / 2;
  items.forEach((it, i) => {
    const ly = top + i * rowH;
    slide.addShape("rect", { x: legendX, y: ly + 0.11, w: 0.13, h: 0.13, fill: { color: colors[i] } });
    // Une seule ligne par entrée : un libellé qui passe à la ligne décale sa
    // pastille et casse l'alignement de toute la colonne. La troncature se règle
    // sur la place réellement disponible, pas sur un nombre de signes fixe.
    const valW = 0.88;
    const textW = legendW - 0.26 - valW;
    slide.addText(truncate(it.label, Math.max(8, Math.floor(textW / 0.062))), {
      x: legendX + 0.26, y: ly, w: textW, h: 0.32, fontFace: FONT, fontSize: T.meta,
      color: C.ink2, margin: 0, valign: "middle",
    });
    slide.addText(it.text, {
      x: legendX + legendW - valW, y: ly, w: valW, h: 0.32, fontFace: FONT, fontSize: T.meta,
      color: C.ink, bold: true, align: "right", margin: 0, valign: "middle",
    });
  });
}

// ── Graphes en courbe ────────────────────────────────────────────────────────

/**
 * N'affiche qu'une étiquette de catégorie sur k, les autres à vide.
 *
 * Un back-test de cinq ans alignait 61 dates sur l'axe : PowerPoint les incline
 * et les superpose jusqu'à en faire un aplat gris. On garde environ `max`
 * repères, toujours le premier et le dernier.
 */
export function thinLabels(labels: string[], max = 7): string[] {
  if (labels.length <= max) return labels;
  const step = Math.ceil(labels.length / max);
  return labels.map((l, i) => (i % step === 0 || i === labels.length - 1 ? l : " "));
}

/** Bornes d'axe pour une série qui ne part pas de zéro (base 100, valeur nette). */
export function axisBounds(values: number[]): { min: number; max: number } | null {
  const v = values.filter((n) => Number.isFinite(n));
  if (v.length === 0) return null;
  const lo = Math.min(...v);
  const hi = Math.max(...v);
  if (!(hi > lo)) return null;
  const pad = (hi - lo) * 0.12;
  const mag = Math.pow(10, Math.floor(Math.log10(Math.max(1, hi - lo))) - 1);
  return {
    min: Math.floor((lo - pad) / mag) * mag,
    max: Math.ceil((hi + pad) / mag) * mag,
  };
}

/**
 * Options d'axes communes à toutes les courbes des decks.
 *
 * Le format de l'axe des valeurs vit ICI, et pas dans chaque deck : posé à la
 * main dans le seul deck frais, il laissait les simulateurs graduer en
 * « 800000 » et « 192000 ». Un axe est ce qui donne l'échelle d'une courbe ;
 * illisible, il annule le graphe qu'il porte. `#,##0` prend le séparateur de
 * milliers de la machine qui ouvre le document, donc l'espace en français.
 */
export function axisOpts(): Record<string, unknown> {
  return {
    valAxisLabelFormatCode: "#,##0",
    showTitle: false,
    catAxisLabelColor: C.muted, catAxisLabelFontSize: T.label, catAxisLineShow: false,
    valAxisLabelColor: C.muted, valAxisLabelFontSize: T.label, valAxisLineShow: false,
    valGridLine: { color: C.lineSoft, size: 0.75, style: "solid" as const },
    catGridLine: { style: "none" as const },
  };
}

