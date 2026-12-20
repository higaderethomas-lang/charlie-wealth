import pptxgen from "pptxgenjs";
import { roleSentence, CLASS_LABEL, groupByPoche, type AllocationPresentation } from "./allocationRationale";
import type { PresentationExtras } from "./presentationExtras";
import {
  C, FONT, FONT_TITLE, G, T, NC, cols, sliceColors, SRI_SCALE, pct, signedPctFrac, sfdrText, truncate,
  applyBrandAccent, eur, ramp,
} from "./pptx/theme";
import {
  coverSlide, deckSlide, deckHeader as header, deckFooter, setDeckBrand, bodyTop, stack, statRow, dataTable,
  donutWithLegend, footnote, thinLabels, axisBounds, axisOpts,
  calloutRule, CALLOUT_INSET, barRow, heatTable, sectionTitle,
  type TableCol, type Cell,
} from "./pptx/chrome";
import { showsSection } from "./cabinetPolicy";
import { estFondsEurosContrat } from "./fondsEurosContrat";

// Deck PowerPoint remis au client, généré dans le navigateur. Direction
// artistique de la charte Charlie (module lib/pptx) : papier uni, titres serif,
// couverture claire, un sujet et un chiffre par slide, anneaux légendés,
// back-test, clôture.
// Chaque section optionnelle disparaît si sa donnée manque. 100 % déterministe.
// Typographie : aucun tiret de ponctuation, séparateurs « · », virgules,
// deux-points ; valeurs absentes notées « n.c. ».
//
// Ligne éditoriale : un titre de slide NOMME son contenu, il ne le vend pas.
// « Comment cette allocation s'est comportée » est devenu « Comportement passé »,
// et les phrases qui reformulaient le titre sous le titre ont sauté. Une slide
// de convictions a disparu : elle reprenait, en plus long, les phrases de la
// slide « Rôle de chaque support » deux écrans plus haut.

// Pied de page adapté à la présentation (conseiller · date · confidentiel).
//
// `note` non renseignée = la mention par défaut du pied ; note VIDE = pas de
// mention du tout. Le cabinet peut donc retirer « Document confidentiel » d'un
// document qu'il diffuse largement, ce que le pied ne permettait pas.
function footer(slide: pptxgen.Slide, p: AllocationPresentation, page = true) {
  deckFooter(slide, { advisor: p.advisor, asOf: p.asOf, note: p.doc?.footerNote, page });
}

// Décimale française : point → virgule (design.md §7). La présentation fournit des
// nombres bruts (ex. 11.9) ; on les virgule à la frontière du deck.
const frn = (n: number | null | undefined): string => (n == null ? NC : String(n).replace(".", ","));
const pct2 = (frac: number | null | undefined): string =>
  frac == null ? NC : `${(frac * 100).toFixed(2).replace(".", ",")} %`;

/** Mois abrégé pour un axe de graphe : « janv. 21 ». */
function moisCourt(d: string | null | undefined): string {
  if (!d) return "";
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return "";
  return x.toLocaleDateString("fr-FR", { month: "short", year: "2-digit" });
}

/** Construit le deck PowerPoint (16:9) prêt à écrire. `logo` = data URI du « C »
    Charlie (facultatif) : posé sur un badge clair pour rester lisible sur la
    couverture sombre. */
export function buildAllocationDeck(p: AllocationPresentation, logo?: string, accentHex?: string): pptxgen {
  applyBrandAccent(accentHex);
  // Wordmark en haut à droite des slides de contenu, comme sur la référence.
  setDeckBrand(p.advisor);
  const x: PresentationExtras | undefined = p.extras;
  // Sections que le cabinet a retirées dans « Mon cabinet ». Le filtre est
  // POSÉ ICI, à côté de la condition de donnée : une section paraît quand elle
  // a de la matière ET que le cabinet la veut. Deux tests au même endroit, pour
  // qu'aucune slide ne puisse être ajoutée plus tard en oubliant l'un des deux.
  const montre = (k: Parameters<typeof showsSection>[1]) => showsSection(p.doc, k);
  const hasGoals = !!x && (x.goals.length > 0 || x.projection != null) && montre("projets");
  const hasExposure =
    !!x?.exposure && (x.exposure.geo.length > 0 || x.exposure.sectors.length > 0) && montre("exposition");
  const hasBt = !!x?.backtest && x.backtest.curve.length > 1 && montre("historique");

  const pptx = new pptxgen();
  pptx.layout = "LAYOUT_WIDE";
  pptx.author = p.advisor ?? "Charlie";
  pptx.title = p.title;

  // ─── 1. Couverture ──────────────────────────────────────────────────────────
  {
    // 🛑 UNE ANALYSE N'EST PAS UNE PROPOSITION. Le parcours « Analyser » reprend
    // ce constructeur, mais il part d'un portefeuille DÉTENU : aucun optimiseur
    // n'a tourné, donc ni performance cible ni volatilité attendue. La couverture
    // les afficherait à « ~0 % » et s'annoncerait « PROPOSITION
    // D'INVESTISSEMENT » au-dessus d'un titre vide.
    const analyse = p.headline.expectedReturnPct === 0 && p.headline.volatilityPct === 0;
    const chiffres: [string, string][] = analyse
      ? [
          [p.headline.weightedSri == null ? NC : `${frn(p.headline.weightedSri)} / 7`, "Risque, SRI moyen"],
          [String(p.headline.supports), "Supports"],
        ]
      : [
          [`~${frn(p.headline.expectedReturnPct)} %`, "Perf. cible / an"],
          [`~${frn(p.headline.volatilityPct)} %`, "Volatilité attendue"],
          [p.headline.weightedSri == null ? NC : `${frn(p.headline.weightedSri)} / 7`, "Risque, SRI moyen"],
          [String(p.headline.supports), "Supports"],
        ];
    const s = coverSlide(pptx, {
      logo,
      eyebrow: analyse ? "Analyse de portefeuille" : "Proposition d'investissement",
      title: p.title,
      subtitle: [p.subtitle, p.asOf].filter(Boolean).join("   ·   "),
      tiles: chiffres,
      confidential: p.doc?.confidential,
    });
    footer(s, p, false);
  }

  // 🛑 PAS DE SOMMAIRE. Un document de dix slides se feuillette : une page
  // entière dont le seul contenu serait la liste des pages suivantes ne dit
  // rien, et c'est très exactement le « rien de décoratif » du principe 1 de
  // design.md. Pas de sommaire dans un deck Charlie, quel qu'il soit.

  // ─── 2. Allocation cible ────────────────────────────────────────────────────
  {
    const s = deckSlide(pptx);
    header(s, "Allocation cible");
    const top = bodyTop();

    const labels = p.classBreakdown.map((c) => c.label);
    const colors = sliceColors(labels);
    // Les chiffres clés du bas ancrent tout le reste : l'anneau se dimensionne
    // par rapport à eux, pas l'inverse.
    const statsY = 5.62;

    // Anneau seul, sans légende : le tableau de droite donne déjà les mêmes
    // libellés et les mêmes poids, la légende les imprimait une troisième fois
    // (et les tronquait, faute de place). C'est le tableau qui sert de légende,
    // par une pastille en tête de ligne.
    // Cadre carré borné par la rangée de chiffres : à 4,1″ de haut, le bas de
    // l'anneau venait toucher le filet des chiffres clés (5,87 > 5,62).
    const donutH = statsY - top - 0.3;
    s.addChart(
      "doughnut",
      [{ name: "Allocation", labels, values: p.classBreakdown.map((c) => c.weight) }],
      {
        x: G.M + 0.3, y: top + 0.15, w: donutH, h: donutH,
        chartColors: colors, holeSize: 64,
        showLegend: false, showTitle: false, showValue: false,
        dataBorder: { pt: 2, color: C.cream },
      },
    );

    const tCols: TableCol[] = [
      { label: "", w: 0.22 },
      { label: "Classe d'actifs", w: 2.45 },
      { label: "Poids", w: 0.95, align: "right" },
      { label: "Rôle", w: 3.1 },
    ];
    dataTable(s, {
      cols: tCols, x: 5.9, y: top, rowH: 0.46,
      rows: p.classBreakdown.map((c, i): Cell[] => [
        { text: "■", color: colors[i], size: 15 },
        { text: c.label, color: C.ink, bold: true },
        { text: pct(c.weight), color: C.clay, bold: true },
        { text: c.role, color: C.muted },
      ]),
    });

    statRow(s, [
      {
        value: pct2(x?.avgTer),
        label: x?.avgTerExcludesScpi
          ? "Frais courants moyens / an, hors SCPI"
          : "Frais courants moyens / an",
      },
      { value: x?.effectiveHoldings == null ? NC : frn(Math.round(x.effectiveHoldings * 10) / 10), label: "Lignes effectives" },
      {
        value: x?.projection ? eur(x.projection.projectedEur) : NC,
        label: x?.projection ? `Projection à ${x.projection.horizonYears} ans, non garantie` : "Projection",
      },
    ], statsY);
    footer(s, p);
  }

  // ─── 3. Projets du client ───────────────────────────────────────────────────
  if (hasGoals && x) {
    const s = deckSlide(pptx);
    header(s, "Projets du client");
    let y = bodyTop();

    if (x.projection) {
      calloutRule(s, G.M, y, 0.92);
      s.addText(
        // Le plan de versements complet : capital (étalé ou non) + mensualités.
        // Sans lui, la projection semble sortir du seul capital initial.
        `${x.projection.amountEur > 0 ? `${eur(x.projection.amountEur)} investis ${x.projection.spreadMonths >= 2 ? `sur ${x.projection.spreadMonths} mois` : "aujourd'hui"}` : ""}${
          x.projection.amountEur > 0 && x.projection.monthlyEur > 0 ? " + " : ""
        }${x.projection.monthlyEur > 0 ? `${eur(x.projection.monthlyEur)} par mois` : ""} ≈ ${eur(x.projection.projectedEur)} à ${x.projection.horizonYears} ans`,
        { x: G.M + CALLOUT_INSET, y: y + 0.1, w: G.W - CALLOUT_INSET, h: 0.42, fontFace: FONT, fontSize: 15, color: C.ink, bold: true, margin: 0, valign: "middle" },
      );
      s.addText("Au rendement cible, hors frais et fiscalité.",
        { x: G.M + CALLOUT_INSET, y: y + 0.52, w: G.W - CALLOUT_INSET, h: 0.28, fontFace: FONT, fontSize: T.micro, color: C.ink2, margin: 0, valign: "middle" });
      y += 1.16;
    }

    // 🛑 UNE PROBABILITÉ SE MONTRE, ELLE NE S'ÉCRIT PAS SEULE. Des lignes de
    // texte avec un pourcentage à droite ne disent pas, d'un coup d'œil, lequel
    // des projets tient et lequel décroche : il faudrait comparer « 82 % » à
    // « 44 % » de tête, sur deux lignes éloignées. La jauge donne le classement
    // avant la lecture, et le ton (vert / or / rouge) dit le verdict.
    //
    // La barre EST la donnée : sa longueur est la probabilité, pas une
    // décoration à côté du chiffre.
    const goals = x.goals.slice(0, x.projection ? 4 : 5);
    const sp = stack(goals.length, { top: y, bottom: G.NOTE - 0.2, max: 1.12 });
    y = sp.y0;
    // Colonne de droite : la cible et l'horizon, alignés d'un projet à l'autre.
    // Ils étaient noyés dans la phrase de détail, où deux montants ne se
    // comparent pas.
    const CIBLE_W = 2.5;
    const JAUGE_W = G.W - CIBLE_W - 0.4;
    goals.forEach((g) => {
      const tone = g.successProb == null ? C.red : g.successProb >= 0.75 ? C.green : g.successProb >= 0.5 ? C.gold : C.red;
      const verdict = g.successProb == null ? "hors de portée" : `${Math.round(g.successProb * 100)} %`;
      s.addShape("rect", { x: G.M, y, w: G.W, h: 0.02, fill: { color: C.lineSoft } });
      barRow(s, {
        x: G.M, y: y + 0.1, w: JAUGE_W,
        label: g.label,
        value: verdict,
        // Un projet hors de portée n'a pas de jauge à remplir : la barre reste
        // à vide, ce qui se lit mieux qu'un trait de courtoisie.
        frac: g.successProb ?? 0,
        color: tone,
        strong: true,
      });
      s.addText(
        `${g.priorityLabel} · ${eur(g.initialEur)} affectés` +
        (g.monthlyEur > 0 ? ` + ${eur(g.monthlyEur)} par mois` : "") +
        (g.requiredReturn != null ? ` · rendement requis ${g.requiredReturn <= 0 ? "nul" : `${(g.requiredReturn * 100).toFixed(1).replace(".", ",")} % par an`}` : ""),
        { x: G.M, y: y + 0.66, w: JAUGE_W, h: 0.28, fontFace: FONT, fontSize: T.micro, color: C.muted, margin: 0, valign: "middle" },
      );
      s.addText(eur(g.targetEur), {
        x: G.M + JAUGE_W + 0.4, y: y + 0.14, w: CIBLE_W, h: 0.32, fontFace: FONT, fontSize: T.body,
        color: C.ink, bold: true, align: "right", margin: 0, valign: "middle",
      });
      s.addText(`à ${g.years} ans`, {
        x: G.M + JAUGE_W + 0.4, y: y + 0.46, w: CIBLE_W, h: 0.28, fontFace: FONT, fontSize: T.micro,
        color: C.muted, align: "right", margin: 0, valign: "middle",
      });
      y += sp.step;
    });
    footnote(s, "La jauge est la probabilité d'atteindre la cible, estimée par simulation Monte Carlo, hors frais et fiscalité.");
    footer(s, p);
  }

  // ─── 4. Exposition réelle ───────────────────────────────────────────────────
  if (hasExposure && x?.exposure) {
    const s = deckSlide(pptx);
    // 🛑 SOUS-TITRE RETIRÉ. « Par transparence des fonds, pondérée par les poids
    // du portefeuille » disait la MÉTHODE, et la note de bas de page la disait
    // déjà, une ligne plus bas : deux phrases pour la même chose, dont l'une
    // volait 0,36 po de haut aux deux anneaux qui sont le sujet de la page.
    header(s, "Exposition réelle");
    const top = bodyTop() + 0.52;
    const { w, x: cx } = cols(2, 0.7);
    // Les anneaux prennent la hauteur rendue par le sous-titre : 3,1 po sur une
    // page de 7,5 laissait une bande vide entre la légende et la note.
    const size = 3.5;

    const draw = (title: string, expo: { label: string; weight: number }[], gx: number) => {
      if (expo.length === 0) return;
      donutWithLegend(s, {
        x: gx, y: top, size, w, title,
        items: expo.map((e) => ({ label: truncate(e.label, 22), value: e.weight, text: pct(e.weight) })),
        colors: sliceColors(expo.map((e) => e.label)),
      });
    };
    draw("Répartition géographique", x.exposure.geo, cx(0));
    draw("Répartition sectorielle", x.exposure.sectors, cx(1));

    footnote(s, "Calculé par transparence des fonds, pondéré par les poids du portefeuille, sur la part dont la composition est publiée par les sociétés de gestion.");
    footer(s, p);
  }

  // ─── 6. Supports retenus ────────────────────────────────────────────────────
  {
    const s = deckSlide(pptx);
    header(s, "Supports retenus");

    // Colonnes portées par les données : une colonne entièrement « n.c. »
    // occupait de la place pour ne rien dire (c'était le cas de la note).
    const hasRating = p.table.some((l) => l.rating != null);
    const hasSri = p.table.some((l) => l.sri != null);
    const hasTer = p.table.some((l) => l.ter != null);
    const nameW = 3.5 + (hasRating ? 0 : 0.75) + (hasSri ? 0 : 0.7) + (hasTer ? 0 : 0.9);

    const tCols: TableCol[] = [
      { label: "Classe d'actifs", w: 2.35 },
      { label: "Fonds", w: nameW },
      { label: "ISIN", w: 1.7 },
      { label: "Poids", w: 1.0, align: "right" },
      ...(hasSri ? [{ label: "SRI", w: 0.7, align: "center" as const }] : []),
      { label: "SFDR", w: 0.85, align: "center" },
      ...(hasRating ? [{ label: "Note", w: 0.75, align: "center" as const }] : []),
      ...(hasTer ? [{ label: "Frais", w: 0.9, align: "right" as const }] : []),
    ];

    // Exclusions demandées mais non vérifiables sur un support : le document
    // remis au client le dit, ligne à ligne, plutôt que de laisser croire que
    // tout le portefeuille a été contrôlé.
    const unverified = p.table.some((l) => l.exclusionsUnverified);
    // 🛑 LE TABLEAU S'ARRÊTE AU-DESSUS DE LA RANGÉE DE REPÈRES. Il prenait la
    // hauteur jusqu'à `G.BOTTOM` et, sur six lignes, s'arrêtait bien avant :
    // restait une bande vide d'un pouce et demi en pied de page.
    const statsY = 5.72;
    // Poche par poche, comme à l'écran : les supports rangés par classe
    // d'actifs, dans l'ordre de l'allocation cible. La classe n'est écrite
    // qu'en tête de sa poche ; le poids de la poche est sur la slide
    // « Allocation cible », il ne se répète pas ici. La colonne lisait
    // `category`, le champ brut, qui contredisait la classe des graphes.
    const lignes = groupByPoche(p.table, p.classBreakdown).flatMap((poche) =>
      poche.lines.map((l, i) => ({ l, classe: i === 0 ? poche.label : "" })),
    );
    const end = dataTable(s, {
      cols: tCols, y: bodyTop(), rowH: Math.min(0.66, (statsY - 0.35 - bodyTop()) / (p.table.length + 1)),
      rows: lignes.map(({ l, classe }): Cell[] => [
        { text: classe, color: C.muted, bold: true },
        {
          text: truncate(l.name, l.exclusionsUnverified ? 40 : 42) + (l.exclusionsUnverified ? " *" : ""),
          color: C.ink,
          bold: true,
        },
        { text: estFondsEurosContrat(l.isin) ? "-" : l.isin, color: C.muted },
        { text: pct(l.weight), color: C.clay, bold: true },
        ...(hasSri ? [{ text: l.sri == null ? NC : String(l.sri) }] : []),
        { text: sfdrText(l.sfdr) },
        ...(hasRating ? [{ text: l.rating == null ? NC : `${l.rating}/5` }] : []),
        ...(hasTer ? [{ text: l.ter == null ? NC : pct2(l.ter) }] : []),
      ]),
    });

    // Ce que la lecture ligne à ligne ne donne pas : les agrégats de la
    // sélection. Le lecteur les calculait de tête en balayant la colonne des
    // poids, ou ne les calculait pas.
    const poidsTotal = p.table.reduce((a, l) => a + l.weight, 0) || 1;
    const partActions = p.classBreakdown
      .filter((c) => /action/i.test(c.label))
      .reduce((a, c) => a + c.weight, 0);
    const plusGros = p.table.reduce((a, l) => (l.weight > a.weight ? l : a), p.table[0]);
    const partArt8plus = p.table
      .filter((l) => l.sfdr === 8 || l.sfdr === 9)
      .reduce((a, l) => a + l.weight, 0);
    statRow(s, [
      { value: String(p.table.length), label: "Supports" },
      { value: pct(partActions), label: "Part actions" },
      { value: plusGros ? pct((plusGros.weight / poidsTotal) * 100) : NC, label: "Poids du plus gros support" },
      { value: pct(partArt8plus), label: "Part classée Art. 8 ou 9" },
    ], statsY);

    if (unverified) {
      footnote(s, "* L'outil n'a pas pu vérifier les exclusions demandées sur ce support : à contrôler dans le document d'informations clés avant souscription.");
    } else if (end < G.BOTTOM - 0.6) {
      footnote(s, "Le niveau de risque (SRI) va de 1 à 7, tel qu'indiqué dans le document d'informations clés du support.");
    }
    footer(s, p);
  }

  // ─── 6. Profil de risque ────────────────────────────────────────────────────
  if (montre("risque")) {
    const s = deckSlide(pptx);
    // 🛑 SOUS-TITRE RETIRÉ. Il redisait le SRI moyen et le nom du profil, tous
    // deux déjà portés par la couverture (« 3,2 / 7 · RISQUE, SRI MOYEN » et le
    // titre du portefeuille). Un chiffre, une slide.
    header(s, "Profil de risque");
    const top = bodyTop();

    // HISTOGRAMME VERTICAL sur l'échelle SRI complète (1 à 7) : les barres
    // horizontales ne montraient que les niveaux portés — on ne voyait ni où
    // le portefeuille se place sur l'échelle, ni les niveaux vides. Une
    // colonne par niveau, le poids au-dessus, le niveau en dessous ; les
    // niveaux à zéro gardent leur place (c'est l'échelle qui parle).
    const dist = new Map(p.riskProfile.sriDistribution.map((b) => [b.sri, b.weight]));
    const maxW = Math.max(1, ...p.riskProfile.sriDistribution.map((b) => b.weight));
    const chartX = G.M;
    // 7,5 et non 8,4 : l'anneau de durabilité posé dans ce qui restait à droite
    // n'avait plus que 0,99 po pour sa légende, soit une largeur de texte
    // NÉGATIVE — « Art. 8 » sortait coupé en « Ar » puis « 8 » à la ligne.
    const chartW = 7.5;
    const baseY = G.BOTTOM - 0.5;
    const chartH = baseY - top - 0.55;
    const slotW = chartW / 7;
    const colW = 0.62;
    for (let sri = 1; sri <= 7; sri++) {
      const w = dist.get(sri) ?? 0;
      const cx = chartX + (sri - 1) * slotW + (slotW - colW) / 2;
      if (w > 0) {
        const h = Math.max(0.06, (w / maxW) * chartH);
        s.addShape("rect", {
          x: cx, y: baseY - h, w: colW, h,
          fill: { color: SRI_SCALE[sri] ?? C.clay },
        });
        s.addText(pct(w), {
          x: cx - 0.25, y: baseY - h - 0.34, w: colW + 0.5, h: 0.28, fontFace: FONT,
          fontSize: T.meta, color: C.ink, bold: true, align: "center", margin: 0, valign: "middle",
        });
      }
      s.addText(String(sri), {
        x: cx - 0.25, y: baseY + 0.08, w: colW + 0.5, h: 0.26, fontFace: FONT,
        fontSize: T.meta, color: w > 0 ? C.ink2 : C.muted, bold: w > 0,
        align: "center", margin: 0, valign: "middle",
      });
    }
    // Socle de l'échelle, puis son intitulé sous les niveaux.
    s.addShape("rect", { x: chartX, y: baseY, w: chartW, h: 0.016, fill: { color: C.line } });
    s.addText("NIVEAU DE RISQUE SRI", {
      x: chartX, y: baseY + 0.36, w: chartW, h: 0.24, fontFace: FONT, fontSize: T.label,
      color: C.muted, bold: true, charSpacing: 1.2, align: "center", margin: 0, valign: "middle",
    });

    // 🛑 LA DURABILITÉ DEVIENT UN ANNEAU. Elle tenait en deux ou trois lignes de
    // texte posées dans le quart haut de la moitié droite : les trois quarts de
    // cette moitié restaient blancs, et deux pourcentages alignés l'un sous
    // l'autre ne montrent pas une répartition, ils l'énoncent. L'anneau la
    // montre, sur la forme employée partout ailleurs dans le document.
    const sfdr = p.riskProfile.sfdrDistribution.filter((d) => d.weight > 0);
    if (sfdr.length > 0) {
      const gx = chartX + chartW + 0.5;
      const gw = G.M + G.W - gx;
      donutWithLegend(s, {
        x: gx, y: top + 0.9, size: 2.1, w: gw, title: "Durabilité (SFDR)",
        items: sfdr.map((d) => ({
          label: sfdrText(typeof d.article === "number" ? d.article : null),
          value: d.weight,
          text: pct(d.weight),
        })),
        // Échelle de l'accent comme toute ventilation du document : la part la
        // plus lourde est la plus foncée. Les tons sémantiques (vert Art. 9) ne
        // s'appliquent pas ici — ce n'est pas un gain ni une perte, c'est une
        // série.
        colors: sliceColors(sfdr.map((d) => sfdrText(typeof d.article === "number" ? d.article : null))),
      });
      // 🛑 RIEN SOUS L'ANNEAU. « Lignes effectives » y avait été posé pour
      // meubler : la slide « Allocation cible » l'affiche déjà, en grand, dans
      // sa rangée de repères. Un chiffre, une slide.
    }
    footer(s, p);
  }

  // ─── 7. Corrélation des supports ────────────────────────────────────────────
  // 🛑 CETTE DONNÉE EXISTAIT ET NE SORTAIT NULLE PART. `PresentationExtras`
  // porte la matrice de corrélation depuis l'origine, l'atelier l'affiche à
  // l'écran, et le document remis au client ne la montrait pas — alors que
  // c'est elle qui justifie une allocation à six lignes plutôt qu'à deux. Deux
  // supports corrélés à 0,9 font un seul pari ; le tableau des poids ne le dit
  // pas, la matrice si.
  if (x?.correlation && x.correlation.names.length >= 2 && montre("correlation")) {
    const co = x.correlation;
    // Au-delà de huit lignes, les cases descendent sous le seuil où le chiffre
    // se lit : on garde les huit premiers supports, qui sont les plus lourds
    // (la matrice arrive dans l'ordre du tableau, poids décroissant).
    const n = Math.min(8, co.names.length);
    const s = deckSlide(pptx);
    header(s, "Corrélation des supports");
    const top = bodyTop();
    const matrice = co.matrix.slice(0, n).map((r) => r.slice(0, n));

    // 🛑 L'ÉCHELLE S'ÉTALE SUR LES VALEURS RÉELLES, PAS SUR [-1, 1]. Rapportées
    // à l'intervalle théorique, des corrélations qui vont de −0,04 à 0,41
    // tombent toutes entre 0,48 et 0,71 de l'échelle : cinq teintes voisines,
    // une grille uniforme, et la seule chose que la page devait montrer — quels
    // supports bougent ensemble — devenue invisible. On borne sur le minimum et
    // le maximum HORS DIAGONALE : la diagonale vaut 1 par construction et
    // écraserait le haut de l'échelle à elle seule.
    const horsDiag = matrice
      .flatMap((r, i) => r.map((v, j) => (i === j ? null : v)))
      .filter((v): v is number => v != null);
    const lo = horsDiag.length ? Math.min(...horsDiag) : 0;
    const hi = horsDiag.length ? Math.max(...horsDiag) : 1;
    const amplitude = hi - lo;

    heatTable(s, {
      x: G.M, y: top, w: G.W, h: G.NOTE - top - 0.3,
      labels: co.names.slice(0, n),
      matrix: matrice,
      // La diagonale reste au plus clair : « un fonds est corrélé à 1,00 avec
      // lui-même » n'apprend rien et n'a pas à être la case la plus foncée de
      // la page. Une amplitude nulle (toutes les valeurs égales) rendrait
      // l'échelle indéfinie : on la pose alors au milieu.
      intensite: (v) => (v >= 0.999 ? 0 : amplitude > 0.001 ? (v - lo) / amplitude : 0.5),
      texte: (v) => v.toFixed(2).replace(".", ","),
      echelle: ramp(6),
    });
    footnote(s, "Corrélation des variations hebdomadaires sur la période disponible. Plus la case est foncée, plus les deux supports évoluent ensemble.");
    footer(s, p);
  }

  // ─── 8. Comportement passé ──────────────────────────────────────────────────
  if (hasBt && x?.backtest) {
    const bt = x.backtest;
    const s = deckSlide(pptx);
    // 🛑 LA BASE DE CALCUL DESCEND EN NOTE DE BAS DE PAGE. Elle occupait un
    // sous-titre pendant qu'une note en pied disait déjà une autre mention
    // légale : deux bandes de petit texte pour la même page, l'une prise sur la
    // hauteur du graphe. Elles n'en font plus qu'une, et la courbe gagne le
    // tiers de pouce.
    header(s, "Historique");
    const top = bodyTop();

    // Mois abrégé sur l'axe (« janv. 21 ») : en toutes lettres, « Janvier 2021 »
    // ne tient pas dans un pas de catégorie et PowerPoint incline alors toutes
    // les étiquettes. La forme longue reste au sous-titre, où elle se lit.
    const labels = thinLabels(bt.curve.map((c) => moisCourt(c.d)), 7);
    const pv = bt.curve.map((c) => c.p) as number[];
    const bv = bt.curve.map((c) => c.b) as number[];
    const bounds = axisBounds([...pv, ...bv]);

    s.addChart(
      "line",
      [
        { name: "Portefeuille", labels, values: pv },
        { name: bt.benchmarkLabel, labels, values: bv },
      ],
      {
        x: G.M - 0.2, y: top, w: 8.3, h: G.BOTTOM - top - 0.1,
        // Portefeuille à l'accent du cabinet, indice en gris neutre : c'est le
        // repère, pas la donnée du client. Le gris ne peut se confondre avec
        // aucune couleur de marque, quelle que soit la teinte reçue.
        chartColors: [C.clay, C.curve2],
        lineSize: 2.25, lineSmooth: true, lineDataSymbol: "none",
        showLegend: true, legendPos: "b", legendFontSize: T.label, legendColor: C.ink2,
        ...axisOpts(),
        ...(bounds ? { valAxisMinVal: bounds.min, valAxisMaxVal: bounds.max } : {}),
      },
    );

    const cmpCols: TableCol[] = [
      { label: "Indicateur", w: 1.6 },
      { label: "Portefeuille", w: 1.15, align: "right" },
      { label: truncate(bt.benchmarkLabel, 12), w: 1.15, align: "right" },
    ];
    dataTable(s, {
      cols: cmpCols, x: 8.8, y: top, rowH: 0.46,
      rows: ([
        ["Perf. annualisée", signedPctFrac(bt.portfolio.annual_return), signedPctFrac(bt.benchmark?.annual_return)],
        ["Perf. totale", signedPctFrac(bt.portfolio.total_return), signedPctFrac(bt.benchmark?.total_return)],
        ["Volatilité", pct(bt.portfolio.volatility == null ? null : bt.portfolio.volatility * 100), pct(bt.benchmark?.volatility == null ? null : bt.benchmark.volatility * 100)],
        ["Perte maximale", pct(bt.portfolio.max_drawdown == null ? null : bt.portfolio.max_drawdown * 100), pct(bt.benchmark?.max_drawdown == null ? null : bt.benchmark.max_drawdown * 100)],
      ] as [string, string, string][]).map(([k, a, b]): Cell[] => [
        { text: k, color: C.ink2 },
        { text: a, color: C.ink, bold: true },
        { text: b, color: C.muted },
      ]),
    });

    footnote(s,
      `Supports aux poids proposés${bt.periodLabel ? `, ${bt.periodLabel}` : ""}, face à l'indice ${bt.benchmarkLabel}, base 100, hors frais du contrat. ` +
      "Les performances passées ne préjugent pas des performances futures.");
    footer(s, p);
  }

  // ─── 10. Rôle de chaque support ─────────────────────────────────────────────
  // Une ligne par support, pas une carte : les cartes étaient calées sur une
  // hauteur fixe et laissaient un tiers de vide sous chaque phrase.
  if (montre("roles")) {
    const s = deckSlide(pptx);
    header(s, "Rôle de chaque support");
    const top = bodyTop();
    const items = p.table.slice(0, 8);
    const { step, y0 } = stack(items.length, { top, max: 0.86 });

    // Poids le plus fort de la page : c'est lui qui donne l'échelle des barres.
    // Sans référence commune, deux pages du même document ne se comparent pas.
    const poidsMax = Math.max(...items.map((l) => l.weight), 1);
    const teintes = sliceColors(items.map((l) => l.name));

    items.forEach((l, i) => {
      const y = y0 + i * step;
      s.addShape("rect", { x: G.M, y, w: G.W, h: 0.02, fill: { color: C.lineSoft } });
      // 🛑 UNE BARRE, PAS SEULEMENT UN CHIFFRE. Des lignes de texte alignées
      // obligeraient le conseiller à lire chaque pourcentage pour voir lequel
      // pèse. La barre donne le classement d'un coup d'œil, sans ajouter une
      // donnée que le document ne porte pas déjà.
      const barreY = y + step - 0.14;
      s.addShape("rect", { x: G.M, y: barreY, w: G.W, h: 0.05, fill: { color: C.paper2 } });
      s.addShape("rect", {
        x: G.M, y: barreY, w: Math.max(0.05, (l.weight / poidsMax) * G.W), h: 0.05,
        fill: { color: teintes[i] },
      });
      s.addText(truncate(l.name, 52), {
        x: G.M, y: y + 0.08, w: 8.4, h: 0.3, fontFace: FONT, fontSize: T.section,
        color: C.ink, bold: true, margin: 0, valign: "middle",
      });
      s.addText(pct(l.weight), {
        x: G.M + 8.6, y: y + 0.08, w: 3.5, h: 0.3, fontFace: FONT, fontSize: T.section,
        color: C.clay, bold: true, align: "right", margin: 0, valign: "middle",
      });
      s.addText(roleSentence(l), {
        x: G.M, y: y + 0.38, w: 8.4, h: 0.3, fontFace: FONT, fontSize: T.meta,
        color: C.ink2, margin: 0, valign: "middle",
      });
      // À droite, ce que le tableau de détail ne donne PAS : le couple
      // rendement/volatilité attendu. Répéter SRI et SFDR ici les aurait
      // imprimés deux fois dans le même document. La classe canonique sert de
      // repli quand la catégorie du référentiel est vide : certaines lignes
      // (VEGA, Swiss Life…) sortaient sans dire ce qu'elles sont.
      s.addText(
        [
          l.category ?? CLASS_LABEL[l.assetClass],
          `~${(l.expectedReturn * 100).toFixed(1).replace(".", ",")} % attendu`,
          `vol. ~${(l.volatility * 100).toFixed(1).replace(".", ",")} %`,
        ].filter(Boolean).join("  ·  "),
        { x: G.M + 6.1, y: y + 0.38, w: 6.0, h: 0.3, fontFace: FONT, fontSize: T.micro, color: C.muted, align: "right", margin: 0, valign: "middle" },
      );
    });
    footer(s, p);
  }

  // ─── 10. Clôture : étapes + mentions ────────────────────────────────────────
  {
    // Clôture sur le MÊME papier que le reste : le document se ferme comme il
    // s'est ouvert, sans bascule en sombre.
    const s = deckSlide(pptx);
    // La page porte TOUJOURS les mentions ; la frise, elle, peut être retirée
    // par le cabinet. Son titre suit donc ce qu'elle montre réellement, au lieu
    // d'annoncer des étapes absentes.
    const avecEtapes = montre("etapes");
    header(s, avecEtapes ? "Prochaines étapes" : "Mentions");
    // « Cette proposition » n'a pas de sens sur une analyse : le portefeuille est
    // déjà en place, on en discute les suites. Les étapes écrites par le cabinet
    // priment sur les deux jeux par défaut : c'est sa façon de travailler.
    const analyse = p.headline.expectedReturnPct === 0 && p.headline.volatilityPct === 0;
    const steps = p.doc?.nextSteps?.length
      ? p.doc.nextSteps.slice(0, 4)
      : analyse
        ? ["Nous échangeons sur cette analyse", "Vous décidez des arbitrages", "Nous mettons en place, puis nous suivons"]
        : ["Nous échangeons sur cette proposition", "Vous validez le dossier", "Nous mettons en place, puis nous suivons"];

    // 🛑 UNE FRISE, PAS UNE COLONNE. Trois étapes empilées à gauche laissaient
    // les deux tiers droits de la page blancs ET un pouce de vide entre chaque
    // ligne : la page la plus creuse du document, pour son contenu le plus
    // maigre. En frise, les trois étapes occupent la largeur, le bloc tient sur
    // un pouce de haut, et la page rend la place aux mentions — qui, elles,
    // portent une obligation.
    // Ordonnée courante : la page se compose du haut vers le bas, chaque bloc
    // poussant le suivant. Les mentions étaient posées à une ordonnée FIXE
    // (3,9) ; dès qu'un bloc disparaissait au-dessus, elles gardaient leur trou.
    let y = bodyTop();
    if (avecEtapes) {
      const { w: sw, x: sx } = cols(steps.length, 0.5);
      const stepY = y + 0.35;
      steps.forEach((t, i) => {
        const cx = sx(i);
        const d = 0.46;
        s.addShape("ellipse", { x: cx, y: stepY, w: d, h: d, fill: { color: C.ink } });
        s.addText(String(i + 1).padStart(2, "0"), {
          x: cx, y: stepY, w: d, h: d, fontFace: FONT, fontSize: 12,
          color: C.paper, bold: true, align: "center", margin: 0, valign: "middle",
        });
        s.addText(t, {
          x: cx, y: stepY + 0.62, w: sw, h: 0.72, fontFace: FONT_TITLE, fontSize: 15,
          color: C.ink, margin: 0, valign: "top",
        });
        // Filet de séparation entre deux étapes : la frise se lit de gauche à
        // droite, il faut que la coupure se voie.
        if (i > 0) {
          s.addShape("rect", { x: cx - 0.25, y: stepY, w: 0.01, h: 1.3, fill: { color: C.line } });
        }
      });
      y = stepY + 1.5;
    }

    // Coordonnées du conseiller : la seule chose que le client cherchera sur ce
    // document une fois la réunion passée. Le pied de page porte le nom du
    // cabinet, jamais de quoi le joindre.
    const contact = (p.doc?.contactLines ?? []).filter(Boolean);
    if (contact.length > 0) {
      sectionTitle(s, "Votre conseiller", G.M, y);
      contact.forEach((ligne, i) => {
        s.addText(ligne, {
          x: G.M, y: y + 0.34 + i * 0.26, w: G.W, h: 0.26, fontFace: FONT,
          fontSize: i === 0 ? T.body : T.meta, color: i === 0 ? C.ink : C.muted,
          margin: 0, valign: "middle",
        });
      });
      y += 0.34 + contact.length * 0.26 + 0.24;
    }

    // 🛑 PAS DE RAPPEL CHIFFRÉ ICI. La tentation est forte de meubler le bas de
    // cette page avec les chiffres clés du portefeuille — c'est exactement la
    // redondance que design.md interdit : la couverture les porte déjà, en
    // grand. Le vide en BAS d'une page se lit comme de la respiration ; celui
    // du MILIEU se lisait comme un trou, et c'est lui qu'on vient de combler en
    // passant les étapes en frise.

    // 🛑 PAS de bandeau d'acquisition Charlie ici. Un deck que le cabinet a
    // teinté à SA marque et qu'il remet à SON client ne porte aucune publicité
    // pour l'outil au milieu d'une proposition d'investissement. Pas de
    // démarchage Charlie dans un document destiné au client final.
    // Mentions légales du cabinet : une ligne, ancrée en BAS de page, au-dessus
    // du pied. Elle ne se mêle pas aux mentions du document — les quatre
    // premières disent le risque au client, celle-ci dit qui parle.
    const legal = p.doc?.legalLine?.trim();
    const legalY = 6.16;
    if (legal) {
      s.addText(legal, {
        x: G.M + 0.1, y: legalY, w: G.W - 0.2, h: 0.42, fontFace: FONT, fontSize: 7.5,
        color: C.muted, margin: 0, valign: "top",
      });
    }

    // Les mentions occupent tout ce qui reste entre le dernier bloc et la ligne
    // légale.
    //
    // 🛑 LE CORPS SE DÉDUIT DE LA PLACE, il ne se décide pas sur le nombre de
    // mentions. Un seuil fixe (« au-delà de six ») ignorait ce qui les précède :
    // avec les étapes ET un bloc de coordonnées au-dessus, cinq mentions ont
    // moins d'un pouce et demi et débordent sous le pied de page, tandis que
    // sept mentions seules sur la page tiennent très bien à 9 pt. On mesure donc
    // la hauteur par mention et on resserre seulement quand elle manque.
    const disclaimersY = y + 0.1;
    const disclaimersH = Math.max(0.9, (legal ? legalY - 0.12 : G.NOTE) - disclaimersY);
    const parLigne = disclaimersH / Math.max(1, p.disclaimers.length);
    const serre = parLigne < 0.3;
    s.addText(
      p.disclaimers.map((d, i) => ({
        text: d,
        // breakLine obligatoire : sans lui, pptxgenjs colle tous les runs en un
        // seul paragraphe (pavé illisible).
        options: {
          bullet: { code: "00B7", indent: 12 }, breakLine: i < p.disclaimers.length - 1,
          color: C.muted, fontSize: serre ? 8 : T.micro,
          paraSpaceAfter: serre ? 3 : 7, fontFace: FONT,
        },
      })),
      { x: G.M + 0.1, y: disclaimersY, w: G.W - 0.2, h: disclaimersH, valign: "top" },
    );
    footer(s, p);
  }

  return pptx;
}
