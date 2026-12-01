import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { RiskDistribution } from "@/components/portfolio/RiskDistribution";
import type { AllocationPresentation } from "@/lib/allocationRationale";

const riskProfile: AllocationPresentation["riskProfile"] = {
  weightedSri: 3.7,
  profileLabel: "Équilibré",
  sriDistribution: [
    { sri: 1, weight: 5 },
    { sri: 3, weight: 30 },
    { sri: 4, weight: 65 },
  ],
  sfdrDistribution: [{ article: 8, weight: 100, funds: 5 }],
};

describe("RiskDistribution", () => {
  it("affiche la distribution par cran SRI et les articles SFDR", () => {
    render(<RiskDistribution riskProfile={riskProfile} />);
    expect(screen.getByText("Distribution du risque")).toBeTruthy();
    expect(screen.getByText("SRI 4")).toBeTruthy();
    expect(screen.getByText(/Art\. 8/)).toBeTruthy();
  });
});
