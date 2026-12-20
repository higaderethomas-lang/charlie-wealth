"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Card } from "@/components/ui/Card";
import { CardTitle } from "@/components/ui/SectionLabel";

const ETAPES = [
  {
    texte: "Déposez dans Réglages le fichier de données fonds CHARLIE du mois.",
    lien: "Déposer le fichier de données fonds",
    href: "/reglages",
  },
  {
    texte: "Choisissez les contrats que vous distribuez et déposez la liste d'UC de chaque assureur.",
    lien: "Composer ma gamme produit",
    href: "/contrats",
  },
  {
    texte: "Construisez l'allocation de votre client dans l'un de ces contrats.",
    lien: "Construire un portefeuille",
    href: "/portefeuille",
  },
];

/**
 * Premier pas, tant que la base n'a aucun fonds déposé : les trois étapes du
 * parcours, dans l'ordre. Disparaît dès le premier dépôt.
 */
export function PourCommencer() {
  const [etat, setEtat] = useState<"vide" | "demo" | null>(null);

  useEffect(() => {
    let vivant = true;
    fetch("/api/reglages/base")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((e: { nbFonds?: number; nbDemo?: number } | null) => {
        if (!vivant || !e) return;
        const reels = (e.nbFonds ?? 0) - (e.nbDemo ?? 0);
        if (reels > 0) return setEtat(null);
        setEtat((e.nbDemo ?? 0) > 0 ? "demo" : "vide");
      });
    return () => {
      vivant = false;
    };
  }, []);

  if (!etat) return null;
  return (
    <Card className="p-5 sm:p-6 mb-6 space-y-4">
      <CardTitle>Pour commencer</CardTitle>
      {etat === "demo" && (
        <p className="text-meta text-muted">
          Vous utilisez les fonds de démonstration. Déposez vos données pour travailler sur de vrais fonds.
        </p>
      )}
      <ol className="space-y-3">
        {ETAPES.map((e, i) => (
          <li key={e.href} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-label font-medium text-muted">{i + 1}.</span>
            <span className="text-body text-ink-2">{e.texte}</span>
            <Link href={e.href} className="text-meta text-accent hover:underline">
              {e.lien}
            </Link>
          </li>
        ))}
      </ol>
    </Card>
  );
}
