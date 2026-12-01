// @vitest-environment node
import { describe, it, expect } from "vitest";
import { buildFondsDeck } from "@/lib/fondsPptx";
import type { Pt } from "@/lib/pdf/chartMath";
import type { FundComposition } from "@/lib/pdf/pdfData";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function fund(over: Record<string, any>): Record<string, any> {
  return {
    name: "Fonds Test", isin: "LU0000000000", product_type: "OPCVM",
    management_company: "Test AM", sfdr_article: 8, sri: 4, morningstar_rating: 4,
    performance_1y: 8.2, performance_3y: 5.1, performance_5y: 6.4,
    ongoing_charges: 0.011, retrocession_cgp: 0.005, volatility_1y: 0.12,
    max_drawdown_3y: -0.18, aum_eur: 450_000_000, entry_fee_max: 0.02,
    inception_date: "2015-01-01", ...over,
  };
}

function series(n = 60): Pt[] {
  const base = Date.UTC(2019, 0, 1);
  return Array.from({ length: n }, (_, i) => ({ t: base + i * 30 * 86_400_000, v: 100 * (1 + i * 0.01) }));
}

const COMP: FundComposition = {
  geos: [{ label: "États-Unis", weight: 0.6 }, { label: "Europe", weight: 0.3 }, { label: "Asie", weight: 0.1 }],
  sectors: [{ label: "Technologie", weight: 0.4 }, { label: "Santé", weight: 0.2 }],
  holdings: [{ label: "Apple", weight: 0.05 }],
};

describe("buildFondsDeck", () => {
  it("génère une fiche de fonds unique valide (signature PK)", async () => {
    const deck = buildFondsDeck([fund({})], { LU0000000000: series() }, { LU0000000000: COMP });
    const buf = (await deck.write({ outputType: "nodebuffer" })) as Buffer;
    expect(buf.length).toBeGreaterThan(2000);
    expect(buf[0]).toBe(0x50);
    expect(buf[1]).toBe(0x4b);
  }, 30_000);

  it("génère un comparatif multi-fonds teinté marque, sans historique", async () => {
    const funds = [
      fund({ isin: "FR0000000001", name: "Fonds A" }),
      fund({ isin: "FR0000000002", name: "Fonds B", performance_1y: -3.4, retrocession_cgp: 0 }),
    ];
    const deck = buildFondsDeck(funds, {}, {}, undefined, "#2a5067", "Cabinet Test");
    const buf = (await deck.write({ outputType: "nodebuffer" })) as Buffer;
    expect(buf[0]).toBe(0x50);
  }, 30_000);

  it("tolère les champs manquants (perfs nulles, aucune composition)", async () => {
    const deck = buildFondsDeck([fund({ performance_1y: null, performance_3y: null, sri: null, retrocession_cgp: null, ongoing_charges: null })]);
    const buf = (await deck.write({ outputType: "nodebuffer" })) as Buffer;
    expect(buf[0]).toBe(0x50);
  }, 30_000);
});
