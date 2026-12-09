import { redirect } from "next/navigation";
import { getPg } from "@/lib/db/engine";
import { comparerContrats } from "@/lib/contrats/donnees";
import { ComparaisonContrats } from "@/components/contrats/ComparaisonContrats";
import { CONTRATS_META } from "@/lib/pagesSeo";

export const metadata = CONTRATS_META;
export const dynamic = "force-dynamic";

// Comparateur : `?c=Assureur::Contrat&c=…`, deux à quatre contrats dans l'ordre choisi.
export default async function ComparerContratsPage({
  searchParams,
}: {
  searchParams: Promise<{ c?: string | string[] }>;
}) {
  const { c } = await searchParams;
  const keys = [...new Set((Array.isArray(c) ? c : c ? [c] : []).filter((k) => k.includes("::")))];
  const contrats = keys.length >= 2 ? await comparerContrats(await getPg(), keys) : [];
  // Moins de deux contrats lisibles : rien à mettre en regard, retour à la liste.
  if (contrats.length < 2) redirect("/contrats");
  return <ComparaisonContrats contrats={contrats} />;
}
