"use client";

import { SourcesPortefeuille } from "@/components/ui/SourcesDonnees";
import { noteHorizonSansActions } from "@/lib/profileToConstraints";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/Card";
import { Btn } from "@/components/ui/Btn";
import { LienDeposerFonds } from "@/components/screener/BaseVideEtat";
import { BASE_VIDE_PORTEFEUILLE } from "@/lib/baseVide";
import { ArrowLeft } from "@/components/ui/icons";
import { PageShell } from "@/components/ui/Page";
import { AllocationReport } from "@/components/portfolio/AllocationReport";
import { PortfolioSummary } from "@/components/portfolio/PortfolioSummary";
import { AllocationClassBars } from "@/components/portfolio/AllocationClassBars";
import { RiskDistribution } from "@/components/portfolio/RiskDistribution";
import { weightedTer, weightedTerDetail } from "@/lib/allocationRationale";
import { MarkowitzChart } from "@/components/portfolio/MarkowitzChart";
import { PortfolioExposure } from "@/components/portfolio/PortfolioExposure";
import { PortfolioBacktest } from "@/components/portfolio/PortfolioBacktest";
import { SupportsHistory } from "@/components/portfolio/SupportsHistory";
import { DEFAULT_CONSTRAINTS, pinWeight } from "@/lib/optimizer";
import { GOAL_PRIORITY_LABELS, type ClientGoal } from "@/lib/clientProfile";
import { goalToPlan, requiredAnnualReturn, goalSuccessProbabilityMC } from "@/lib/goalPlanning";
import { hasAnyConvention } from "@/lib/cabinet";
import { useCabinet } from "@/components/CabinetProvider";
import { saveLastPortfolio } from "@/lib/lastPortfolio";
import { buildRemuneration } from "@/lib/remuneration";
import { RemunerationSummary } from "@/components/portfolio/RemunerationSummary";
import type { ContractType } from "@/lib/insurer-envelope";
import { usePortfolioStudio, type PocketStats } from "@/components/portfolio/PortfolioStudioContext";
import { CorrelationCard } from "@/components/portfolio/CorrelationCard";
import { StressCard } from "@/components/portfolio/StressCard";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { ResultActions } from "@/components/ui/ResultActions";
import { EnregistrerDossier } from "@/components/dossiers/EnregistrerDossier";

// ─── Projets du client : une poche par projet ─────────────────────────────────

function probTone(p: number): { cls: string; label: string } {
  if (p >= 0.75) return { cls: "text-ok", label: "en bonne voie" };
  if (p >= 0.5) return { cls: "text-warn", label: "atteignable, à surveiller" };
  return { cls: "text-danger", label: "compromis en l'état" };
}

const eur = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} €`;

function GoalsCard({
  goals,
  globalMu,
  globalSigma,
  pockets,
  amountEur,
}: {
  goals: ClientGoal[];
  globalMu: number;
  globalSigma: number;
  pockets: Record<string, PocketStats>;
  amountEur: number | null;
}) {
  const rows = useMemo(
    () =>
      goals
        .map((g) => ({ goal: g, plan: goalToPlan(g) }))
        .filter((r) => r.plan !== null)
        .map(({ goal, plan }) => {
          const pocket = pockets[goal.id] ?? null;
          const mu = pocket?.mu ?? globalMu;
          const sigma = pocket?.sigma ?? globalSigma;
          return {
            goal,
            plan: plan!,
            pocket,
            rReq: requiredAnnualReturn(plan!),
            prob: goalSuccessProbabilityMC(plan!, mu, sigma),
            mu,
            sigma,
          };
        }),
    [goals, pockets, globalMu, globalSigma],
  );
  if (rows.length === 0) return null;

  // Cohérence des moyens : la somme des capitaux affectés aux poches ne peut pas
  // dépasser le montant à investir du client.
  const totalAffected = rows.reduce((s, r) => s + r.plan.initial, 0);
  const overAllocated = amountEur != null && totalAffected > amountEur + 0.5;

  return (
    <Card className="px-5 py-5">
      <div className="flex items-baseline justify-between gap-3 mb-4">
        <h2 className="text-title text-ink font-semibold">Projets du client</h2>
      </div>
      {overAllocated && (
        <p className="text-meta text-warn bg-warn-soft rounded-lg px-3 py-2 mb-3">
          Capitaux affectés ({eur(totalAffected)}) &gt; montant à investir ({eur(amountEur!)}) : revoir la répartition.
        </p>
      )}
      <div className="space-y-4">
        {rows.map(({ goal, plan, pocket, rReq, prob }) => {
          const label = goal.label.trim() || "Projet";
          const tone = prob != null ? probTone(prob) : null;
          const barColor =
            tone?.cls === "text-ok" ? "var(--color-ok)" : tone?.cls === "text-warn" ? "var(--color-warn)" : "var(--color-danger)";
          return (
            <div key={goal.id} className="border-t border-line-soft pt-4 first:border-t-0 first:pt-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                <span className="text-body font-semibold text-ink">{label}</span>
                <span className="text-caption text-muted tabular-nums">
                  {eur(plan.target)} · {plan.years} ans · {GOAL_PRIORITY_LABELS[goal.priority]}
                </span>
              </div>

              {rReq === null ? (
                <p className="text-meta text-danger mt-1.5">
                  Hors de portée avec les moyens affectés. Augmenter l&apos;épargne ou revoir la cible.
                </p>
              ) : (
                <>
                  {/* Barre de probabilité : le signal principal, en couleur. */}
                  <div className="flex items-center gap-3 mt-2">
                    <div className="flex-1 h-2.5 rounded-full bg-paper-2 overflow-hidden">
                      {prob != null && (
                        <div className="h-full rounded-full transition-all" style={{ width: `${Math.round(prob * 100)}%`, backgroundColor: barColor }} />
                      )}
                    </div>
                    {prob != null && (
                      <span className={`text-body font-semibold tabular-nums shrink-0 ${tone!.cls}`}>{(prob * 100).toFixed(0)} %</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 mt-1.5 text-caption text-muted">
                    <span className={tone!.cls}>{tone!.label}</span>
                    <span className="tabular-nums">
                      {eur(plan.initial)} affectés{plan.monthly > 0 ? ` + ${eur(plan.monthly)}/mois` : ""} · requis{" "}
                      <span className="text-ink-2 font-medium">{rReq <= 0 ? "sécurisé" : `${(rReq * 100).toFixed(1).replace(".", ",")} %/an`}</span>
                    </span>
                  </div>
                </>
              )}

              {pocket && (
                <p className="text-caption text-muted-2 mt-1.5">
                  Poche dédiée : SRI ≤ {pocket.sriCap} · ~{(pocket.mu * 100).toFixed(1).replace(".", ",")} %/an · vol {(pocket.sigma * 100).toFixed(1).replace(".", ",")} %
                  {pocket.relaxedFrom != null && ` · assoupli depuis SRI ≤ ${pocket.relaxedFrom}`}
                  {pocket.fallback && " · portefeuille global utilisé"}
                </p>
              )}
              {rReq !== null && prob != null && prob < 0.5 && (
                <p className="text-caption text-muted-2 mt-1">
                  Leviers : épargner plus, allonger l&apos;horizon, revoir la cible ou accepter plus de risque.
                </p>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

// ─── Page dédiée au portefeuille : toutes les métriques ───────────────────────

export function StudioResults() {
  const router = useRouter();
  const {
    presentation, result, pockets, simWeights, setSimWeights,
    corr, amountEur, monthlyEur, spreadMonths, horizon, lastRemoved, excluded, profile,
    removeFund, includeFund, restoreFund,
    resultCov, effectiveResult, effectivePresentation, projected,
    pptBusy, downloadPptx, convention, contract, source,
    errorMsg, hydrated, spec,
  } = usePortfolioStudio();
  const { cabinet } = useCabinet();

  // Accès direct / rechargement sans portefeuille généré → retour aux réglages.
  // On attend la restauration du cache (hydrated) avant de trancher : sinon on
  // renverrait aux réglages alors que le portefeuille mis en cache va réapparaître.
  useEffect(() => {
    if (hydrated && (!result || !presentation)) router.replace("/portefeuille");
  }, [hydrated, result, presentation, router]);

  // Frais du contrat SÉLECTIONNÉ (av_contract_terms) pour un coût client exact,
  // comme le parcours « déposer » : mêmes données, même calcul. Repli indicatif
  // si le contrat n'est pas en base (ou mode démo sans clé "::").
  const [contractTerms, setContractTerms] = useState<{
    fee: number | null; entry: number | null; types: ContractType[] | null;
  }>({ fee: null, entry: null, types: null });
  useEffect(() => {
    if (!contract || !contract.includes("::")) {
      setContractTerms({ fee: null, entry: null, types: null });
      return;
    }
    let alive = true;
    fetch(`/api/contract/terms?key=${encodeURIComponent(contract)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((t) => {
        if (!alive) return;
        setContractTerms(
          t?.found
            ? { fee: t.frais_gestion_uc_pct ?? null, entry: t.frais_entree_pct ?? null, types: (t.types ?? null) as ContractType[] | null }
            : { fee: null, entry: null, types: null },
        );
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [contract]);

  const shownLines = (effectiveResult ?? result)?.lines ?? [];
  // Coût client + rémunération cabinet, MÊME moteur (lib/remuneration) et MÊME
  // rendu (RemunerationSummary) que le parcours « déposer ». Snapshot au montant
  // du projet client ; null tant qu'aucun montant n'est saisi.
  const remu = useMemo(() => {
    // Un candidat laissé à 0 % par l'optimiseur n'est pas détenu : il n'a ni
    // montant ni rémunération, et se lisait comme une ligne « 0 € — » de plus
    // que le compteur « N supports ». On l'exclut comme ailleurs (exposition,
    // backtest, lien Frais) ; aucun total ne bouge, un poids nul ne pesait sur
    // aucune somme ni aucune moyenne.
    const activeLines = shownLines.filter((l) => l.weight > 0);
    if (amountEur == null || amountEur <= 0 || activeLines.length === 0) return null;
    const totalW = activeLines.reduce((s, l) => s + Math.max(0, l.weight), 0) || 1;
    const holdings = activeLines.map((l) => ({
      isin: l.isin,
      name: l.name,
      amount: amountEur * (Math.max(0, l.weight) / totalW),
      terFrac: l.ter ?? null,
      retroFallbackFrac: l.retrocession ?? null,
      fondsEuros: l.productType === "fonds_euros",
    }));
    // Même moyenne que la tuile et le document, une seule formule : les SCPI en
    // sont exclues (frais prélevés sur les loyers, rendement publié déjà net).
    // Les inclure gonflait aussi le coût client du CTD, alors que rien de plus
    // n'est prélevé au client — exactement le double comptage que la chaîne
    // s'interdit déjà sur la perf nette (cf. lib/format).
    const terMoyen = weightedTer(activeLines);
    const terMoyenPct = terMoyen != null ? terMoyen * 100 : null;
    return buildRemuneration(holdings, convention, {
      terMoyenPct,
      contractFeePct: contractTerms.fee,
      contractEntryPct: contractTerms.entry,
      contractTypes: contractTerms.types,
      honoraireForfait: cabinet.honoraireForfait,
      honoraireAnnuel: cabinet.honoraireAnnuel,
    });
  }, [shownLines, amountEur, convention, contractTerms, cabinet.honoraireForfait, cabinet.honoraireAnnuel]);
  const conventionLabel = hasAnyConvention(convention)
    ? (contract.includes("::") ? contract.split("::")[1] : contract)
    : null;

  // Mémorise le portefeuille affiché → importable depuis l'onglet « Frais »
  // (le contexte du studio ne survit pas au changement d'onglet).
  useEffect(() => {
    const lines = (effectiveResult ?? result)?.lines ?? [];
    if (lines.length === 0) return;
    saveLastPortfolio({
      lines: lines.map((l) => ({ isin: l.isin, name: l.name, weight: l.weight })),
      montant: amountEur,
      contract,
    });
  }, [effectiveResult, result, amountEur, contract]);

  if (!presentation || !result) return null;

  // Édition directe du poids depuis le tableau détaillé : même pipeline que les
  // curseurs du plan de Markowitz (state `simWeights`, partagé), aligné sur
  // `result.lines` — PAS sur `pres.table`, qui exclut les lignes à poids nul
  // et n'a donc pas les mêmes index. `pinWeight` épingle la ligne éditée
  // exactement à la valeur saisie (contrairement au curseur, proportionnel) :
  // sans ça, la case affichée dérive de ce qui vient d'être tapé à chaque
  // frappe et il est impossible de saisir un nombre à deux chiffres.
  function handleWeightChange(isin: string, weightPct: number) {
    if (!result) return;
    const idx = result.lines.findIndex((l) => l.isin === isin);
    if (idx === -1) return;
    const base =
      simWeights && simWeights.length === result.lines.length
        ? simWeights
        : result.lines.map((l) => l.weight);
    setSimWeights(pinWeight(base, idx, weightPct));
  }

  const shown = effectiveResult ?? result;
  const pres = effectivePresentation ?? presentation;
  // Supports réellement détenus (poids > 0). Un candidat laissé à 0 % par
  // l'optimiseur ne fait pas partie du portefeuille : on l'exclut des surfaces
  // d'affichage par fonds (exposition, backtest, historique, lien Frais) pour
  // rester cohérent avec le compteur « N supports » de la présentation.
  const shownActiveLines = shown.lines.filter((l) => l.weight > 0);
  // Profil sans actions à cause d'un horizon court : on le dit, sauf si le
  // conseiller a fixé lui-même la répartition (l'horizon ne l'incline alors pas).
  const noteHorizon =
    Object.keys(spec.classTargets).length > 0
      ? null
      : noteHorizonSansActions({
          risk: profile.risk_profile,
          chosenClasses: profile.asset_classes,
          horizonYears: spec.horizonYears ?? profile.horizon_years,
          poidsActions: shownActiveLines.filter((l) => l.assetClass === "actions").reduce((t, l) => t + l.weight, 0),
        });
  const { ter: avgTer, excludedWeight: scpiWeight } = weightedTerDetail(shown.lines);
  const avgTerPct = avgTer != null ? avgTer * 100 : null;
  const projection =
    projected != null && horizon != null
      ? { amountEur: amountEur ?? 0, monthlyEur: monthlyEur ?? 0, spreadMonths: spreadMonths ?? 0, horizon, projected }
      : null;

  return (
    <PageShell className="space-y-5">
      <Link
        href="/portefeuille"
        className="tap-32 inline-flex items-center gap-1 text-meta text-muted hover:text-ink transition-colors w-fit"
      >
        <ArrowLeft size={14} /> Réglages
      </Link>

      {/* L'export était posé au tiers de la page, après les fonds écartés et avant la
          première section — donc à un endroit qui ne se justifiait que par l'ordre dans
          lequel l'écran a été écrit. Il rejoint la place commune à tous les résultats
          (cf. `ResultActions`). */}
      <ResultActions>
        <EnregistrerDossier />
        <Btn variant="primary" size="sm" loading={pptBusy}
          onClick={downloadPptx}>Exporter (PowerPoint)</Btn>
      </ResultActions>

      {/* Erreur d'un recalcul déclenché depuis cette page (retrait d'un fonds
          rendant l'univers du contrat insuffisant, mode API) : le portefeuille
          précédent reste affiché en dessous. */}
      {errorMsg && (
        <Card className="px-4 py-2.5 border-danger/30 bg-danger-soft/40">
          <span className="text-meta text-danger">{errorMsg}</span>
          {errorMsg === BASE_VIDE_PORTEFEUILLE && <LienDeposerFonds className="ml-3" />}
        </Card>
      )}

      {/* Demandes non satisfaites : classe cible sans fonds, zone non
          représentée, contrainte levée. Le moteur les disait dans des notes que
          rien n'affichait, le conseiller découvrait l'écart en relisant le
          document client. En tête, avant la synthèse. */}
      {(shown.warnings ?? []).length > 0 && (
        <Card className="px-4 py-3 border-warn/30 bg-warn-soft/40">
          <ul className="space-y-1.5">
            {/* Clé par RANG, pas par texte : deux demandes non satisfaites peuvent
                produire la même phrase (deux classes cibles vidées par le même contrat),
                et deux `key` identiques font disparaître la seconde. Le moteur n'en émet
                pas deux pareilles aujourd'hui — c'est justement pourquoi personne ne le
                verrait le jour où il le ferait. */}
            {(shown.warnings ?? []).map((w, i) => (
              <li key={`${i}-${w}`} className="text-meta text-warn leading-snug">{w}</li>
            ))}
          </ul>
        </Card>
      )}

      {/* ─── Bandeau de synthèse : le portefeuille en un coup d'œil ─── */}
      <PortfolioSummary presentation={pres} avgTerPct={avgTerPct} avgTerExcludesScpi={scpiWeight > 0} projection={projection} />

      {/* Fonds retiré : suggestion d'un remplaçant similaire */}
      {lastRemoved && (
        <Card className="px-4 py-3 border-accent/40">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <span className="text-meta text-ink-2">
              <strong className="text-ink">{lastRemoved.name}</strong> retiré du portefeuille.
            </span>
            <button
              className="text-meta text-muted hover:text-ink underline underline-offset-2"
              onClick={() => restoreFund(lastRemoved.isin)}
            >
              Annuler le retrait
            </button>
          </div>
          {lastRemoved.similars.length > 0 && (
            <div className="mt-2.5">
              <p className="text-caption text-muted mb-1.5">Remplacer par un fonds similaire</p>
              <div className="flex flex-wrap gap-1.5">
                {lastRemoved.similars.map((s) => (
                  <button
                    key={s.isin}
                    onClick={() => includeFund(s.isin, s.name)}
                    className="text-label leading-snug text-left px-2.5 py-1 rounded-lg border border-line text-ink-2 bg-paper-2 hover:border-brown/30 hover:text-ink transition-colors"
                    title={s.isin}
                  >
                    + {s.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Fonds écartés (réintégrables) */}
      {excluded.length > 0 && (
        <Card className="px-4 py-3">
          <p className="text-caption text-muted mb-1.5">Fonds écartés</p>
          <div className="flex flex-wrap gap-1.5">
            {excluded.map((f) => (
              <span key={f.isin} className="inline-flex items-center gap-1.5 text-label leading-snug px-2.5 py-1 rounded-lg border border-line text-ink-2 bg-paper-2">
                {f.name}
                <button
                  aria-label={`Réintégrer ${f.name}`}
                  title="Réintégrer ce fonds"
                  onClick={() => restoreFund(f.isin)}
                  className="text-muted hover:text-ok shrink-0"
                >
                  ↩
                </button>
              </span>
            ))}
          </div>
        </Card>
      )}


      {/* ─── Section 1 : le portefeuille (composition, risque, diversification) ─── */}
      <SectionLabel>Le portefeuille</SectionLabel>

      {/* Curseurs risque/rendement (Markowitz) : l'ajustement se répercute en
          direct sur les répartitions et le tableau ci-dessous. */}
      {resultCov && (
        <MarkowitzChart
          lines={result.lines}
          cov={resultCov}
          riskFree={DEFAULT_CONSTRAINTS.riskFree}
          weights={simWeights}
          onWeightsChange={setSimWeights}
        />
      )}

      {/* Répartitions : à gauche la composition (classes + distribution du
          risque), à droite l'exposition géo/secteurs par transparence. Colonnes
          équilibrées ; toutes suivent les curseurs simulés. */}
      <div className="grid lg:grid-cols-2 gap-5 items-start">
        <div className="space-y-5">
          <AllocationClassBars rows={pres.classBreakdown} />
          <RiskDistribution riskProfile={pres.riskProfile} />
        </div>
        <PortfolioExposure lines={shownActiveLines} />
      </div>

      {/* `robustAverage` : le verdict se lit sur la corrélation que le moteur a
          réellement retenue pour la covariance, pas sur le Pearson brut — c'est
          elle qui explique la volatilité affichée juste au-dessus. */}
      {corr && (
        <CorrelationCard
          names={corr.names}
          matrix={corr.matrix}
          robustAverage={shown.diversification?.averageCorrelationRobust ?? null}
        />
      )}

      {/* Ce que l'allocation prendrait dans un choc. Juste après la corrélation :
          les deux répondent à la même question, la première dit si les lignes
          tombent ensemble, la seconde de combien. */}
      <StressCard
        lines={shownActiveLines.map((l) => ({ isin: l.isin, weight: l.weight }))}
        amountEur={amountEur}
      />

      {/* Projets du client : une poche dédiée par projet. */}
      <GoalsCard
        goals={profile.goals}
        globalMu={shown.expectedReturn}
        globalSigma={shown.volatility}
        pockets={pockets}
        amountEur={amountEur}
      />

      {/* Ce qu'il est advenu des supports IMPOSÉS, quand ils n'ont pas suivi.
          Le tableau masque les lignes à poids nul : sans ce bandeau, le
          conseiller en imposait trois, en voyait deux, et rien ne disait où
          était passé le troisième. Les deux cas se disent ici — absent de
          l'univers, ou retenu mais sans poids. */}
      {source === "demo" &&
        shown.notes.some((n) => n.includes("introuvable dans l'univers")) && (
          <Card className="px-4 py-2.5">
            <p className="text-meta text-ink-2">
              Certains fonds imposés proviennent de votre recherche : l’univers d’exemple ne les
              contient pas. Sélectionnez votre contrat dans les réglages pour les intégrer.
            </p>
          </Card>
        )}

      {noteHorizon && (
        <Card className="px-4 py-2.5">
          <p className="text-meta text-ink-2">{noteHorizon}</p>
        </Card>
      )}

      {shown.notes
        .filter((n) => n.startsWith("Support") && n.includes("sans place"))
        .map((n) => (
          <Card key={n} className="px-4 py-2.5">
            <p className="text-meta text-ink-2">{n}</p>
          </Card>
        ))}

      {/* Une contrainte du conseiller OUTREPASSÉE se dit à l'écran. Le plafond
          de frais n'est pas opposé aux SCPI (leurs frais se prélèvent sur les
          loyers, cf. isTerExempt) : sans cette carte, il pose « frais < 2 % »,
          reçoit une SCPI à 13,2 % et rien ne le lui dit — la tuile annonce
          « hors SCPI » sans révéler que le plafond a été franchi. L'écran ne
          rend qu'une poignée de notes choisies, jamais le flot du moteur. */}
      {shown.notes
        .filter((n) => n.startsWith("Plafond de frais de "))
        .map((n) => (
          <Card key={n} className="px-4 py-2.5">
            <p className="text-meta text-ink-2">{n}</p>
          </Card>
        ))}

      {/* Détail ligne à ligne + distribution du risque + mentions. */}
      <AllocationReport presentation={pres} onRemoveLine={removeFund} onWeightChange={handleWeightChange} />

      {/* ─── Section 2 : frais & rémunération ─── */}
      {/* Coût client & rémunération cabinet — bloc PARTAGÉ avec le parcours
          « déposer » (même moteur, même rendu). Visible dès qu'un
          montant de projet client est saisi. */}
      {remu && (
        <>
          <SectionLabel>Frais &amp; rémunération</SectionLabel>
          <RemunerationSummary remu={remu} conventionLabel={conventionLabel} />
        </>
      )}

      {/* ─── Section 3 : performance & historique ─── */}
      {/* Back-test + historique par support : données réelles du contrat
          uniquement (l'univers de démonstration n'a pas de séries de prix). */}
      {source === "api" && (
        <>
          <SectionLabel>Performance &amp; historique</SectionLabel>
          <PortfolioBacktest holdings={shownActiveLines.map((l) => ({ isin: l.isin, weight: l.weight }))} />
          <SupportsHistory holdings={shownActiveLines.map((l) => ({ isin: l.isin, weight: l.weight }))} />
        </>
      )}

      <SourcesPortefeuille isins={shownActiveLines.map((l) => l.isin)} />
    </PageShell>
  );
}
