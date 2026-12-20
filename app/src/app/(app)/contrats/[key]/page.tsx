import { notFound } from "next/navigation";
import { getPg } from "@/lib/db/engine";
import { lireContrat } from "@/lib/contrats/donnees";
import { FicheContratVue } from "@/components/contrats/FicheContratVue";
import { FicheEnAttente } from "@/components/gamme/FicheEnAttente";
import { lireContratGamme } from "@/lib/gamme/donnees";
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
  const pg = await getPg();
  const [fiche, gamme] = [await lireContrat(pg, cle), await lireContratGamme(pg, cle)];
  // Un contrat de la gamme sans UC connue (créé à la main, ou liste encore à déposer)
  // n'a pas de fiche statistique : il s'ouvre quand même, pour qu'on y dépose sa liste.
  if (!fiche) {
    if (gamme) return <FicheEnAttente g={gamme} />;
    notFound();
  }
  return <FicheContratVue c={fiche} gamme={gamme} />;
}
