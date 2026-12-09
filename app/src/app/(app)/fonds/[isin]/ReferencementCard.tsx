import type { FundDetailHF, FundContractTerms } from "@/lib/types";
import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { cheminContrat } from "@/lib/contrats/libelles";

// Frais contrat en pourcentage direct (0.65 = 0,65 %) → format 2 décimales, sans ×100.
function fmtPct(v: number | null | undefined): string | null {
  if (v == null) return null;
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(v) + " %";
}

export function ReferencementCard({ fund }: { fund: FundDetailHF }) {
  const refs = fund.insurers ?? [];
  const terms = fund.contract_terms ?? [];
  const termsByKey = new Map<string, FundContractTerms>(terms.map((t) => [t.key, t]));

  // Fourchette de frais de gestion d'enveloppe sur tous les contrats sourcés du
  // fonds : donne au CGP le coût annuel « selon le contrat » d'un coup d'œil.
  const gestion = terms
    .map((t) => t.frais_gestion_uc_pct)
    .filter((v): v is number => v != null);
  const gMin = gestion.length ? Math.min(...gestion) : null;
  const gMax = gestion.length ? Math.max(...gestion) : null;

  return (
    <Card className="px-6 py-5">
      <h3 className="text-label uppercase tracking-widest text-muted font-semibold mb-4">
        Référencement partenaire
      </h3>

      {refs.length === 0 ? (
        <p className="text-meta text-muted text-center py-4">Aucun référencement renseigné</p>
      ) : (
        <>
          {gMin != null && (
            <div className="flex items-baseline justify-between gap-2 mb-4 pb-3 border-b border-line-soft">
              <span className="text-meta text-muted">Frais de gestion d'enveloppe</span>
              <span className="text-meta font-mono font-medium text-ink-2">
                {gMin === gMax ? fmtPct(gMin) : `${fmtPct(gMin)} – ${fmtPct(gMax)}/an`}
              </span>
            </div>
          )}

          <div className="space-y-3">
            {refs.map((r) => {
              // Contrats à montrer (on masque le cas redondant où le seul "contrat"
              // reprend le nom de l'assureur, fréquent côté AV Luxembourg).
              // `contracts` peut être null côté RPC (assureur référencé sans liste
              // de contrats détaillée) → garde obligatoire, sinon .filter crashe
              // la fiche entière (TypeError) au rendu SSR et client.
              const all = r.contracts ?? [];
              const contracts = all.filter(
                (c) => c && !(all.length === 1 && c === r.company),
              );
              // Minimum de souscription du support par contrat (si connu).
              const mins = r.minimums ?? {};
              const fmtEur = (n: number) =>
                `${n.toLocaleString("fr-FR", { maximumFractionDigits: 0 })} €`;
              // On remonte en tête les contrats dont le minimum est renseigné (info
              // porteuse pour le CGP), sans changer l'ensemble affiché.
              const shown = [...contracts].sort(
                (a, b) => (mins[b] != null ? 1 : 0) - (mins[a] != null ? 1 : 0),
              );
              return (
                <div key={r.company}>
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-meta font-semibold text-ink">{r.company}</p>
                    {contracts.length > 0 && (
                      <span className="text-caption text-muted-2 shrink-0">
                        {contracts.length} contrat{contracts.length > 1 ? "s" : ""}
                      </span>
                    )}
                  </div>
                  {shown.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-0.5 mt-1.5">
                      {shown.map((c) => {
                        const t = termsByKey.get(`${r.company}::${c}`);
                        const fee = fmtPct(t?.frais_gestion_uc_pct);
                        const min = mins[c];
                        return (
                          <div
                            key={c}
                            className="flex items-baseline justify-between gap-2 px-1.5 py-1 -mx-1.5"
                          >
                            <span className="text-caption text-muted truncate">
                              {/* Le contrat mène à sa fiche : frais, assureur, et l'univers où ce fonds se compare. */}
                              <Link
                                href={cheminContrat(`${r.company}::${c}`)}
                                className="hover:text-accent hover:underline underline-offset-2 transition-colors"
                              >
                                {c}
                              </Link>
                              {min != null && (
                                <span className="ml-1 text-ink-2 font-medium">· dès {fmtEur(min)}</span>
                              )}
                            </span>
                            {fee && (
                              <span className="text-caption font-mono text-muted-2 shrink-0">
                                {fee}/an
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </Card>
  );
}
