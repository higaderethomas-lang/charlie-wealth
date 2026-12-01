import { StudioInputs } from "@/components/portfolio/StudioInputs";
import { PORTEFEUILLE_META } from "@/lib/pagesSeo";

export const metadata = PORTEFEUILLE_META;

// Onglet Portefeuille : l'atelier de construction lui-même, sans page-carrefour
// intermédiaire. La demande en plein texte, le profil client et les réglages du
// portefeuille tiennent sur cet écran ; « Construire » calcule l'allocation
// optimisée puis ouvre /portefeuille/resultat.
//
// L'analyse d'un portefeuille existant a quitté cet onglet : c'est un simulateur
// (/simulateurs/analyse-portefeuille), au même titre que le bilan patrimonial.
export default function PortefeuillePage() {
  return <StudioInputs />;
}
