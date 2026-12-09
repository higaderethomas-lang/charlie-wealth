import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { FundTable } from "@/components/screener/FundTable";
import { SelectionProvider } from "@/components/SelectionProvider";
import type { Fund } from "@/lib/types";
import { SORTABLE_COLUMNS } from "@/lib/screenerParams";

// Le tableau de résultats porte le trio du CGP sur 3 ans : performance, volatilité,
// Sharpe. L'alpha n'apparaît que si un fonds de la page en a un.

const fonds = (p: Partial<Fund>) =>
  ({
    isin: "FR0010135103",
    name: "Fonds Test",
    gestionnaire: "Gérant",
    performance_1y: 4,
    performance_3y: 6.2,
    volatility_3y: 11.4,
    sharpe_3y: 0.83,
    alpha_3y: null,
    insurers: [],
    ...p,
  }) as unknown as Fund;

afterEach(cleanup);

function monter(funds: Fund[], onSort?: (f: string) => void) {
  return render(
    <SelectionProvider>
      <FundTable funds={funds} sortBy="sharpe_3y" sortDir="desc" onSort={onSort} />
    </SelectionProvider>,
  );
}

describe("tableau de fonds", () => {
  it("volatilité et Sharpe à 3 ans, triables ; pas d'alpha quand aucun fonds n'en a", () => {
    const onSort = vi.fn();
    monter([fonds({})], onSort);
    expect(screen.getByRole("columnheader", { name: /Vol 3A/ })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /Sharpe 3A/ })).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: /Alpha 3A/ })).not.toBeInTheDocument();
    expect(screen.getAllByText("0,83").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("columnheader", { name: /Vol 3A/ }));
    expect(onSort).toHaveBeenCalledWith("volatility_3y");
  });

  it("alpha affiché dès qu'un fonds en porte un", () => {
    monter([fonds({}), fonds({ isin: "LU0000000001", alpha_3y: 1.2 })]);
    expect(screen.getByRole("columnheader", { name: /Alpha 3A/ })).toBeInTheDocument();
  });

  it("les colonnes triables du tableau sont acceptées par la route", () => {
    for (const c of ["volatility_3y", "sharpe_3y", "alpha_3y"]) {
      expect(SORTABLE_COLUMNS as readonly string[]).toContain(c);
    }
  });
});
