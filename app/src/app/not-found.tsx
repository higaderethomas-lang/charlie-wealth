import type { Metadata } from "next";
import Link from "next/link";
import { btnClass } from "@/components/ui/controlStyles";

// L'onglet d'une adresse inconnue ne disait que le nom du site.
export const metadata: Metadata = { title: "Page introuvable" };

// Page 404 on-brand (au lieu de la page par défaut de Next). Couvre les ISIN
// inexistants (/fonds/XXX) et les routes inconnues.
export default function NotFound() {
  return (
    <div className="h-full min-h-screen flex items-center justify-center bg-cream px-6">
      <div className="max-w-md text-center">
        <p className="text-display-lg text-ink mb-6">
          Introuvable.
        </p>
        <Link href="/recherche" className={btnClass("accent", "md")}>
          Retour à la recherche
        </Link>
      </div>
    </div>
  );
}
