"use client";

import Link from "next/link";
import { Chip } from "@/components/ui/Chip";
import type { ContratGamme } from "@/lib/gamme/donnees";
import type { OriginePerimetre } from "@/lib/gamme/perimetre";

/**
 * Premier geste de l'atelier : dans quel contrat loger ce portefeuille. Les contrats
 * de la gamme se choisissent d'un clic ; un autre contrat du catalogue se choisit
 * dans la section Univers. L'écran dit toujours dans quoi le moteur puisera.
 */
export function ChoixContrat({
  gamme,
  choisis,
  perimetre,
  onChange,
}: {
  gamme: ContratGamme[];
  choisis: string[];
  perimetre: OriginePerimetre;
  onChange: (cles: string[]) => void;
}) {
  const basculer = (cle: string) =>
    onChange(choisis.includes(cle) ? choisis.filter((k) => k !== cle) : [...choisis, cle]);

  return (
    <section aria-label="Contrat" className="space-y-2">
      <p className="text-label font-medium text-ink">Contrat</p>
      {gamme.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {gamme.map((g) => (
            <Chip
              key={g.cle}
              active={choisis.includes(g.cle)}
              aria-pressed={choisis.includes(g.cle)}
              onClick={() => basculer(g.cle)}
            >
              {`${g.contrat} · ${g.assureur}`}
            </Chip>
          ))}
        </div>
      )}
      <p className="text-meta text-muted">
        {perimetre === "gamme" &&
          `Aucun contrat choisi : le portefeuille puise dans toute votre gamme (${gamme.length} contrat${gamme.length > 1 ? "s" : ""}). Choisissez le contrat du client.`}
        {perimetre === "cabinet" &&
          "Aucun contrat choisi : le périmètre par défaut de votre cabinet s'applique."}
        {perimetre === "base" &&
          "Aucun contrat dans votre gamme : le portefeuille puise dans tous les fonds de votre base."}
        {perimetre === "choix" && "Un autre contrat du catalogue se choisit dans la section Univers."}
      </p>
      {perimetre === "base" && (
        <Link href="/contrats" className="text-meta text-accent hover:underline">
          Ajouter vos contrats dans Gamme produit
        </Link>
      )}
    </section>
  );
}
