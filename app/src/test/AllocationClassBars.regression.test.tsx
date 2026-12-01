import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { AllocationClassBars } from "@/components/portfolio/AllocationClassBars";
import type { ClassBreakdownRow } from "@/lib/allocationRationale";

// labelOf() ne doit pas planter (Cannot read properties of undefined reading
// 'trim') quand la classe d'un support arrive sans libellé (undefined, côté
// analyse) : c'est toute la page résultat qui tomberait.
describe("AllocationClassBars — classe sans libellé", () => {
  it("rend « Autres » sans planter quand le libellé est undefined ou vide", () => {
    const rows = [
      { assetClass: "actions", label: "Actions", weight: 60, role: "" },
      { assetClass: "obligations", label: undefined as unknown as string, weight: 25, role: "" },
      { assetClass: "monetaire", label: "   ", weight: 15, role: "" },
    ] as ClassBreakdownRow[];

    // Ne doit PAS lever.
    render(<AllocationClassBars rows={rows} />);

    expect(screen.getByText("Actions")).toBeTruthy();
    // Les deux classes sans libellé retombent sur « Autres ».
    expect(screen.getAllByText("Autres").length).toBe(2);
  });
});
