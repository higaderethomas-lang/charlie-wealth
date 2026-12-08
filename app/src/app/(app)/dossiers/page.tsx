import { ListeDossiers } from "@/components/dossiers/ListeDossiers";
import { DOSSIERS_META } from "@/lib/pagesSeo";

export const metadata = DOSSIERS_META;

// Dossiers clients enregistrés sur ce poste. Le titre est porté par la Topbar.
export default function DossiersPage() {
  return <ListeDossiers />;
}
