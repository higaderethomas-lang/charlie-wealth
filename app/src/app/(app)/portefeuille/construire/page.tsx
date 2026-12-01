import { redirectKeepingQuery, type PageSearchParams } from "@/lib/legacyRedirect";

// L'atelier de construction EST devenu l'onglet Portefeuille : il n'y a plus de
// page-carrefour ni de chemin « construire ». Route conservée en redirection pour
// les liens et signets existants — requête comprise, car le screener y envoie une
// sélection (?isins=) et la landing une demande écrite (?q=).
export default async function ConstruirePage({
  searchParams,
}: {
  searchParams: Promise<PageSearchParams>;
}) {
  await redirectKeepingQuery("/portefeuille", searchParams);
}
