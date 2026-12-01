import pptxgen from "pptxgenjs";
import { rebase100, type Pt } from "./pdf/chartMath";
import type { FundComposition } from "./pdf/pdfData";
import {
  C, FONT, G, T, NC, cols, eur, aum, pct, fees, signedPctVal, sliceColors, ramp, truncate, sfdrText,
  applyBrandAccent, dateFr,
} from "./pptx/theme";
import {
  coverSlide, deckSlide, deckHeader, deckFooter, bodyTop, statRow, dataTable,
  donutWithLegend, sectionTitle, footnote, thinLabels, axisBounds, axisOpts,
  type TableCol, type Cell, setDeckBrand
} from "./pptx/chrome";

// Deck PowerPoint du rapport de fonds (fiche unique ou comparatif), généré côté
// serveur (route /api/rapport/pptx) car il s'appuie sur des données de base
// (VL base 100, composition). Charte partagée (module lib/pptx) : couverture
// sombre, comparatif en tableau, une slide épurée par fonds. 100 % déterministe.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Fund = Record<string, any>;

const DISCLAIMER =
  "Aide à la décision pour le CGP/CIF. Ne constitue pas un conseil en investissement au sens MiFID II. " +
  "Les performances passées ne préjugent pas des performances futures.";

// TER stocké en fraction en base → % ; tolère une valeur déjà en %.
function terPct(f: Fund): number | null {
  const raw = f.ongoing_charges ?? f.ter;
  if (raw == null || !Number.isFinite(Number(raw))) return null;
  const v = Number(raw);
  return v < 1 ? v * 100 : v;
}
/** Ratio stocké tantôt en fraction, tantôt en pourcentage (volatilité, drawdown). */
function ratioPct(raw: number | null | undefined): string {
  if (raw == null || !Number.isFinite(Number(raw))) return NC;
  const v = Number(raw);
  return pct(Math.abs(v) < 1 ? v * 100 : v);
}
function median(xs: (number | null)[]): number | null {
  const v = xs.filter((n): n is number => n != null && Number.isFinite(n)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
function mean(xs: (number | null)[]): number | null {
  const v = xs.filter((n): n is number => n != null && Number.isFinite(n));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

// Interpolation linéaire d'une série (triée) à l'instant t.
function interp(pts: Pt[], t: number): number {
  if (t <= pts[0].t) return pts[0].v;
  if (t >= pts[pts.length - 1].t) return pts[pts.length - 1].v;
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].t >= t) {
      const a = pts[i - 1], b = pts[i];
      const r = (t - a.t) / (b.t - a.t || 1);
      return a.v + (b.v - a.v) * r;
    }
  }
  return pts[pts.length - 1].v;
}
function cleanSorted(series: Pt[] | undefined): Pt[] {
  return (series ?? []).filter((p) => Number.isFinite(p.t) && Number.isFinite(p.v)).sort((a, b) => a.t - b.t);
}
function tickLabels(minT: number, maxT: number, n: number): string[] {
  return Array.from({ length: n }, (_, i) => {
    const t = minT + ((maxT - minT) * i) / (n - 1);
    return new Date(t).toLocaleDateString("fr-FR", { month: "short", year: "2-digit" }).replace(".", "");
  });
}

// Chart natif multi-séries base 100, catégories alignées sur une échelle commune.
function multiSeriesChart(
  named: { name: string; pts: Pt[] }[],
  n = 28,
): { labels: string[]; series: { name: string; labels: string[]; values: number[] }[] } | null {
  const ok = named.map((s) => ({ name: s.name, pts: cleanSorted(s.pts) })).filter((s) => s.pts.length >= 2);
  if (ok.length === 0) return null;
  const minT = Math.min(...ok.map((s) => s.pts[0].t));
  const maxT = Math.max(...ok.map((s) => s.pts[s.pts.length - 1].t));
  if (!(maxT > minT)) return null;
  const ticks = Array.from({ length: n }, (_, i) => minT + ((maxT - minT) * i) / (n - 1));
  const labels = thinLabels(tickLabels(minT, maxT, n), 7);
  const series = ok.map((s) => ({ name: s.name, labels, values: rebase100(ticks.map((t) => interp(s.pts, t))) }));
  return { labels, series };
}

/** Construit le deck de fonds (16:9) prêt à écrire. */
export function buildFondsDeck(
  funds: Fund[],
  series: Record<string, Pt[]> = {},
  composition: Record<string, FundComposition> = {},
  logo?: string,
  accentHex?: string,
  brandName?: string,
): pptxgen {
  applyBrandAccent(accentHex);
  const single = funds.length === 1;
  const asOf = dateFr();
  const brand = brandName || "Charlie";
  const meta = { advisor: brand, asOf };
  setDeckBrand(brand);

  const pptx = new pptxgen();
  pptx.layout = "LAYOUT_WIDE";
  pptx.author = brand;
  pptx.title = single ? "Fiche de fonds" : "Comparatif de fonds";

  const medTer = median(funds.map(terPct));
  const avgPerf = mean(funds.map((f) => (f.performance_1y ?? null) as number | null));
  const avgRetro = mean(funds.map((f) => (f.retrocession_cgp != null ? f.retrocession_cgp * 100 : null)));

  // ─── 1. Couverture ──────────────────────────────────────────────────────────
  {
    const s = coverSlide(pptx, {
      logo,
      brandName: brand,
      eyebrow: single ? "Fiche de fonds" : "Analyse comparative",
      title: single ? truncate(String(funds[0].name), 46) : "Comparatif de fonds",
      // Sur une fiche, « 1 fonds analysé » ne dit rien que le titre ne dise déjà.
      subtitle: single
        ? [funds[0].isin, funds[0].management_company ?? funds[0].gestionnaire, asOf].filter(Boolean).join("   ·   ")
        : `${funds.length} fonds analysés   ·   ${asOf}`,
      tiles: [
        // Une fiche n'a pas à compter ses fonds : à sa place, le niveau de risque.
        single
          ? [(funds[0].sri ?? funds[0].risk_score) ? `${funds[0].sri ?? funds[0].risk_score} / 7` : NC, "Risque (SRI)"]
          : [String(funds.length), "Fonds comparés"],
        [medTer == null ? NC : pct(medTer), single ? "Frais courants (TER)" : "TER médian"],
        [signedPctVal(avgPerf), single ? "Perf. 1 an" : "Perf. 1 an moyenne"],
        [avgRetro == null ? NC : pct(avgRetro), single ? "Rétro. CGP" : "Rétro. CGP moyenne"],
      ],
    });
    // 🛑 `muted`, pas le gris du fond sombre. `darkMuted` (AFAEAA) est une
    // couleur faite pour l'encre : posée sur le papier clair de la couverture,
    // elle rend **2,02:1**, très loin du plancher AA de 4,50, et la mention
    // MiFID II des decks de fonds serait à peine lisible.
    s.addText(DISCLAIMER, {
      x: G.M, y: 6.62, w: G.W, h: 0.4, fontFace: FONT, fontSize: T.micro,
      color: C.muted, margin: 0, valign: "top",
    });
    deckFooter(s, { ...meta, page: false });
  }

  // ─── 2. Comparatif (≥ 2 fonds) : tableau + courbe base 100 ───────────────────
  if (!single) {
    const s = deckSlide(pptx);
    deckHeader(s, "Les fonds côte à côte");
    const top = bodyTop();

    const chart = multiSeriesChart(funds.map((f) => ({ name: truncate(String(f.name), 22), pts: series[f.isin] })));
    const tableW = chart ? 8.0 : G.W;
    const scale = tableW / 9.6;
    const tCols: TableCol[] = [
      { label: "Fonds", w: 2.6 * scale },
      { label: "ISIN", w: 1.5 * scale },
      { label: "SFDR", w: 0.8 * scale, align: "center" },
      { label: "SRI", w: 0.7 * scale, align: "center" },
      { label: "TER", w: 0.9 * scale, align: "right" },
      { label: "Rétro.", w: 0.9 * scale, align: "right" },
      { label: "Perf. 1 an", w: 1.1 * scale, align: "right" },
      { label: "Perf. 3 ans", w: 1.1 * scale, align: "right" },
    ];
    dataTable(s, {
      cols: tCols, y: top,
      rowH: Math.min(0.82, (G.BOTTOM - top) / (funds.length + 1)),
      rows: funds.map((f): Cell[] => {
        const sri = f.sri ?? f.risk_score;
        return [
          { text: truncate(String(f.name), 34), color: C.ink, bold: true },
          { text: f.isin, color: C.muted },
          { text: sfdrText(f.sfdr_article) },
          { text: sri ? `${sri}/7` : NC },
          { text: fees(terPct(f)) },
          { text: f.retrocession_cgp != null ? pct(f.retrocession_cgp * 100) : NC, color: f.retrocession_cgp > 0 ? C.gold : C.ink2 },
          { text: signedPctVal(f.performance_1y), bold: true, color: f.performance_1y == null ? C.ink2 : f.performance_1y >= 0 ? C.green : C.red },
          { text: signedPctVal(f.performance_3y) },
        ];
      }),
    });

    if (chart) {
      const cx = G.M + tableW + 0.3;
      const cw = G.W - tableW - 0.3;
      sectionTitle(s, "Performance comparée, base 100", cx, top - 0.06, cw);
      const all = chart.series.flatMap((se) => se.values);
      const bounds = axisBounds(all);
      s.addChart("line", chart.series, {
        x: cx - 0.25, y: top + 0.4, w: cw + 0.25, h: G.BOTTOM - top - 0.5,
        chartColors: ramp(chart.series.length),
        lineSize: 2, lineSmooth: true, lineDataSymbol: "none",
        showLegend: true, legendPos: "b", legendFontSize: T.label, legendColor: C.ink2,
        catAxisHidden: true,
        ...axisOpts(),
        ...(bounds ? { valAxisMinVal: bounds.min, valAxisMaxVal: bounds.max } : {}),
      });
    }
    deckFooter(s, meta);
  }

  // ─── 3. Une slide par fonds ─────────────────────────────────────────────────
  funds.forEach((f, idx) => {
    const s = deckSlide(pptx);
    const sri = f.sri ?? f.risk_score;
    deckHeader(
      s,
      truncate(String(f.name), 56),
      `${f.isin}   ·   ${f.management_company ?? f.gestionnaire ?? "Société de gestion non renseignée"}`,
    );
    const top = bodyTop(true);

    statRow(s, [
      { value: signedPctVal(f.performance_1y), label: "Perf. 1 an", color: f.performance_1y == null ? C.ink : f.performance_1y >= 0 ? C.green : C.red },
      { value: signedPctVal(f.performance_3y), label: "Perf. 3 ans (ann.)" },
      { value: fees(terPct(f)), label: "Frais courants (TER)" },
      { value: sri ? `${sri} / 7` : NC, label: "Risque (SRI)" },
      { value: f.retrocession_cgp != null ? pct(f.retrocession_cgp * 100) : NC, label: "Rétro. CGP", color: f.retrocession_cgp > 0 ? C.gold : C.ink },
    ], top);

    // Trois bandes : chiffres clés, puis courbe et composition, puis repères sur
    // toute la largeur. Les repères vivaient sous le camembert, dans une colonne
    // qui n'avait plus la hauteur de les recevoir : ils s'imprimaient par-dessus
    // la mention légale et le pied de page.
    const lower = top + 1.35;
    const reperesY = 5.78;
    // Sans composition publiée, la colonne de droite reste vide : la courbe
    // reprend alors toute la largeur au lieu de laisser un demi-écran blanc.
    const comp = composition[f.isin];
    const geos = (comp?.geos ?? []).filter((g) => g.weight > 0).slice(0, 5);
    const colW = geos.length > 0 ? 6.4 : G.W;

    // Colonne gauche : courbe base 100 si historique, sinon barres de perf.
    const chart = multiSeriesChart([{ name: String(f.name), pts: series[f.isin] }], 13);
    if (chart) {
      sectionTitle(s, "Performance, base 100", G.M, lower, colW);
      const bounds = axisBounds(chart.series[0].values);
      s.addChart("line", chart.series, {
        x: G.M - 0.25, y: lower + 0.4, w: colW + 0.25, h: reperesY - lower - 0.6,
        chartColors: [C.clay], lineSize: 2.25, lineSmooth: true, lineDataSymbol: "none",
        showLegend: false,
        ...axisOpts(),
        ...(bounds ? { valAxisMinVal: bounds.min, valAxisMaxVal: bounds.max } : {}),
      });
    } else {
      sectionTitle(s, "Performance annualisée", G.M, lower, colW);
      const maxP = Math.max(1, Math.abs(f.performance_1y ?? 0), Math.abs(f.performance_3y ?? 0), Math.abs(f.performance_5y ?? 0));
      ([["1 an", f.performance_1y], ["3 ans", f.performance_3y], ["5 ans", f.performance_5y]] as [string, number | null][])
        .forEach(([lab, v], i) => {
          const y = lower + 0.55 + i * 0.6;
          s.addText(lab, {
            x: G.M, y, w: 1, h: 0.28, fontFace: FONT, fontSize: T.body,
            color: C.muted, margin: 0, valign: "middle",
          });
          s.addText(signedPctVal(v), {
            x: G.M + colW - 1.4, y, w: 1.4, h: 0.28, fontFace: FONT, fontSize: T.body,
            color: C.ink, bold: true, align: "right", margin: 0, valign: "middle",
          });
          s.addShape("rect", { x: G.M, y: y + 0.32, w: colW, h: 0.09, fill: { color: C.paper2 } });
          if (v != null) {
            s.addShape("rect", {
              x: G.M, y: y + 0.32, w: Math.max(0.03, (Math.abs(v) / maxP) * colW), h: 0.09,
              fill: { color: v >= 0 ? C.green : C.red },
            });
          }
        });
    }

    // Colonne droite : composition du fonds quand elle est publiée.
    const rx = G.M + colW + 0.7;
    const rw = G.W - colW - 0.7;
    if (geos.length > 0) {
      const sum = geos.reduce((a, g) => a + g.weight, 0) || 1;
      donutWithLegend(s, {
        x: rx, y: lower + 0.4, size: 1.75, w: rw, title: "Répartition géographique",
        items: geos.map((g) => ({ label: g.label, value: g.weight, text: pct((g.weight / sum) * 100) })),
        colors: sliceColors(geos.map((g) => g.label)),
      });
    }

    // Bande de repères, sur toute la largeur. La rétrocession vit déjà en tuile
    // (le taux) : ici on n'ajoute que le montant en euros, complémentaire.
    const hasRetro = f.retrocession_cgp > 0;
    const rep: [string, string][] = [
      ["Volatilité 1 an", ratioPct(f.volatility_1y)],
      ["Perte maximale 3 ans", ratioPct(f.max_drawdown_3y)],
      ["Encours (AUM)", aum(f.aum_eur)],
      ["Frais d'entrée max", f.entry_fee_max != null ? pct(f.entry_fee_max * 100) : NC],
      ...(hasRetro
        ? ([["Rétro. pour 100 000 €", `${eur(100_000 * f.retrocession_cgp)}/an`]] as [string, string][])
        : []),
    ];
    s.addShape("rect", { x: G.M, y: reperesY, w: G.W, h: 0.012, fill: { color: C.line } });
    const rc = cols(rep.length, 0.24);
    rep.forEach(([k, v], i) => {
      s.addText(k.toUpperCase(), {
        x: rc.x(i), y: reperesY + 0.12, w: rc.w, h: 0.26, fontFace: FONT, fontSize: T.label,
        color: C.muted, charSpacing: 1.1, margin: 0, valign: "middle",
      });
      s.addText(v, {
        x: rc.x(i), y: reperesY + 0.38, w: rc.w, h: 0.32, fontFace: FONT, fontSize: T.body,
        color: C.ink, bold: true, margin: 0, valign: "middle",
      });
    });

    if (single) footnote(s, DISCLAIMER);
    deckFooter(s, { ...meta, note: funds.length > 1 ? `Fonds ${idx + 1} / ${funds.length}` : undefined });
  });

  return pptx;
}
