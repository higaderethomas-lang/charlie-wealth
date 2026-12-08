"use client";

import { SourcesPortefeuille } from "@/components/ui/SourcesDonnees";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/Card";
import { PageShell } from "@/components/ui/Page";
import { ArrowLeft, Check, Download } from "@/components/ui/icons";
import { Btn } from "@/components/ui/Btn";
import { ResultActions } from "@/components/ui/ResultActions";
import { EnregistrerDossier } from "@/components/dossiers/EnregistrerDossier";
import { ArbitragesCard } from "@/components/existant/ArbitragesCard";
import { PortfolioBacktest } from "@/components/portfolio/PortfolioBacktest";
import { PortfolioExposure } from "@/components/portfolio/PortfolioExposure";
import { PortfolioSummary } from "@/components/portfolio/PortfolioSummary";
import { AllocationClassBars } from "@/components/portfolio/AllocationClassBars";
import { RiskDistribution } from "@/components/portfolio/RiskDistribution";
import { CorrelationCard } from "@/components/portfolio/CorrelationCard";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { SupportsHistory } from "@/components/portfolio/SupportsHistory";
import { RemunerationSummary } from "@/components/portfolio/RemunerationSummary";
import { top20CoveragePct, type Recommendation } from "@/lib/analyseExistant";
import { useAnalyse, PCT, signTone } from "@/components/existant/AnalyseExistantContext";
import { useCabinet } from "@/components/CabinetProvider";

// Page entièrement dédiée au diagnostic d'un portefeuille existant. Rendu
// volontairement IDENTIQUE au parcours « construire » : même bandeau de synthèse,
// mêmes sections, mêmes blocs (répartition, risque, diversification, frais,
// historique). On ajoute « Points d'attention » (anomalies), propre au diagnostic.
// L'état provient du contexte monté dans le layout /simulateurs/analyse-portefeuille ; en
// accès direct sans analyse produite, la vue redirige vers le dépôt.
export function AnalyseExistantResults() {
  const router = useRouter();
  const { synthese, consolidated, total, hydrated } = useAnalyse();
  // Réglages de document du cabinet, appliqués au deck exporté plus bas.
  const { cabinet } = useCabinet();
  // Posé AVANT le retour conditionnel plus bas : un hook après un `return` changerait
  // l'ordre des hooks d'un rendu à l'autre.
  const [exportEnCours, setExportEnCours] = useState(false);

  useEffect(() => {
    if (hydrated && !synthese) router.replace("/analyse");
  }, [hydrated, synthese, router]);

  if (!synthese) return null;

  const holdings = consolidated.slice(0, 20).map((p) => ({ isin: p.isin, weight: p.weight * 100 }));

  /**
   * Export du document d'analyse.
   *
   * 🛑 CET ÉCRAN N'EN AVAIT AUCUN. Toute la mécanique existait pourtant de bout en bout —
   * `fabriquerDeck` traite le genre `analyser`, `filenameFor` lui donne son nom
   * (`Charlie_Analyse.pptx`), `resultatSubject` son objet (« Votre analyse de
   * portefeuille ») — mais rien à l'écran ne la déclenchait : la branche était morte,
   * verte dans les tests du module, inatteignable en production. C'était aussi le seul des
   * trois écrans de résultat depuis lequel un conseiller ne pouvait rien emporter, donc
   * le seul qui ne demandait jamais de coordonnées.
   *
   * Le deck se construit depuis la MÊME présentation que le portefeuille
   * (`buildAllocationDeck`), qui est exactement ce que `synthese.presentation` porte.
   */
  async function exportDeck() {
    const [{ buildAllocationDeck }, { getLogoDataUri }, brandingMod, { withCabinetDocument }] =
      await Promise.all([
        import("@/lib/allocationPptx"),
        import("@/lib/pdf/logoClient"),
        import("@/lib/branding"),
        import("@/lib/cabinetPolicy"),
      ]);
    const branding = brandingMod.loadStoredBranding();
    const active = branding.enabled;
    const cabinetLogo =
      active && branding.logo ? await brandingMod.logoToPng(branding.logo) : null;
    const logo = cabinetLogo ?? (await getLogoDataUri());
    const accent = active && branding.accent ? branding.accent : undefined;
    // 🛑 Plus de `as never` : ce cast faisait taire une incompatibilité réelle.
    // `synthese.presentation` était bâtie pour des composants d'ÉCRAN et ne
    // portait ni titre, ni tableau de supports, ni rôle par ligne — le document
    // sortait avec une couverture sans titre et un « Supports retenus » vide.
    // Réglages de document du cabinet : mêmes mentions, mêmes sections et mêmes
    // coordonnées que sur le deck du portefeuille construit. Les deux documents
    // sortent du même constructeur, ils doivent aussi sortir des mêmes réglages.
    const pres = withCabinetDocument(synthese!.presentation, cabinet, branding.orgName);
    await buildAllocationDeck(pres, logo, accent).writeFile({
      fileName: "analyse-portefeuille.pptx",
    });
  }

  // Régression 2026-08-10 : `synthese.truncated` était calculé (portefeuille
  // consolidé > 20 lignes → l'API de corrélation/backtest ne porte que sur le
  // top 20 par poids) mais n'était affiché nulle part. Le conseiller ne
  // savait jamais que l'analyse ne couvrait pas tout le portefeuille.
  const coveragePct = synthese.truncated ? top20CoveragePct(consolidated, total) : null;

  return (
    <PageShell className="space-y-5">
      <Link
        href="/analyse"
        className="tap-32 inline-flex items-center gap-1 text-meta text-muted hover:text-ink transition-colors w-fit"
      >
        <ArrowLeft size={14} /> Relevés
      </Link>

      {/* Même place que sur les frais et le portefeuille (cf. `ResultActions`). Le
          libellé n'a pas de qualifiant : cet écran ne produit qu'un document. */}
      <ResultActions>
        <EnregistrerDossier />
        <Btn
          variant="primary"
          size="sm"
          loading={exportEnCours}
          onClick={async () => {
            setExportEnCours(true);
            try {
              await exportDeck();
            } finally {
              setExportEnCours(false);
            }
          }}
        >
          <Download size={14} /> Exporter (PowerPoint)
        </Btn>
      </ResultActions>

      {coveragePct != null && (
        <p className="text-meta text-warn bg-warn-soft rounded-lg px-3 py-2">
          {consolidated.length} supports consolidés : corrélation, volatilité et performance
          historique portent sur les 20 principales positions par poids ({PCT(coveragePct, 0)}{" "}
          de l&apos;encours), limite technique de l&apos;analyse de marché. Frais, SRI et points
          d&apos;attention couvrent l&apos;intégralité du portefeuille.
        </p>
      )}

      {/* Bandeau de synthèse : le portefeuille en un coup d'œil (composition,
          perf réalisée, volatilité, frais, jauge SRI, patrimoine). */}
      <PortfolioSummary
        presentation={synthese.presentation}
        avgTerPct={synthese.terMoyen}
        avgTerExcludesScpi={synthese.terExcludesScpi}
        eyebrow="Portefeuille analysé"
        amountEur={total}
        statOverrides={{
          perf: {
            label: "Perf. annualisée",
            value: synthese.analysis?.ratios?.annual_return != null ? PCT(synthese.analysis.ratios.annual_return * 100) : "-",
            tone: signTone(synthese.analysis?.ratios?.annual_return) ?? undefined,
            hint: "Performance annualisée réelle sur la période analysée. Performances passées non garanties.",
          },
          vol: {
            value: synthese.analysis?.ratios?.volatility != null ? PCT(synthese.analysis.ratios.volatility * 100) : "-",
            hint: "Volatilité annualisée réelle sur la période analysée.",
          },
        }}
      />

      {/* ─── Section 1 : le portefeuille (composition, risque, diversification) ─── */}
      <SectionLabel>Le portefeuille</SectionLabel>

      <div className="grid lg:grid-cols-2 gap-5 items-start">
        <div className="space-y-5">
          <AllocationClassBars rows={synthese.presentation.classBreakdown} />
          <RiskDistribution riskProfile={synthese.presentation.riskProfile} />
        </div>
        <PortfolioExposure lines={consolidated.slice(0, 40).map((p) => ({ isin: p.isin, weight: p.weight * 100 }))} />
      </div>

      {synthese.corr && <CorrelationCard names={synthese.corr.names} matrix={synthese.corr.matrix} />}

      {/* Points d'attention — anomalies détectées, le cœur de la valeur CGP
          (spécifique à l'analyse d'un portefeuille existant). */}
      <section>
        <h2 className="text-title text-ink font-semibold mb-3">Points d&apos;attention</h2>
        {synthese.recos.length === 0 ? (
          <Card className="p-4 flex items-start gap-2.5">
            <span className="flex items-center justify-center w-7 h-7 rounded-full bg-ok-soft text-ok shrink-0">
              <Check size={15} />
            </span>
            <div className="text-meta text-ink-2">
              <p>
                Corrélations, doublons de sous-jacents, concentration, structure d&apos;allocation,
                frais des supports et couple rendement/risque maîtrisés. Aucune anomalie détectée.
              </p>
            </div>
          </Card>
        ) : (
          <div className="grid gap-2.5">
            {synthese.recos.map((reco) => (
              <RecoCard key={`${reco.kind}-${reco.title}`} reco={reco} />
            ))}
            {/* Troncature dite, jamais muette : l'écran plafonne à six cartes,
                et un portefeuille dégradé peut en déclencher quinze. */}
            {synthese.recosEcartes > 0 && (
              <p className="text-meta text-ink-2 px-1">
                {synthese.recosEcartes} autre{synthese.recosEcartes > 1 ? "s" : ""} point
                {synthese.recosEcartes > 1 ? "s" : ""} d&apos;attention, moins prioritaire
                {synthese.recosEcartes > 1 ? "s" : ""}, ne {synthese.recosEcartes > 1 ? "sont" : "est"} pas
                affiché{synthese.recosEcartes > 1 ? "s" : ""} ici.
              </p>
            )}
          </div>
        )}
      </section>

      {/* Passer au portefeuille proposé : ventes et achats, support par support. */}
      <ArbitragesCard detenus={consolidated.map((p) => ({ isin: p.isin, name: p.name, amount: p.amount }))} />

      {/* ─── Section 2 : frais & rémunération (optionnel, replié — l'analyse
          mène par l'investissement, le CGP déplie s'il veut le détail des frais) ─── */}
      {synthese.remu && (
        <details className="group pt-3">
          <summary className="flex items-center justify-between gap-3 cursor-pointer list-none marker:content-['']">
            <span className="text-caption uppercase tracking-widest text-muted font-semibold">
              Frais &amp; rémunération
            </span>
            <span className="text-meta text-muted tabular-nums">
              {synthese.remu.clientCostPct != null
                ? `Coût client ${PCT(synthese.remu.clientCostPct, 2)}/an`
                : "Voir le détail"}
              <span className="ml-1.5 text-muted-2 group-open:hidden">＋</span>
              <span className="ml-1.5 text-muted-2 hidden group-open:inline">−</span>
            </span>
          </summary>
          <div className="mt-3">
            {/* Pas d'auto-détection de contrat sur ce parcours (cf.
                AnalyseExistantContext) : la convention n'est jamais rattachée
                automatiquement, seule l'estimation de place s'applique. */}
            <RemunerationSummary remu={synthese.remu} conventionLabel={null} />
          </div>
        </details>
      )}

      {/* ─── Section 3 : performance & historique ─── */}
      <SectionLabel>Performance &amp; historique</SectionLabel>
      <PortfolioBacktest holdings={holdings} />
      <SupportsHistory holdings={holdings} />

      <SourcesPortefeuille isins={consolidated.map((p) => p.isin)} />
    </PageShell>
  );
}

// ── Carte d'alerte (Points d'attention) ───────────────────────────────────────
const RECO_META: Record<Recommendation["kind"], { label: string; border: string; badge: string; dot: string }> = {
  correlation: { label: "Diversification", border: "border-l-accent", badge: "text-accent", dot: "bg-accent" },
  allocation: { label: "Allocation", border: "border-l-accent", badge: "text-accent", dot: "bg-accent" },
  concentration: { label: "Concentration", border: "border-l-brown", badge: "text-brown", dot: "bg-brown" },
  liquidite: { label: "Liquidité", border: "border-l-brown", badge: "text-brown", dot: "bg-brown" },
  risque: { label: "Risque", border: "border-l-warn", badge: "text-warn", dot: "bg-warn" },
  frais: { label: "Frais", border: "border-l-warn", badge: "text-warn", dot: "bg-warn" },
};

function RecoCard({ reco }: { reco: Recommendation }) {
  const m = RECO_META[reco.kind];
  return (
    <Card className={`p-4 border-l-4 ${m.border}`} data-testid="reco-card">
      <div className="flex items-center gap-1.5 mb-1">
        <span className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${m.dot}`} />
        <p className={`text-caption uppercase tracking-widest font-semibold ${m.badge}`}>{m.label}</p>
      </div>
      <h3 className="text-body font-semibold text-ink mb-0.5">{reco.title}</h3>
      <p className="text-meta text-muted leading-snug">{reco.detail}</p>
    </Card>
  );
}
