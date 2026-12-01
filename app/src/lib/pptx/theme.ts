// Direction artistique commune à TOUS les decks PowerPoint remis au client
// (portefeuille, frais, fonds, simulateurs). C'est la charte Charlie, celle de
// design.md et de globals.css : surfaces quasi achromatiques, encre, et le vert
// comme SEULE couleur de marque. On génère EXCLUSIVEMENT du PowerPoint : le CGP
// garde la main sur la mise en forme finale, ce module ne fixe que la charte.
//
// Règles de copy héritées de design.md : aucun tiret de ponctuation dans le texte
// visible, séparateurs « · », virgules ou deux-points ; valeurs absentes = « n.c. ».

import { sfdrShort } from "../sustainability";
// Le libellé du reliquat vient de la brique qui le FABRIQUE : écrit en dur ici,
// un renommage côté agrégation l'aurait rendu colorable sans que rien ne le signale.
import { OTHER_LABEL } from "../lookthrough";

export const NC = "n.c.";

// pptxgenjs attend des hex SANS « # ».
//
// Palette CHARLIE. Un document remis au client est la face visible de la
// marque ; il porte donc la même charte que l'écran, pas une autre.
//
// Les valeurs sont la conversion sRGB des tokens `oklch()` de
// `app/src/app/globals.css`, à l'unité près. `C` reste une palette PARALLÈLE et
// se mesure à part (`pptxCharte.test.ts`) : corriger un token de l'app ne
// corrige pas son jumeau ici, il faut reconvertir.
export const C = {
  ink: "0A0A0A", // --color-ink
  ink2: "404040", // --color-ink-2
  cream: "F7F8F9", // --color-cream, fond de toutes les slides
  paper: "FDFEFE", // --color-paper
  paper2: "EEF0F2", // --color-paper-2
  line: "D4D4D4", // --color-line
  lineSoft: "E5E5E5", // --color-line-soft
  muted: "606672", // --color-muted
  // La clé garde son nom historique `clay` (elle irrigue les quatre decks et
  // `applyBrandAccent`), mais elle porte désormais le VERT Charlie #15715a.
  clay: "15715A", // --color-accent, la seule couleur de marque
  // Seconde courbe d'un graphe à deux séries (l'indice face au portefeuille, le
  // « sans frais » face au « après frais »). Elle ne suit PAS la marque du
  // cabinet : c'est un repère, pas la donnée du client, et elle doit rester
  // distincte de l'accent quelle que soit sa teinte — d'où un gris NEUTRE, qui
  // ne peut entrer en collision avec aucune couleur de marque. Même parti pris
  // que `CHART_BENCHMARK` à l'écran.
  //
  // 4,4:1 sur le papier : un trait de 2,25 pt s'y voit au vidéoprojecteur, et
  // c'est la courbe de RÉFÉRENCE des deux decks, celle qui donne son sens à
  // l'autre.
  curve2: "6B7280",
  green: "15715A", // --color-ok — le vert positif rejoint la famille accent
  gold: "975200", // --color-warn : rémunération, montants de rétrocession
  red: "BA2B28", // --color-danger
  // Reliquat « Autres », neutre hors accent. C'est une TRANCHE de camembert et
  // une COURBE du deck frais, pas du texte : elle se mesure au plancher de 3:1
  // des objets graphiques, qu'elle tient à 3,4:1.
  slate: "84868C",
};

// Accent vert Charlie par défaut : restauré quand le cabinet n'a pas de marque.
//
// L'accent n'a pas de nuances dérivées : les bandeaux mis en avant sont des
// filets (design.md, « filet, pas cadre ») et il n'y a pas de fond sombre. Une
// charte qui interdit les aplats d'accent n'a pas besoin de garder une couleur
// de fond d'accent sous la main.
const CLAY_DEFAUT = C.clay;

/** Teinte le deck à la couleur de marque du cabinet, ou rétablit le vert
    Charlie. À appeler AVANT de bâtir les slides. */
export function applyBrandAccent(hex?: string | null): void {
  const clean = hex ? hex.replace("#", "").toLowerCase() : "";
  C.clay = /^[0-9a-f]{6}$/.test(clean) ? clean : CLAY_DEFAUT;
}

// ── Grille (pouces, LAYOUT_WIDE = 13,333 × 7,5) ──────────────────────────────
// UNE seule grille pour les quatre decks. Avant, chaque slide posait ses repères
// à la main et le contenu démarrait à 1,75 / 1,80 / 1,95 / 2,00 / 2,05 / 2,10
// selon le fichier : à feuilleter, le bloc de contenu sautait d'une slide à
// l'autre. Toute position verticale de premier niveau se lit ici.
export const G = {
  M: 0.62, // marge latérale
  W: 12.1, // largeur utile
  SW: 13.333, // largeur de slide
  SH: 7.5, // hauteur de slide
  // 🛑 Pas d'ordonnée d'eyebrow, de titre secondaire ni de filet d'en-tête :
  // une slide porte UN SEUL titre (charte), et une ordonnée qui traîne dans la
  // grille invite à reposer à la main un étage que la charte exclut.
  BODY: 1.62, // haut du contenu
  BODY_SUB: 1.98, // haut du contenu quand l'en-tête porte une ligne de donnée
  BOTTOM: 6.6, // bas du contenu
  // La note de bas de slide court parfois sur deux lignes (mentions DDA, MiFID,
  // RGAMF) : il lui faut la bande 6,64 → 7,00, sinon sa seconde ligne vient se
  // poser sur le pied de page.
  NOTE: 6.64,
  FOOT: 7.06, // pied de page
};

/** Découpe la largeur utile en `n` colonnes régulières. */
export function cols(n: number, gap = 0.22, total = G.W, x0 = G.M): { w: number; x: (i: number) => number } {
  const w = (total - (n - 1) * gap) / n;
  return { w, x: (i: number) => x0 + i * (w + gap) };
}

// ── Typographie ──────────────────────────────────────────────────────────────
// Échelle fermée : avant, le même objet (une cellule de tableau) était posé à 9,
// 9,5, 10 ou 11 pt selon le deck. On ne choisit plus une taille, on choisit un
// niveau.
//
// Échelle resserrée : l'écart entre les grands corps et les petits reste autour
// d'un rapport de 3:1 (un rapport de 5:1, hero 40 pour des intitulés à 8 pt,
// est trop marqué).
export const T = {
  hero: 40, // titre de couverture (serif Cambria, régulier : plus léger à l'œil)
  statHero: 28, // chiffre de couverture
  title: 28, // titre de slide (serif Cambria)
  lead: 22, // chiffre mis en avant dans une slide
  stat: 20, // chiffre d'une rangée de repères
  section: 13, // titre de bloc dans une slide
  body: 11, // texte courant
  meta: 10, // cellule de tableau, légende
  micro: 9, // note de bas de slide
  label: 9, // capitales espacées (intitulé d'un chiffre)
};

// Police du CORPS : Calibri, disponible partout, proche d'Inter à l'écran.
export const FONT = "Calibri";
// Police des TITRES : Cambria, tenante de Source Serif 4, le display de la
// charte (titres éditoriaux, chiffres clés, le mot « Charlie »). Aucune police
// de marque ne s'embarque dans un .pptx : la seule question est laquelle est
// déjà sur le poste qui l'ouvre. Une police présente sur macOS seulement (Didot,
// par exemple) arriverait chez un contact Windows avec les titres substitués par
// une police aux largeurs différentes, qui décalerait tout ce qui suit (le sommaire à pastilles
// et les rangées de chiffres sont dimensionnés en dur). Cambria est fournie avec
// Office sur Windows ET Mac : mêmes largeurs partout, aucune substitution
// possible. Le corps reste sur Calibri, pour la même raison.
export const FONT_TITLE = "Cambria";

// ── Dataviz ──────────────────────────────────────────────────────────────────

/** hex (sans « # ») → teinte/saturation/luminosité, chacune dans [0, 1]. */
function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h =
    max === r ? ((g - b) / d + (g < b ? 6 : 0)) / 6
    : max === g ? ((b - r) / d + 2) / 6
    : ((r - g) / d + 4) / 6;
  return { h, s, l };
}

/** teinte/saturation/luminosité [0, 1] → hex à 6 signes, sans « # ». */
function hslToHex(h: number, s: number, l: number): string {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const chan = (t0: number) => {
    let t = ((t0 % 1) + 1) % 1;
    const v =
      t < 1 / 6 ? p + (q - p) * 6 * t
      : t < 1 / 2 ? q
      : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6
      : p;
    return Math.round(v * 255).toString(16).padStart(2, "0");
  };
  return chan(h + 1 / 3) + chan(h) + chan(h - 1 / 3);
}

/** Luminance relative WCAG d'un hex sans « # ». */
function relLuminance(hex: string): number {
  return [0, 2, 4]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)))
    .reduce((sum, v, i) => sum + [0.2126, 0.7152, 0.0722][i] * v, 0);
}

/** Rapport de contraste entre deux hex sans « # ». */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relLuminance(a), relLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Plancher de contraste d'un OBJET GRAPHIQUE sur le papier des decks (tranche de
 * camembert, courbe, barre) : 3:1, le seuil WCAG des éléments non textuels.
 *
 * Il n'était mesuré nulle part — seul le texte l'était. L'échelle montait
 * jusqu'à une luminosité de 0,88, soit `D4DEED` : **1,21:1 sur le lin**. Cette
 * teinte est le DERNIER pas de toute échelle, donc présente sur tous les
 * camemberts du produit. À deux tranches, la moitié du camembert ne se voyait
 * pas ; sur le comparatif de fonds, la courbe du second fonds était un fantôme.
 */
export const GRAPHIC_CONTRAST_MIN = 3;

const RAMP_L_DARK = 0.22;
// Pas minimal de luminosité HSL entre deux tranches d'une rampe. En dessous,
// deux tranches voisines redeviennent « du vert et du vert » : pptxCharte.test.ts
// exige un écart de luminance d'au moins 15 points entre pas d'une ramp(6).
const RAMP_L_STEP_MIN = 0.05;

/**
 * La luminosité la plus CLAIRE qui tienne encore le plancher, pour une teinte et
 * une saturation données.
 *
 * Cherchée, et non fixée : le contraste dépend de la TEINTE. À luminosité égale,
 * un vert passe sous le plancher bien avant un bleu nuit — une borne unique
 * aurait rendu l'échelle lisible chez un cabinet et invisible chez le suivant,
 * alors que `applyBrandAccent` accepte n'importe quelle couleur de marque.
 */
function lightestReadable(h: number, s: number): number {
  for (let l = 0.86; l > RAMP_L_DARK; l -= 0.01) {
    if (contrastRatio(hslToHex(h, s, l), C.cream) >= GRAPHIC_CONTRAST_MIN) return l;
  }
  return RAMP_L_DARK;
}

/**
 * L'accent du cabinet, assombri juste ce qu'il faut pour tenir le plancher.
 *
 * Une tranche unique prenait l'accent BRUT : une marque en jaune d'or rendait
 * alors un camembert à 2,15:1, c'est-à-dire un disque qui n'existe pas. On garde
 * la teinte de la marque, on ne garde pas sa luminosité.
 */
function accentReadable(): string {
  if (contrastRatio(C.clay, C.cream) >= GRAPHIC_CONTRAST_MIN) return C.clay;
  const { h, s, l } = hexToHsl(C.clay);
  for (let x = l; x > 0.05; x -= 0.01) {
    const c = hslToHex(h, s, x);
    if (contrastRatio(c, C.cream) >= GRAPHIC_CONTRAST_MIN) return c;
  }
  return C.ink;
}

/**
 * Échelle séquentielle dérivée de l'accent, du plus soutenu au plus clair.
 *
 * Le pas clair s'arrête là où l'œil perd la tranche sur le papier
 * (`lightestReadable`) : l'échelle est resserrée, et c'est le
 * sujet — un camembert dont la dernière part se confond avec la page ne montre
 * pas une part petite, il n'en montre aucune.
 *
 * TRANCHÉE : un mélange RGB tirerait vers un ancrage quasi gris et désaturerait
 * tout le milieu de l'échelle — six tranches d'un camembert rendraient trois
 * fois la même teinte. On travaille donc en teinte/saturation/luminosité :
 * même teinte que l'accent, saturation
 * légèrement rehaussée (les pas restent francs au milieu), luminosité étirée du
 * sombre jusqu'au plancher de contraste : lisible d'un coup d'œil, imprimable en
 * noir et blanc, sûr pour un daltonien, et fidèle à la marque du cabinet quelle
 * que soit sa teinte. Les séries arrivant triées par poids décroissant, le plus
 * gros poste est le plus foncé : l'ordre visuel dit déjà le classement.
 *
 * La couleur SÉMANTIQUE (vert gain, rouge perte, or rémunération) n'entre pas
 * ici : elle porte du sens, elle n'est pas une série.
 */
export function ramp(n: number): string[] {
  if (n <= 0) return [];
  if (n === 1) return [accentReadable()];
  const { h, s } = hexToHsl(C.clay);
  const sat = Math.min(0.85, s * 1.2);
  const lMax = lightestReadable(h, sat);
  // L'ancrage sombre DESCEND quand l'accent plafonne bas. Un vert atteint le
  // plancher 3:1 bien plus tôt qu'un clay ou un bleu nuit (sa luminance est
  // portée par le canal vert, le plus lourd de la pondération WCAG) : avec
  // l'ancrage fixe à 0,22, les six pas du vert Charlie se serraient à ~9 points
  // de luminance — une échelle ordonnée mais pas TRANCHÉE. On garantit donc un
  // pas HSL minimal entre tranches en abaissant l'ancrage, jusqu'à 0,08 au
  // plus sombre. Sous 0,5 de luminosité HSL, les canaux RGB croissent
  // linéairement avec `l` : le pas de luminance reste régulier sur toute
  // l'échelle.
  const lDark = Math.min(RAMP_L_DARK, Math.max(0.08, lMax - RAMP_L_STEP_MIN * (n - 1)));
  return Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    return hslToHex(h, sat, lDark + t * (lMax - lDark));
  });
}

/**
 * Couleurs d'une série de tranches ; « Autres » reste neutre, hors échelle.
 *
 * Le reliquat n'est pas un poste : `ramp()` fonce avec la taille de la part, et
 * l'y laisser concourir donnerait la teinte la plus soutenue de la page à ce qui
 * justement ne dit rien.
 */
export const sliceColors = (labels: string[]): string[] => {
  const ranked: number[] = [];
  labels.forEach((l, i) => {
    if (l !== OTHER_LABEL) ranked.push(i);
  });
  const scale = ramp(ranked.length);
  const out: string[] = labels.map(() => C.slate);
  ranked.forEach((li, k) => {
    out[li] = scale[k];
  });
  return out;
};

/**
 * Nuancier de l'échelle SRI (1 à 7) : un thermomètre de risque qui se lit seul,
 * du vert (défensif) au rouge (offensif), en passant par l'olive, l'or, l'ambre
 * et l'orange. C'est une échelle SÉMANTIQUE, pas une série : elle ne suit donc
 * pas la marque du cabinet, et elle ne passe par aucun bleu — une couleur de
 * charte glissée au milieu d'un thermomètre ne dit rien du risque.
 *
 * La clarté descend et le chroma monte à chaque pas : l'ordre se lit même
 * imprimé en noir et blanc, et deux niveaux voisins gardent un écart franc (26 à
 * 61 en distance RGB). Ce sont des BARRES, pas du texte : elles se mesurent au
 * plancher de 3:1 des objets graphiques, tenu de 4,07:1 (niveau 1) à 6,81:1.
 */
export const SRI_SCALE: Record<number, string> = {
  1: "458458", // vert
  2: "6D7934", // olive
  3: "8A6E00", // or
  4: "9F5D00", // ambre
  5: "A94500", // orange
  6: "AA321A", // brique
  7: "A71922", // rouge
};

// ── Formatage (français, jamais à la main dans les decks) ────────────────────
/** Valeur DÉJÀ en pourcentage (poids 0–100) → « 12,3 % ». */
export function pct(n: number | null | undefined): string {
  return n == null ? NC : `${n.toFixed(1).replace(".", ",")} %`;
}
/**
 * FRAIS en pourcentage → « 0,09 % » sous le point, « 1,5 % » au-dessus.
 *
 * `pct` arrondit au dixième : tout l'univers low cost s'y écrivait « 0,1 % », et
 * un deck qui compare deux ETF à 0,05 % et 0,09 % les montrait identiques.
 * Même règle que `fmtFees` côté web, pour que le document et l'écran disent le
 * même chiffre.
 */
const nfFees1 = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nfFees2 = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function fees(n: number | null | undefined): string {
  if (n == null) return NC;
  // 🛑 `Intl`, pas `toFixed` : sur 1,45 le premier rend « 1,5 » et le second
  // « 1,4 » (le binaire stocke 1,4499…). Le web formate avec `Intl` — deux
  // arrondis différents, et le deck remis au client contredit la fiche.
  return `${(Math.abs(n) < 1 ? nfFees2 : nfFees1).format(n)} %`;
}
/** Fraction (0–1) signée → « +1,2 % » (perf/vol issues du back-test). */
export function signedPctFrac(n: number | null | undefined): string {
  return n == null ? NC : `${n >= 0 ? "+" : ""}${(n * 100).toFixed(1).replace(".", ",")} %`;
}
/** Valeur DÉJÀ en pourcentage, signée → « +12,3 % » (perfs annualisées fonds). */
export function signedPctVal(n: number | null | undefined): string {
  return n == null ? NC : `${n >= 0 ? "+" : ""}${n.toFixed(1).replace(".", ",")} %`;
}
/**
 * Montant en euros arrondi à l'unité : « 612 400 € ».
 *
 * 🛑 LE SÉPARATEUR DE MILLIERS EST UNE ESPACE FINE INSÉCABLE (U+202F), et on la
 * GARDE. Les polices d'Office la rendent parfaitement (vérifié dans le XML et à
 * l'image : « 612 400 € » porte bien U+202F) : la ramener à une espace
 * ordinaire n'éviterait aucun défaut.
 *
 * C'est aussi ce que design.md §7 demande : U+202F entre la valeur et son unité
 * comme entre les milliers, pour qu'un montant ne se coupe nulle part.
 *
 * Deux espaces fines se ressemblent à l'œil et sont invisibles en diff : ne pas
 * « corriger » ce commentaire sans mesurer les codes de caractères.
 */
export function eur(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return NC;
  return `${Math.round(n).toLocaleString("fr-FR")} €`;
}
/**
 * Encours d'un fonds, en millions d'euros : « 10 776 M€ ».
 *
 * 🛑 Il se montait à la main (`${Math.round(aum / 1e6)} M€`) dans le seul deck
 * qui l'affiche, sans passer par `Intl` : l'encours d'un gros ETF s'écrivait
 * donc « 10776 M€ », sans séparateur de milliers, sur un document remis au
 * client, quand l'écran affichait « 11 Md€ » pour le même fonds. C'est le seul
 * chiffre des decks qui pouvait dépasser le millier hors d'un formateur (les
 * autres montages manuels sont des pourcentages).
 */
export function aum(euros: number | null | undefined): string {
  if (euros == null || !Number.isFinite(euros)) return NC;
  return `${Math.round(euros / 1_000_000).toLocaleString("fr-FR")} M€`;
}
/** Article SFDR d'un support. Délègue à la source unique (cf. sustainability). */
export function sfdrText(a: number | null | undefined): string {
  return sfdrShort(a);
}
export function truncate(t: string, n: number): string {
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
}

/** Date du jour au format JJ/MM/AAAA (séparateur du footer et des couvertures). */
export function dateFr(d: Date = new Date()): string {
  return d.toLocaleDateString("fr-FR");
}
