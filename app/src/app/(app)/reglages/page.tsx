import { Reglages } from "@/components/reglages/Reglages";
import { REGLAGES_META } from "@/lib/pagesSeo";

export const metadata = REGLAGES_META;

// Réglages du poste : dépôt des fonds, clé IA, état de la base. Le titre est
// porté par la Topbar, comme pour les onglets.
export default function ReglagesPage() {
  return <Reglages />;
}
