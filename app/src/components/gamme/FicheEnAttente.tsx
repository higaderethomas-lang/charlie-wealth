"use client";

import Link from "next/link";
import { PageShell } from "@/components/ui/Page";
import { ArrowLeft } from "@/components/ui/icons";
import type { ContratGamme } from "@/lib/gamme/donnees";
import { BlocListeUc } from "./BlocListeUc";

/** Fiche d'un contrat de la gamme dont aucune UC n'est encore connue. */
export function FicheEnAttente({ g }: { g: ContratGamme }) {
  return (
    <PageShell>
      <Link
        href="/contrats"
        className="tap-32 inline-flex items-center gap-1 text-meta text-muted hover:text-ink transition-colors w-fit mb-6"
      >
        <ArrowLeft size={14} />
        Gamme produit
      </Link>
      <div className="mb-6">
        <h2 className="text-display text-ink font-medium">{g.contrat}</h2>
        <p className="mt-2 text-body text-muted">{g.assureur}</p>
        <p className="mt-1 text-meta text-muted">En attente de la liste de l&apos;assureur</p>
      </div>
      <BlocListeUc g={g} />
    </PageShell>
  );
}
