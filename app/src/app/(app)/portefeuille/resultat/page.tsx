import { StudioResults } from "@/components/portfolio/StudioResults";
import { RESULTAT_META } from "@/lib/pagesSeo";

export const metadata = RESULTAT_META;

// Page entièrement dédiée au portefeuille généré : toutes les métriques
// (répartition, projets, projection, Markowitz interactif, corrélations,
// back-test, rapport détaillé, exports). L'état provient du contexte monté dans
// le layout de l'onglet ; en accès direct sans portefeuille généré, la vue
// redirige vers /portefeuille (réglages).
export default function PortefeuilleResultatPage() {
  return <StudioResults />;
}
