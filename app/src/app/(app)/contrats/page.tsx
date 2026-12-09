import { Suspense } from "react";
import { getPg } from "@/lib/db/engine";
import { listerContrats } from "@/lib/contrats/donnees";
import { ContratsAtelier } from "@/components/contrats/ContratsAtelier";
import { CONTRATS_META } from "@/lib/pagesSeo";

export const metadata = CONTRATS_META;

// Lue à chaque visite : la liste suit les dépôts du cabinet.
export const dynamic = "force-dynamic";

// Les contrats des assureurs, jugés sur leurs frais et sur la qualité de leurs
// unités de compte (médianes de performance, volatilité et Sharpe à 3 ans).
export default async function ContratsPage() {
  const lignes = await listerContrats(await getPg());
  return (
    // `useSearchParams` côté client : l'état de l'écran vit dans l'adresse.
    <Suspense>
      <ContratsAtelier lignes={lignes} />
    </Suspense>
  );
}
