import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { StructuredProductCard, isStructured } from "@/app/(app)/fonds/[isin]/StructuredProductCard";
import type { FundDetailHF, StructuredProductHF } from "@/lib/types";

function fund(product_type: string | null, structured: StructuredProductHF | null): FundDetailHF {
  return { product_type, structured } as FundDetailHF;
}

const base: StructuredProductHF = {
  famille: "EMTN",
  mecanisme: "autocall",
  emetteur: "Société Générale",
  gestionnaire: "BPE",
  sous_jacent: "Euro Stoxx 50",
  sous_jacent_type: "indice",
  protection_capital_pct: null,
  protection_type: null,
  barriere_protection_pct: 40,
  barriere_rappel_pct: 100,
  barriere_coupon_pct: null,
  coupon_pct: 7.08,
  frequence_observation: "annuelle",
  date_lancement: null,
  date_echeance: "2031-03-26",
  duree_max_annees: 8,
  statut: "en cours",
  periode_commercialisation: null,
  source_url: "https://example.com/dic.pdf",
};

describe("isStructured", () => {
  it("vrai uniquement pour product_type 'structuré'", () => {
    expect(isStructured("structuré")).toBe(true);
    expect(isStructured("STRUCTURÉ")).toBe(true);
    expect(isStructured("etf")).toBe(false);
    expect(isStructured(null)).toBe(false);
    expect(isStructured(undefined)).toBe(false);
  });
});

describe("StructuredProductCard", () => {
  it("ne rend rien pour un fonds non structuré", () => {
    const { container } = render(<StructuredProductCard fund={fund("etf", base)} />);
    expect(container.firstChild).toBeNull();
  });

  it("ne rend rien si la ligne structurée est absente", () => {
    const { container } = render(<StructuredProductCard fund={fund("structuré", null)} />);
    expect(container.firstChild).toBeNull();
  });

  it("affiche les caractéristiques clés du produit structuré", () => {
    render(<StructuredProductCard fund={fund("structuré", base)} />);
    expect(screen.getByText("Société Générale")).toBeTruthy();
    expect(screen.getByText("Euro Stoxx 50 · indice")).toBeTruthy();
    expect(screen.getByText("7.08 %/an")).toBeTruthy();
    expect(screen.getByText("Autocall")).toBeTruthy();      // chip mécanisme capitalisé
    expect(screen.getByText("En cours")).toBeTruthy();
    expect(screen.getByText("Mars 2031")).toBeTruthy();     // échéance mois+année
  });

  it("protection : barrière désactivante quand pas de garantie en capital", () => {
    render(<StructuredProductCard fund={fund("structuré", base)} />);
    expect(screen.getByText("Barrière −40 %")).toBeTruthy();
  });

  it("protection : capital garanti/protégé quand protection_capital_pct renseigné", () => {
    const protege: StructuredProductHF = { ...base, protection_capital_pct: 100, protection_type: "garanti à échéance", barriere_protection_pct: null };
    render(<StructuredProductCard fund={fund("structuré", protege)} />);
    expect(screen.getByText("100 % (garanti à échéance)")).toBeTruthy();
  });

  it("marque un produit échu", () => {
    const echu: StructuredProductHF = { ...base, statut: "échu" };
    render(<StructuredProductCard fund={fund("structuré", echu)} />);
    expect(screen.getByText("Échu")).toBeTruthy();
  });
});
