import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { ReponseCalculee } from "@/components/screener/ReponseCalculee";
import type { Fund } from "@/lib/types";
import { nf } from "@/lib/format";

// Le bandeau NOMME la réponse à une question calculée. Il ne recalcule rien : le
// gagnant est la première ligne d'une liste déjà triée par la base, et le total
// est celui du compteur affiché juste au-dessus — donc jamais un chiffre qui
// pourrait contredire la liste qu'il coiffe.

function fonds(over: Partial<Fund> & { isin: string; name: string }): Fund {
  return { product_type: "etf", ...over } as Fund;
}

const TROIS = [
  fonds({ isin: "FR0001", name: "Amundi MSCI World", ter: 0.05, max_drawdown_3y: -8.2 }),
  fonds({ isin: "FR0002", name: "iShares Core World", ter: 0.07, max_drawdown_3y: -12.4 }),
  fonds({ isin: "FR0003", name: "Vanguard All-World", ter: 0.09, max_drawdown_3y: -30 }),
];

const props = { total: 1458, page: 1, onSelect: () => {} };

describe("ReponseCalculee", () => {
  it("nomme le gagnant, sa valeur et sa place", () => {
    const { container } = render(
      <ReponseCalculee {...props} funds={TROIS} sortBy="ter" sortDir="asc" />,
    );
    const texte = container.textContent ?? "";
    expect(texte).toContain("les frais les plus bas");
    expect(texte).toContain("Amundi MSCI World");
    // Deux décimales sous le point : 0,05 % et 0,07 % sont deux frais
    // différents, que l'arrondi au dixième rendait égaux.
    expect(texte).toContain("0,05 %");
    // 🛑 `nf` sépare les milliers par une espace fine insécable (U+202F),
    // invisible en diff : l'attente se construit avec le même formateur.
    expect(texte).toContain(`1er sur ${nf.format(1458)} fonds`);
    // Les poursuivants, pour qu'on puisse vérifier plutôt que croire.
    expect(texte).toContain("iShares Core World");
    expect(texte).toContain("0,07 %");
  });

  it("dit le sens du tri, pas seulement le critère", () => {
    const { container } = render(
      <ReponseCalculee {...props} funds={TROIS} sortBy="ter" sortDir="desc" />,
    );
    expect(container.textContent).toContain("les frais les plus élevés");
  });

  // 🛑 La perte maximale est stockée négative : un tri décroissant est la PLUS
  // FAIBLE perte. Le bandeau doit dire l'un en lisant l'autre.
  it("relit correctement une colonne négative", () => {
    const { container } = render(
      <ReponseCalculee {...props} funds={TROIS} sortBy="max_drawdown_3y" sortDir="desc" />,
    );
    const texte = container.textContent ?? "";
    expect(texte).toContain("la plus faible perte maximale");
    expect(texte).toContain("-8,2 %");
  });

  it("porte l'horizon réellement classé", () => {
    const avecPerf = [fonds({ isin: "FR0009", name: "Comgest Monde", performance_5y: 12.3 })];
    const { container } = render(
      <ReponseCalculee {...props} funds={avecPerf} sortBy="performance_5y" sortDir="desc" />,
    );
    expect(container.textContent).toContain("la meilleure performance sur 5 ans");
  });

  // 🛑 Né de la rencontre de deux travaux : l'enrichissement a rempli
  // massivement les frais d'entrée (dont des milliers de 0,00 % légitimes), et
  // le bandeau proclamait « 1er sur 8 565 » sur une valeur que le deuxième et le
  // troisième partagent. Le premier ne doit alors rien à son mérite.
  it("dit l'égalité au lieu d'un premier de pure forme", () => {
    const exAequo = [
      fonds({ isin: "IE0001", name: "iShares Europe", entry_fee_max: 0 }),
      fonds({ isin: "IE0002", name: "UBS MSCI Canada", entry_fee_max: 0 }),
      fonds({ isin: "IE0003", name: "Robeco", entry_fee_max: 0 }),
    ];
    const texte =
      render(<ReponseCalculee {...props} funds={exAequo} sortBy="entry_fee_max" sortDir="asc" />)
        .container.textContent ?? "";
    expect(texte).toContain("à égalité");
    expect(texte).not.toContain("1er sur");
  });

  it("suffit du premier poursuivant : deux Sharpe à 5,95, ce n'est pas un premier", () => {
    // Cas réel : BNP Paribas Mois ISR et OFI Invest Marché Monétaire affichent
    // tous deux 5,95, le troisième 5,92. L'égalité porte sur le chiffre montré.
    const sharpe = [
      fonds({ isin: "FR1001", name: "BNP PARIBAS MOIS ISR", sharpe_3y: 5.9512 }),
      fonds({ isin: "FR1002", name: "OFI INVEST MARCHE MONETAIRE", sharpe_3y: 5.9487 }),
      fonds({ isin: "FR1003", name: "BNP PARIBAS MOIS ISR Mandat", sharpe_3y: 5.92 }),
    ];
    const texte =
      render(<ReponseCalculee {...props} funds={sharpe} sortBy="sharpe_3y" sortDir="desc" />)
        .container.textContent ?? "";
    expect(texte).toContain("à égalité");
    expect(texte).not.toContain("1er sur");
  });

  it("garde « 1er » quand le gagnant est seul sur sa valeur", () => {
    const texte =
      render(<ReponseCalculee {...props} funds={TROIS} sortBy="ter" sortDir="asc" />)
        .container.textContent ?? "";
    expect(texte).toContain("1er sur");
    expect(texte).not.toContain("à égalité");
  });

  it("se tait au-delà de la première page : le premier de l'écran n'est plus le premier", () => {
    const { container } = render(
      <ReponseCalculee {...props} page={2} funds={TROIS} sortBy="ter" sortDir="asc" />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("se tait sur un tri qui n'est pas un critère (pertinence, colonne inconnue)", () => {
    expect(
      render(<ReponseCalculee {...props} funds={TROIS} sortBy="data_completeness" sortDir="desc" />)
        .container.firstChild,
    ).toBeNull();
  });

  // 🛑 Un TER à zéro n'est pas un fonds gratuit, c'est un frais non renseigné :
  // 584 produits structurés en portent un en base. Le nommer « le moins cher »
  // serait un chiffre faux énoncé avec aplomb.
  it("se tait quand la valeur du gagnant est zéro sur un critère de frais", () => {
    const gratuit = [fonds({ isin: "FR0007", name: "Structuré sans frais", ter: 0 }), ...TROIS];
    expect(
      render(<ReponseCalculee {...props} funds={gratuit} sortBy="ter" sortDir="asc" />)
        .container.firstChild,
    ).toBeNull();
  });

  // 🛑 22 fonds portent 0,01 % de frais par défaut de PARSING (Xtrackers DAX est
  // à 0,09 % dans la vraie vie). Le fonds le moins cher d'Europe tourne autour
  // de 0,03 % : en dessous, on ne couronne pas. La liste, elle, ne bouge pas.
  it("ne couronne pas une valeur trop basse pour être vraie", () => {
    const suspect = [fonds({ isin: "FR0011", name: "Xtrackers DAX", ter: 0.01, ongoing_charges: 0.01 }), ...TROIS];
    expect(
      render(<ReponseCalculee {...props} funds={suspect} sortBy="ongoing_charges" sortDir="asc" />)
        .container.firstChild,
    ).toBeNull();
    // Au-dessus du plancher, le bandeau nomme normalement.
    const juste = [fonds({ isin: "FR0012", name: "SPDR S&P 500", ongoing_charges: 0.03 })];
    expect(
      render(<ReponseCalculee {...props} funds={juste} sortBy="ongoing_charges" sortDir="asc" />)
        .container.textContent,
    ).toContain("SPDR S&P 500");
  });

  // 🛑 Sur un téléphone, tronquer la LIGNE réduisait les poursuivants à
  // « Puis … » : un nom de fonds fait couramment 60 caractères et mangeait tout
  // l'espace. On coupe chaque nom, la ligne peut passer sur deux niveaux.
  it("raccourcit le nom des poursuivants plutôt que la ligne", () => {
    const longs = [
      TROIS[0],
      fonds({ isin: "LU0001", name: "Ossiam Shiller Barclays CAPE(R) Global Sector Value TR - UCITS ETF 1C (USD)", ter: 0.07 }),
      fonds({ isin: "LU0002", name: "AMUNDI INDEX SOLUTIONS AMUNDI EUR CORPORATE BOND 0-3Y ESG UCITS ETF DR C", ter: 0.09 }),
    ];
    const texte =
      render(<ReponseCalculee {...props} funds={longs} sortBy="ter" sortDir="asc" />)
        .container.textContent ?? "";
    expect(texte).toContain("Ossiam Shiller Barclays CAPE(R) Gl…");
    // Les DEUX poursuivants restent nommés, avec leur valeur.
    expect(texte).toContain("AMUNDI INDEX SOLUTIONS AMUNDI EUR…");
    expect(texte).toContain("0,09 %");
  });

  it("se tait quand la valeur manque, et sur une liste vide", () => {
    const sansValeur = [fonds({ isin: "FR0008", name: "Fonds sans TER" })];
    expect(
      render(<ReponseCalculee {...props} funds={sansValeur} sortBy="ter" sortDir="asc" />)
        .container.firstChild,
    ).toBeNull();
    expect(
      render(<ReponseCalculee {...props} funds={[]} sortBy="ter" sortDir="asc" />)
        .container.firstChild,
    ).toBeNull();
  });

  it("écarte un poursuivant sans valeur plutôt que de l'afficher avec un tiret", () => {
    const mixte = [TROIS[0], fonds({ isin: "FR0010", name: "Sans donnée" })];
    const texte =
      render(<ReponseCalculee {...props} funds={mixte} sortBy="ter" sortDir="asc" />)
        .container.textContent ?? "";
    expect(texte).toContain("Amundi MSCI World");
    expect(texte).not.toContain("Sans donnée");
  });
});
