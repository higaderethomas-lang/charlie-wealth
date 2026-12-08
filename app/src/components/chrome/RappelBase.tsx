"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { rappelBase, type EtatPourRappel } from "@/lib/rappelBase";

/**
 * Rappel discret dans la barre du haut : données de fonds trop anciennes, ou
 * sauvegarde à faire. Mène à Réglages, où il n'est pas répété.
 */
export function RappelBase() {
  const pathname = usePathname();
  const [texte, setTexte] = useState<string | null>(null);

  useEffect(() => {
    let vivant = true;
    fetch("/api/reglages/base")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((e: EtatPourRappel | null) => {
        if (vivant) setTexte(e ? rappelBase(e) : null);
      });
    return () => {
      vivant = false;
    };
  }, [pathname]);

  if (!texte || pathname.startsWith("/reglages")) return null;
  return (
    <Link
      href="/reglages"
      className="tap-32 hidden sm:inline-flex items-center text-meta font-medium text-warn hover:underline underline-offset-4"
    >
      {texte}
    </Link>
  );
}
