import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { RemunerationSummary } from "@/components/portfolio/RemunerationSummary";
import { buildRemuneration } from "@/lib/remuneration";

// La base du calcul doit rester dite : sans convention (périmètre multi-contrats, ou
// contrat non rattaché au cabinet), le CGP lit un montant de rémunération et doit savoir
// que les taux viennent du marché, pas de ses propres accords.
//
// Pas de badge gris inerte (« Estimation de place ») : un libellé qu'on ne peut pas
// cliquer, pour signaler un réglage manquant, est l'élément décoratif du principe 2. Deux
// états, et les deux portent quelque chose : la convention appliquée, ou le lien pour en
// rattacher une. L'information « taux non sourcés » vit dans le détail de la ligne
// « Coût client », à côté du taux concerné.

const REMU = buildRemuneration(
  [{ isin: "FR0000000001", name: "Fonds test", amount: 100_000, terFrac: 0.018, retroFallbackFrac: 0.009 }],
  null,
  { terMoyenPct: 1.8, contractFeePct: 0.8 },
);

describe("RemunerationSummary — la base du calcul est toujours dite", () => {
  it("sans convention : propose de rattacher, même quand le détail est accessible", () => {
    render(
      <RemunerationSummary remu={REMU} conventionLabel={null} detailHref="/frais?isins=X" peutRattacher />,
    );
    expect(screen.getByText("Rattacher une convention →")).toBeTruthy();
    expect(screen.getByText("Détail des frais →")).toBeTruthy();
    // Plus aucun badge inerte, quel que soit le cas.
    expect(screen.queryByText(/Estimation de place/)).toBeNull();
  });

  it("sans convention ni lien de détail : propose de rattacher", () => {
    render(<RemunerationSummary remu={REMU} conventionLabel={null} peutRattacher />);
    expect(screen.getByText("Rattacher une convention →")).toBeTruthy();
  });

  it("avec convention : la convention prime, et le détail reste accessible", () => {
    render(
      <RemunerationSummary remu={REMU} conventionLabel="Himalia" detailHref="/frais?isins=X" peutRattacher />,
    );
    expect(screen.getByText("Convention · Himalia")).toBeTruthy();
    expect(screen.queryByText("Rattacher une convention →")).toBeNull();
    expect(screen.getByText("Détail des frais →")).toBeTruthy();
  });

  // Parcours « analyser » : `AnalyseExistantContext` passe `null` en dur comme convention,
  // aucune convention du cabinet ne s'y applique jamais. Le lien y enverrait régler quelque
  // chose qui ne changerait rien à l'écran regardé.
  it("sur un écran qui n'applique aucune convention, aucun lien de rattachement", () => {
    render(<RemunerationSummary remu={REMU} conventionLabel={null} detailHref="/frais?isins=X" />);
    expect(screen.queryByText("Rattacher une convention →")).toBeNull();
    // Le détail des frais, lui, reste : il agit sur ce parcours.
    expect(screen.getByText("Détail des frais →")).toBeTruthy();
  });

  // Le détail de la rémunération écrivait les deux postes en toutes circonstances,
  // « 0 € part contrat » compris. Un montant nul n'apprend rien et fait chercher le
  // réglage qu'on aurait manqué.
  it("un poste à zéro ne s'écrit pas, et le poste unique ne répète pas son montant", () => {
    // Sans convention, la part sur les frais de gestion du contrat vaut 0 : elle
    // s'écrivait quand même, « 0 € part contrat ».
    render(<RemunerationSummary remu={REMU} conventionLabel={null} />);
    const detail = screen.getByTestId("remu-summary").textContent ?? "";
    expect(detail).not.toContain("part des frais de gestion du contrat");
    expect(detail).toContain("Rétrocessions sur les unités de compte");
    // Le montant est déjà à droite de la ligne : le détail ne le répète pas.
    expect(detail.match(/900\s/gu)?.length ?? 0).toBe(1);
  });

  it("le coût client nomme ses postes, et dit quand le taux n'est pas sourcé", () => {
    // Sans `contractFeePct`, le frais de gestion du contrat retombe sur l'indicatif par
    // enveloppe : c'est le cas qui portait le badge « Estimation de place ».
    const nonSource = buildRemuneration(
      [{ isin: "FR0000000001", name: "Fonds test", amount: 100_000, terFrac: 0.018, retroFallbackFrac: 0.009 }],
      null,
      { terMoyenPct: 1.8, contractTypes: ["av"] },
    );
    render(<RemunerationSummary remu={nonSource} conventionLabel={null} />);
    const bloc = screen.getByTestId("remu-section").textContent ?? "";
    expect(bloc).toContain("de frais des fonds");
    expect(bloc).toContain("de frais du contrat");
    expect(bloc).toContain("taux de place");
    expect(bloc).toContain("de ce coût revient au cabinet");
  });

  it("avec un frais de contrat sourcé, aucun « taux de place »", () => {
    render(<RemunerationSummary remu={REMU} conventionLabel={null} />);
    expect(screen.getByTestId("remu-section").textContent).not.toContain("taux de place");
  });
});
