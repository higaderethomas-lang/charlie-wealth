"use client";

import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { Kpi } from "@/components/ui/Kpi";
import { capitalize } from "@/lib/format";
import type { Remuneration } from "@/lib/remuneration";
import { ScrollX } from "@/components/ui/ScrollX";

// Bloc PARTAGÉ « Coût client & rémunération cabinet » — même restitution sur les
// deux parcours (construire ET déposer), pilotée par lib/remuneration. La prose
// d'antan (paragraphes mêlant chiffres et explications) est remplacée par un
// badge de provenance + des lignes label → valeur : le CGP lit un poste par
// ligne, plus un journal.

const EUR = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const PCT = (v: number, d = 1) => `${v.toFixed(d).replace(".", ",")} %`;

/**
 * D'où vient la rémunération récurrente. Ce sous-titre disait
 * « 225 € rétrocessions UC · 0 € part contrat » : deux postes toujours écrits, dont un à
 * zéro dans l'immense majorité des cas, et des libellés télégraphiques (« part contrat »
 * ne nomme pas ce dont c'est une part).
 *
 * Deux règles maintenant. Un poste à zéro ne s'écrit pas : un montant nul n'apprend rien
 * et fait chercher ce qu'on aurait mal réglé. Et quand un SEUL poste porte tout, on ne
 * répète pas son montant — il est déjà à droite, en gros : le sous-titre n'a plus qu'à
 * dire de quoi ce montant est fait.
 */
function detailRecurrent(remu: Remuneration): React.ReactNode {
  const postes = [
    { montant: remu.ucAnnual, quoi: "rétrocessions sur les unités de compte" },
    { montant: remu.eurosAnnual, quoi: "rétrocession sur le fonds en euros" },
    { montant: remu.contractAnnual, quoi: "part des frais de gestion du contrat" },
  ].filter((p) => p.montant > 0);

  const recurrent =
    postes.length === 0
      ? null
      : postes.length === 1
        ? capitalize(postes[0].quoi)
        : postes.map((p) => `${EUR.format(p.montant)} de ${p.quoi}`).join(" · ");

  // Les frais d'entrée ne sont pas récurrents : ils se disent, mais jamais sans leur
  // « une seule fois », sinon ils se lisent comme un revenu annuel de plus.
  const entree =
    remu.entryOnce > 0 ? `${EUR.format(remu.entryOnce)} à la souscription, une seule fois` : null;

  const parts = [recurrent, entree].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

// Une ligne « poste → montant » avec un détail secondaire optionnel.
function Row({ label, value, detail, testId }: { label: string; value: string; detail?: React.ReactNode; testId?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5 border-t border-line-soft first:border-t-0" data-testid={testId}>
      <div className="min-w-0">
        <span className="text-meta text-ink-2">{label}</span>
        {detail && <span className="block text-caption text-muted mt-0.5">{detail}</span>}
      </div>
      <span className="text-meta text-ink font-semibold tabular-nums text-right shrink-0">{value}</span>
    </div>
  );
}

export function RemunerationSummary({
  remu,
  conventionLabel,
  detailHref,
  peutRattacher = false,
}: {
  remu: Remuneration;
  /** Libellé du contrat dont la convention est appliquée (null = taux de place). */
  conventionLabel: string | null;
  /** Lien vers le détail granulaire des frais (onglet Frais). Fourni = remplace
   *  le rattachement de convention par un accès direct au détail. */
  detailHref?: string;
  /**
   * L'écran est-il capable d'APPLIQUER une convention rattachée. Par défaut non.
   *
   * Ce n'est pas une préférence d'affichage : le parcours « analyser » passe `null` en dur
   * comme convention (`AnalyseExistantContext`), aucune convention du cabinet ne s'y
   * applique jamais. Y proposer « Rattacher une convention » enverrait le conseiller
   * régler quelque chose qui ne changerait rien à l'écran qu'il regarde — une passerelle
   * qui ment, ce que design.md interdit aux liens entre parcours.
   */
  peutRattacher?: boolean;
}) {
  return (
    <section data-testid="remu-section">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 mb-3">
        <h2 className="text-title text-ink font-semibold">Coût client &amp; rémunération cabinet</h2>
        <div className="flex flex-wrap items-center gap-2">
          {/* Deux états, et les deux portent quelque chose : la convention du cabinet
              (l'information d'où sortent les taux), ou l'action pour en rattacher une.
              Pas de badge inerte « Estimation de place » : un libellé gris qu'on ne
              peut pas cliquer, pour dire qu'il manque un réglage, est exactement
              l'élément décoratif du principe 2. C'est le détail de la ligne « Coût
              client » qui écrit « taux de place » à côté du taux concerné, là où le
              chiffre se lit. */}
          {conventionLabel ? (
            <span className="text-label px-2.5 py-1 rounded-full bg-accent-tint text-accent-ink border border-accent-soft">
              Convention · {conventionLabel}
            </span>
          ) : peutRattacher ? (
            <Link
              href="/cabinet"
              className="text-label px-2.5 py-1 rounded-full bg-paper-2 text-muted border border-line hover:text-ink hover:border-brown/30 transition-colors"
            >
              Rattacher une convention →
            </Link>
          ) : null}
          {detailHref && (
            <Link
              href={detailHref}
              className="text-label px-2.5 py-1 rounded-full bg-paper-2 text-ink-2 border border-line hover:text-ink hover:border-brown/30 transition-colors"
            >
              Détail des frais →
            </Link>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 mb-3">
        <Kpi label="Rémunération récurrente" value={`${EUR.format(remu.recurringAnnual)}/an`} />
        <Kpi label="Taux de rétro" value={remu.retroRatePct != null ? PCT(remu.retroRatePct, 2) : "-"} />
        <Kpi label="Coût client (CTD)" value={remu.clientCostPct != null ? `${PCT(remu.clientCostPct, 2)}/an` : "-"} />
        <Kpi label="Part du coût captée" value={remu.captureSharePct != null ? PCT(remu.captureSharePct, 0) : "-"} />
      </div>

      <Card className="px-4 py-2">
        <Row
          testId="remu-summary"
          label="Rémunération récurrente"
          value={`${EUR.format(remu.recurringAnnual)}/an`}
          detail={detailRecurrent(remu)}
        />
        {(remu.honoraireAnnuel > 0 || remu.honoraireForfait > 0) && (
          <Row
            testId="remu-honoraires"
            label="Honoraires de conseil"
            value={
              [
                remu.honoraireAnnuel > 0 ? `${EUR.format(remu.honoraireAnnuel)}/an` : null,
                remu.honoraireForfait > 0 ? `${EUR.format(remu.honoraireForfait)} forfait` : null,
              ]
                .filter(Boolean)
                .join(" + ") || "-"
            }
            detail="Facturés en sus, hors rétrocession"
          />
        )}
        {(remu.honoraireAnnuel > 0 || remu.honoraireForfait > 0) && (
          <Row
            label="Revenu cabinet total"
            value={`${EUR.format(remu.revenuRecurrentTotal)}/an`}
            detail={remu.revenuPonctuelTotal > 0 ? <>+{EUR.format(remu.revenuPonctuelTotal)} ponctuel</> : undefined}
          />
        )}
        {remu.clientCostAnnual != null && (
          <Row
            label="Coût client"
            value={`${EUR.format(remu.clientCostAnnual)}/an`}
            /* Ce que le client paie, poste par poste, dans les mots du contrat.
               La version d'avant tenait en abrégés (« frais fonds », « frais contrat »,
               « (indicatif) », « vous en captez 17 % ») : trois raccourcis et un « vous »
               qui laissait deviner de quel taux il était la part. Chaque poste nomme
               maintenant ce qu'il est, et « taux de place » dit franchement qu'aucune
               convention du cabinet n'a servi à ce calcul. */
            detail={
              <>
                {PCT(remu.supportsPct ?? 0, 2)} de frais des fonds + {PCT(remu.contractPct, 2)} de
                frais du contrat{!remu.contractSourced && " (taux de place)"}
                {remu.clientEntryOnce != null && remu.clientEntryOnce > 0 && (
                  <> · {EUR.format(remu.clientEntryOnce)} de frais d’entrée, une seule fois</>
                )}
                {remu.captureSharePct != null && (
                  <> · {PCT(remu.captureSharePct, 0)} de ce coût revient au cabinet</>
                )}
              </>
            }
          />
        )}
      </Card>

      {remu.lines.some((l) => l.retroFrac != null) && (
        <ScrollX className="mt-3">
          <table className="w-full text-caption">
            <thead>
              <tr className="text-left text-muted border-b border-line-soft">
                <th className="py-1.5 pr-3 font-medium">Support</th>
                <th className="py-1.5 pr-3 font-medium text-right">Montant</th>
                <th className="py-1.5 pr-3 font-medium text-right">Rétro.</th>
                <th className="py-1.5 font-medium text-right">Rémunération/an</th>
              </tr>
            </thead>
            <tbody>
              {remu.lines.map((l) => (
                <tr key={l.isin} className="border-b border-line-soft/60">
                  <td className="py-1.5 pr-3 text-ink truncate max-w-[16rem]" title={l.name}>{l.name}</td>
                  <td className="py-1.5 pr-3 text-right text-muted tabular-nums">{EUR.format(l.amount)}</td>
                  <td className="py-1.5 pr-3 text-right text-muted tabular-nums">
                    {l.retroFrac != null ? PCT(l.retroFrac * 100, 2) : "-"}
                  </td>
                  <td className="py-1.5 text-right text-ink-2 tabular-nums">
                    {l.retroAnnual > 0 ? `${EUR.format(l.retroAnnual)}/an` : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
      )}
    </section>
  );
}
