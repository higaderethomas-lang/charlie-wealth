import { noindexMetadata } from "@/lib/seo";

// Résultats de recherche interne : une adresse par requête et par filtre, un
// tableau rempli dans le navigateur. Google demande de ne pas les indexer ; les
// fiches fonds qu'ils listent le sont, chacune à son adresse.
export const metadata = noindexMetadata("Résultats de recherche");

export default function RechercheResultatLayout({ children }: { children: React.ReactNode }) {
  return children;
}
