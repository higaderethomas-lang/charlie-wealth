import { AnalyseExistantResults } from "@/components/existant/AnalyseExistantResults";
import { RESULTAT_META } from "@/lib/pagesSeo";

export const metadata = RESULTAT_META;

// Diagnostic du portefeuille existant : mêmes blocs que le portefeuille construit,
// points d'attention, et arbitrages vers le portefeuille proposé.
export default function AnalyseResultatPage() {
  return <AnalyseExistantResults />;
}
