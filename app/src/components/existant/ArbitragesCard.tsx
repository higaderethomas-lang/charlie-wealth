"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { CardTitle } from "@/components/ui/SectionLabel";
import { ScrollX } from "@/components/ui/ScrollX";
import { btnClass } from "@/components/ui/controlStyles";
import { dt, nf } from "@/lib/format";

const fmtEur = (v: number) => `${nf.format(Math.round(v))} €`;
import { loadLastPortfolio, type StoredPortfolio } from "@/lib/lastPortfolio";
import { arbitrages, LIBELLES_SENS, type Detenu } from "@/lib/arbitrages";

/** Mouvements pour passer du portefeuille analysé au dernier portefeuille proposé. */
export function ArbitragesCard({ detenus }: { detenus: Detenu[] }) {
  // undefined : pas encore lu (le stockage du navigateur n'existe qu'après le montage).
  const [propose, setPropose] = useState<StoredPortfolio | null | undefined>(undefined);
  useEffect(() => setPropose(loadLastPortfolio()), []);
  if (propose === undefined) return null;

  if (!propose) {
    return (
      <Card className="p-5 sm:p-6 space-y-3">
        <CardTitle>Arbitrages</CardTitle>
        <p className="text-meta text-muted max-w-[72ch]">
          Construisez le portefeuille proposé au client : les arbitrages pour y passer depuis ce portefeuille
          s&apos;afficheront ici.
        </p>
        <Link href="/portefeuille" className={btnClass("outline", "sm")}>
          Construire un portefeuille
        </Link>
      </Card>
    );
  }

  const r = arbitrages(
    detenus,
    propose.lines.map((l) => ({ isin: l.isin, name: l.name, weight: l.weight })),
  );
  const aBouger = r.lignes.filter((l) => l.sens !== "conserver" || l.actuel > 0 || l.cible > 0);

  return (
    <Card className="p-5 sm:p-6 space-y-4">
      <CardTitle>Arbitrages</CardTitle>
      <p className="text-meta text-muted max-w-[72ch]">
        Pour passer au portefeuille proposé le {dt(new Date(propose.savedAt).toISOString())}, à encours constant (
        {fmtEur(r.total)}) : {fmtEur(r.ventes)} de ventes, {fmtEur(r.achats)} d&apos;achats. Les mouvements de moins
        de {fmtEur(Math.max(50, Math.round(r.total * 0.005)))} sont laissés de côté.
      </p>
      <ScrollX>
        <table className="w-full text-meta">
          <thead>
            <tr className="text-left text-muted border-b border-line-soft">
              <th className="py-2 pr-4 font-medium">Support</th>
              <th className="py-2 pr-4 font-medium text-right">Détenu</th>
              <th className="py-2 pr-4 font-medium text-right">Proposé</th>
              <th className="py-2 pr-4 font-medium text-right">Mouvement</th>
              <th className="py-2 font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {aBouger.map((l) => (
              <tr key={l.isin} className="border-b border-line-soft">
                <td className="py-2 pr-4 text-ink max-w-[32ch]">
                  <span className="block truncate">{l.nom}</span>
                  <span className="text-caption text-muted">{l.isin}</span>
                </td>
                <td className="py-2 pr-4 text-right text-ink-2 tabular-nums">{fmtEur(l.actuel)}</td>
                <td className="py-2 pr-4 text-right text-ink-2 tabular-nums">{fmtEur(l.cible)}</td>
                <td className={`py-2 pr-4 text-right tabular-nums ${l.mouvement < 0 ? "text-danger" : l.mouvement > 0 ? "text-success" : "text-muted"}`}>
                  {l.mouvement === 0 ? "-" : `${l.mouvement > 0 ? "+" : "−"}${fmtEur(Math.abs(l.mouvement))}`}
                </td>
                <td className="py-2 text-ink-2">{LIBELLES_SENS[l.sens]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollX>
    </Card>
  );
}
