import { Suspense } from "react";
import { getPg } from "@/lib/db/engine";
import { listerContrats } from "@/lib/contrats/donnees";
import { ContratsAtelier } from "@/components/contrats/ContratsAtelier";
import { listerGamme, listerPropositions } from "@/lib/gamme/donnees";
import { CONTRATS_META } from "@/lib/pagesSeo";

export const metadata = CONTRATS_META;

// Lue à chaque visite : la liste suit les dépôts du cabinet.
export const dynamic = "force-dynamic";

// Gamme produit : la gamme du cabinet et le catalogue des contrats des assureurs, jugés sur leurs frais et sur la qualité de leurs
// unités de compte (médianes de performance, volatilité et Sharpe à 3 ans).
export default async function ContratsPage() {
  const pg = await getPg();
  const [lignes, gamme, propositions] = [await listerContrats(pg), await listerGamme(pg), await listerPropositions(pg)];
  return (
    // `useSearchParams` côté client : l'état de l'écran vit dans l'adresse.
    <Suspense>
      <ContratsAtelier lignes={lignes} gamme={gamme} propositions={propositions} />
    </Suspense>
  );
}
