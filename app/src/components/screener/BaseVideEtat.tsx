import Link from "next/link";
import { Upload } from "@/components/ui/icons";
import { EmptyState } from "@/components/ui/EmptyState";
import { btnClass } from "@/components/ui/controlStyles";
import { BASE_VIDE_LIEN, BASE_VIDE_TITRE } from "@/lib/baseVide";

/** Lien vers l'écran où l'on dépose ses fonds. */
export function LienDeposerFonds({ className = "" }: { className?: string }) {
  return (
    <Link href="/reglages" className={`${btnClass("outline", "sm")} ${className}`}>
      {BASE_VIDE_LIEN}
    </Link>
  );
}

/** Écran de résultats d'une base sans fonds : il dit quoi faire, pas « aucun résultat ». */
export function BaseVideEtat() {
  return <EmptyState icon={<Upload size={16} />} title={BASE_VIDE_TITRE} action={<LienDeposerFonds />} />;
}
