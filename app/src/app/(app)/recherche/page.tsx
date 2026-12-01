import { redirect } from "next/navigation";
import { withQuery, type PageSearchParams } from "@/lib/legacyRedirect";
import { RechercheAtelier } from "@/components/screener/RechercheAtelier";
import { RECHERCHE_META } from "@/lib/pagesSeo";

export const metadata = RECHERCHE_META;

// Onglet Recherche : l'écran de réglages, comme /portefeuille l'est à
// l'atelier de construction. Le tableau vit sur /recherche/resultat.
//
// Une adresse qui porte déjà une intention de recherche (une phrase venue de la
// landing, un lien « voir les supports de ce contrat », un signet d'avant la
// scission) ne doit pas atterrir sur un écran de réglages vides : elle a déjà
// tout dit, on l'emmène droit aux résultats avec sa requête intacte. Sans
// paramètre, c'est bien l'atelier qu'on veut.
export default async function RecherchePage({
  searchParams,
}: {
  searchParams: Promise<PageSearchParams>;
}) {
  const params = await searchParams;
  if (Object.keys(params).length > 0) redirect(withQuery("/recherche/resultat", params));

  return <RechercheAtelier />;
}
