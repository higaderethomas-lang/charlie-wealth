import { notFound } from "next/navigation";
import { getPg } from "@/lib/db/engine";
import { lireContrat } from "@/lib/contrats/donnees";
import { FicheContratVue } from "@/components/contrats/FicheContratVue";
import { CONTRATS_META } from "@/lib/pagesSeo";

export const metadata = CONTRATS_META;

// Lue à chaque visite : l'univers suit les dépôts du cabinet.
export const dynamic = "force-dynamic";

// Fiche d'un contrat : ses conditions, la solidité de l'assureur et son univers
// d'unités de compte classé par Sharpe. La clé « Assureur::Contrat » arrive encodée.
export default async function ContratPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  // Décodée par sécurité : un nom de contrat portant « % » reste tel quel.
  let cle = key;
  try {
    cle = decodeURIComponent(key);
  } catch {}
  if (!cle.includes("::")) notFound();
  const fiche = await lireContrat(await getPg(), cle);
  if (!fiche) notFound();
  return <FicheContratVue c={fiche} />;
}
