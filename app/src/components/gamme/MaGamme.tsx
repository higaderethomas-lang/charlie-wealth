"use client";

import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";
import type { ContratLigne } from "@/lib/contrats/donnees";
import type { ContratGamme } from "@/lib/gamme/donnees";
import { cheminContrat } from "@/lib/contrats/libelles";
import { resumeListe } from "./libelles";
import { construireDansContratHref } from "@/lib/portfolioSpec";

/** La gamme du cabinet, groupée par assureur. */
export function MaGamme({ gamme, lignes }: { gamme: ContratGamme[]; lignes: ContratLigne[] }) {
  if (gamme.length === 0) {
    return (
      <EmptyState
        title="Votre gamme est vide."
        hint="Ajoutez les contrats que vous distribuez, depuis le catalogue ou avec « Ajouter un contrat »."
      />
    );
  }
  const supports = new Map(lignes.map((l) => [l.key, l.supports]));
  const groupes = new Map<string, ContratGamme[]>();
  for (const g of gamme) groupes.set(g.assureur, [...(groupes.get(g.assureur) ?? []), g]);

  return (
    <div className="flex flex-col gap-5">
      {[...groupes].map(([assureur, contrats]) => (
        <section key={assureur} aria-label={assureur}>
          <h3 className="text-body font-medium text-ink mb-2">{assureur}</h3>
          <ul className="flex flex-col">
            {contrats.map((g) => (
              <li key={g.cle} className="border-b border-line-soft flex flex-wrap items-baseline gap-x-4">
                <Link
                  href={cheminContrat(g.cle)}
                  className="group flex flex-1 flex-wrap items-baseline justify-between gap-x-4 py-2.5"
                >
                  <span className="text-body text-ink group-hover:text-accent transition-colors">{g.contrat}</span>
                  <span className="text-meta text-muted">{resumeListe(g, supports.get(g.cle) ?? null)}</span>
                </Link>
                <Link
                  href={construireDansContratHref(g.cle)}
                  aria-label={`Construire un portefeuille dans ${g.contrat}`}
                  className="text-meta text-accent hover:underline py-2.5"
                >
                  Construire un portefeuille
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
