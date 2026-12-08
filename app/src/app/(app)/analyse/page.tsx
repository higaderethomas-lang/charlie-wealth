import { Suspense } from "react";
import { AnalyseExistantInputs } from "@/components/existant/AnalyseExistantInputs";
import { ANALYSE_META } from "@/lib/pagesSeo";

export const metadata = ANALYSE_META;

// Analyse de l'existant, étape de dépôt : relevés du client (PDF, Excel, CSV),
// positions extraites puis vérifiées. Suspense : la page lit ?isins=&weights=.
export default function AnalysePage() {
  return (
    <Suspense>
      <AnalyseExistantInputs />
    </Suspense>
  );
}
