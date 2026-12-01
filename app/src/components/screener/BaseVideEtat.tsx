import { Upload } from "@/components/ui/icons";
import { EmptyState } from "@/components/ui/EmptyState";
import { BASE_VIDE_INDICE, BASE_VIDE_TITRE } from "@/lib/baseVide";

/** Écran de résultats d'une base sans fonds : il dit quoi faire, pas « aucun résultat ». */
export function BaseVideEtat() {
  return <EmptyState icon={<Upload size={16} />} title={BASE_VIDE_TITRE} hint={BASE_VIDE_INDICE} />;
}
