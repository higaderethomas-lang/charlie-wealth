import Link from "next/link";
import { PageShell } from "@/components/ui/Page";
import { Card } from "@/components/ui/Card";
import { CardTitle } from "@/components/ui/SectionLabel";
import { ScrollX } from "@/components/ui/ScrollX";
import { ArrowLeft } from "@/components/ui/icons";
import { fmtFees, fmtSharpe, pct } from "@/lib/format";
import type { FicheContrat } from "@/lib/contrats/donnees";
import { LIBELLE_ENVELOPPE } from "@/lib/contrats/demande";
import { cheminContrat, libelleClasse, meilleure } from "@/lib/contrats/libelles";
import { supportsCommuns } from "@/lib/contrats/univers";

type Ligne = {
  libelle: string;
  valeurs: (c: FicheContrat) => number | null;
  texte: (c: FicheContrat) => string;
  sens?: "haut" | "bas";
};

const fr = (n: number) => new Intl.NumberFormat("fr-FR").format(n);
/** Au dixième, comme à l'affichage : deux « 13,1 % » ne se départagent pas sur un centième invisible. */
const d1 = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);
const ouiNon = (b: boolean | null) => (b === null ? "-" : b ? "Oui" : "Non");

const GROUPES: { titre: string; lignes: Ligne[] }[] = [
  {
    titre: "Frais du contrat",
    lignes: [
      { libelle: "Frais d'entrée", valeurs: (c) => c.fraisEntree, texte: (c) => fmtFees(c.fraisEntree), sens: "bas" },
      { libelle: "Gestion UC, par an", valeurs: (c) => c.fraisGestionUc, texte: (c) => fmtFees(c.fraisGestionUc), sens: "bas" },
      {
        libelle: "Gestion fonds euros, par an",
        valeurs: (c) => c.fraisGestionFondsEuros,
        texte: (c) => fmtFees(c.fraisGestionFondsEuros),
        sens: "bas",
      },
      { libelle: "Arbitrage", valeurs: (c) => c.fraisArbitrage, texte: (c) => (c.fraisArbitrage === null ? c.fraisArbitrageNote ?? "-" : fmtFees(c.fraisArbitrage)), sens: "bas" },
    ],
  },
  {
    titre: "Fonds euros",
    lignes: [
      { libelle: "Fonds", valeurs: () => null, texte: (c) => c.fondsEurosNom ?? "-" },
      {
        libelle: "Taux servi",
        valeurs: (c) => d1(c.fondsEurosTaux),
        texte: (c) => (c.fondsEurosTaux === null ? "-" : `${pct(c.fondsEurosTaux)}${c.fondsEurosAnnee ? ` en ${c.fondsEurosAnnee}` : ""}`),
        sens: "haut",
      },
    ],
  },
  {
    titre: "Assureur",
    lignes: [
      { libelle: "Compagnie", valeurs: () => null, texte: (c) => c.assureur },
      { libelle: "Implantation", valeurs: () => null, texte: (c) => (c.luxembourg ? "Luxembourg" : "France") },
      { libelle: "Solvabilité II", valeurs: (c) => c.solvabilite, texte: (c) => (c.solvabilite === null ? "-" : `${fr(c.solvabilite)} %`), sens: "haut" },
      { libelle: "Notation", valeurs: () => null, texte: (c) => c.notation ?? "-" },
      { libelle: "Provision pour participation aux bénéfices", valeurs: (c) => d1(c.ppb), texte: (c) => pct(c.ppb), sens: "haut" },
    ],
  },
  {
    titre: "Univers d'unités de compte, médianes à 3 ans",
    lignes: [
      { libelle: "Unités de compte", valeurs: (c) => c.supports, texte: (c) => fr(c.supports), sens: "haut" },
      { libelle: "Performance annualisée", valeurs: (c) => d1(c.perf3), texte: (c) => pct(c.perf3, true), sens: "haut" },
      { libelle: "Volatilité", valeurs: (c) => d1(c.vol3), texte: (c) => pct(c.vol3), sens: "bas" },
      { libelle: "Sharpe", valeurs: (c) => c.sharpe3, texte: (c) => fmtSharpe(c.sharpe3), sens: "haut" },
    ],
  },
  {
    titre: "Souscription",
    lignes: [
      { libelle: "Enveloppes", valeurs: () => null, texte: (c) => c.enveloppes.map((e) => LIBELLE_ENVELOPPE[e]).join(", ") },
      { libelle: "Ticket d'entrée", valeurs: () => null, texte: (c) => c.ticketEntree ?? "-" },
      { libelle: "Gestion sous mandat", valeurs: () => null, texte: (c) => ouiNon(c.sousMandat) },
    ],
  },
];

/**
 * Deux à quatre contrats en regard. La meilleure valeur d'une ligne chiffrée passe
 * en vert : c'est l'information que l'œil cherche. Une ligne vide pour tous les
 * contrats se retire.
 */
export function ComparaisonContrats({ contrats }: { contrats: FicheContrat[] }) {
  const communs = supportsCommuns(contrats.map((c) => c.supportsListe));

  return (
    <PageShell>
      <Link
        href="/contrats"
        className="tap-32 inline-flex items-center gap-1 text-meta text-muted hover:text-ink transition-colors w-fit mb-6"
      >
        <ArrowLeft size={14} />
        Contrats
      </Link>
      <h2 className="text-display text-ink font-medium mb-6">Comparer {contrats.length} contrats</h2>

      <Card className="px-6 py-5 mb-5">
        <ScrollX>
          <table className="w-full min-w-[640px] text-meta tabular-nums">
            <thead>
              <tr className="border-b border-line">
                <th className="py-3 pr-4 text-left font-medium text-muted w-[28%]">
                  <span className="sr-only">Critère</span>
                </th>
                {contrats.map((c) => (
                  <th key={c.key} className="py-3 px-3 text-left align-bottom">
                    <Link href={cheminContrat(c.key)} className="group block">
                      <span className="block text-body text-ink font-semibold group-hover:text-accent transition-colors">{c.contrat}</span>
                      <span className="block text-meta text-muted font-normal">{c.assureur}</span>
                    </Link>
                  </th>
                ))}
              </tr>
            </thead>
            {GROUPES.map((g) => {
              const lignes = g.lignes.filter((l) => contrats.some((c) => l.texte(c) !== "-"));
              if (lignes.length === 0) return null;
              return (
                <tbody key={g.titre}>
                  <tr>
                    <th colSpan={contrats.length + 1} className="pt-5 pb-2 text-left text-label uppercase tracking-widest text-muted font-semibold">
                      {g.titre}
                    </th>
                  </tr>
                  {lignes.map((l) => {
                    const top = l.sens ? meilleure(contrats.map(l.valeurs), l.sens) : null;
                    return (
                      <tr key={l.libelle} className="border-t border-line-soft">
                        <th scope="row" className="py-2.5 pr-4 text-left text-muted font-normal">
                          {l.libelle}
                        </th>
                        {contrats.map((c) => {
                          const v = l.valeurs(c);
                          const gagne = top !== null && v === top;
                          return (
                            <td key={c.key} className={`py-2.5 px-3 ${gagne ? "text-accent font-semibold" : "text-ink"}`}>
                              {l.texte(c)}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              );
            })}
          </table>
        </ScrollX>
        <p className="mt-4 text-meta text-muted">
          {communs === 0
            ? "Aucune unité de compte commune à ces contrats."
            : `${fr(communs)} unité${communs > 1 ? "s" : ""} de compte commune${communs > 1 ? "s" : ""} à ces contrats.`}
        </p>
      </Card>

      <Card className="px-6 py-5">
        <CardTitle>Meilleurs Sharpe à 3 ans en actions</CardTitle>
        <div className={`mt-4 grid gap-x-8 gap-y-6 ${contrats.length >= 3 ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
          {contrats.slice(0, 3).map((c) => (
            <div key={c.key} className="min-w-0">
              <p className="text-meta text-ink font-semibold mb-2 truncate">{c.contrat}</p>
              <ol className="space-y-0">
                {/* Toutes classes confondues, le monétaire (volatilité quasi nulle) occupait la tête :
                    un Sharpe ne se compare qu'au sein d'une classe. */}
                {c.supportsListe.filter((s) => s.sharpe3 !== null && libelleClasse(s.classe) === "Actions").slice(0, 5).map((s) => (
                  <li key={s.isin} className="border-t border-line-soft first:border-t-0">
                    <Link href={`/fonds/${s.isin}`} className="group flex items-baseline justify-between gap-3 py-1.5">
                      <span className="text-meta text-ink group-hover:text-accent transition-colors truncate">{s.nom}</span>
                      <span className="text-meta tabular-nums text-ink font-medium whitespace-nowrap">{fmtSharpe(s.sharpe3)}</span>
                    </Link>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </Card>
    </PageShell>
  );
}
