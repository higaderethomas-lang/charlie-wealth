"use client";

import Link from "next/link";
import { downloadRapportPptx } from "@/lib/rapportDownload";
import { downloadDici } from "@/lib/diciDownload";
import { ArrowLeft, Download } from "@/components/ui/icons";
import { NavChart } from "@/components/fund/NavChart";
import { CompleterDici } from "@/components/fund/CompleterDici";
import { SourcesListe } from "@/components/ui/SourcesDonnees";
import { ImporterVl } from "@/components/vl/ImporterVl";
import { SfdrBadge, SriBadge, MorningstarBadge } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { Card } from "@/components/ui/Card";
import type { FundDetailHF } from "@/lib/types";
import { fmtYears, fmtAumShort, dt } from "@/lib/format";
import { KpiStrip } from "./KpiStrip";
import { CharacteristicsCard } from "./CharacteristicsCard";
import { RisqueCard } from "./RisqueCard";
import { EnveloppesCard } from "./EnveloppesCard";
import { AvantageFiscalCard } from "./AvantageFiscalCard";
import { FeesCard } from "./FeesCard";
import { TrackingDifferenceCard } from "./TrackingDifferenceCard";
import { PerfNetteCard } from "./PerfNetteCard";
import { DurabiliteCard } from "./DurabiliteCard";
import { CompositionCard } from "./CompositionCard";
import { SimilarFundsCard } from "./SimilarFundsCard";
import { ReferencementCard } from "./ReferencementCard";
import { PrivateEquityCard, isPrivateEquity } from "./PrivateEquityCard";
import { StructuredProductCard, isStructured } from "./StructuredProductCard";

const LABEL_DISPLAY: Record<string, string> = {
  isr: "ISR",
  greenfin: "Greenfin",
  esg: "ESG",
  solidaire: "Solidaire",
  novethic: "Novethic",
  "towards-sustainability": "Towards Sustainability",
  "luxflag-esg": "LuxFLAG ESG",
  "luxflag-environment": "LuxFLAG Env.",
  "luxflag-climate-finance": "LuxFLAG Climat",
};

interface Props { fund: FundDetailHF; provenance?: { groupe: string; texte: string }[] }

// En-tête de bloc : sépare visuellement « le fonds » (métriques propres au support)
// de « chez le partenaire » (volet CGP : éligibilité, référencement, frais, fiscalité).
function SectionHeader({ title }: { title: string }) {
  return (
    <div className="mt-10 mb-1">
      <h2 className="text-title text-ink font-medium">{title}</h2>
    </div>
  );
}

export function FundSheetClient({ fund, provenance = [] }: Props) {
  // Non coté (FCPR/FCPI/FIP/FPCI) : pas de VL quotidienne ni de perf annualisée
  // comparable → on neutralise les blocs « cotés » (KPI perf, graphe VL, perf nette,
  // écart de réplication, risque vol/sharpe) au profit d'une carte dédiée.
  const isPE = isPrivateEquity(fund.product_type);

  return (
    <div className="h-full overflow-y-auto bg-cream">
      <div className="max-w-[1100px] mx-auto px-4 py-5 md:px-8 md:py-8">

        {/* Retour aux RÉSULTATS, pas aux réglages : on arrive ici depuis le
            tableau, qui restaure sa dernière recherche. Renvoyer à l'atelier
            ferait retaper ce qu'on vient de chercher. */}
        <Link
          href="/recherche/resultat"
          className="tap-32 inline-flex items-center gap-1 text-meta text-muted hover:text-ink transition-colors w-fit mb-6"
        >
          <ArrowLeft size={14} />
          Tous les résultats
        </Link>

        {/* Banner */}
        <Card className="px-5 py-5 md:px-7 md:py-6 mb-5">
          <div className="flex flex-col md:flex-row items-start gap-4 md:gap-6">
            <div className="flex-1 min-w-0">
              {/* Product type chip */}
              {fund.product_type && (
                <span className="inline-block text-caption uppercase tracking-widest font-semibold text-muted bg-paper-2 border border-line rounded-full px-2.5 py-0.5 mb-3">
                  {fund.product_type.toUpperCase()}
                </span>
              )}
              {/* Fund name */}
              <h1 className="text-display text-ink font-medium">
                {fund.name}
              </h1>
              {/* Gestionnaire + ISIN */}
              <div className="flex items-center gap-3 mt-2 text-meta text-muted">
                {fund.gestionnaire && <span>{fund.gestionnaire}</span>}
                <span className="font-mono text-muted-2">{fund.isin}</span>
                {fund.currency && (
                  <span className="bg-paper-2 border border-line rounded px-1.5 py-0.5 text-caption font-mono">
                    {fund.currency}
                  </span>
                )}
              </div>
              {/* Badges */}
              <div className="flex flex-wrap items-center gap-2 mt-3">
                <SfdrBadge article={fund.sfdr_article} />
                <SriBadge sri={fund.risk_score} />
                <MorningstarBadge rating={fund.morningstar_rating} />
                {fund.labels && fund.labels.filter(l => LABEL_DISPLAY[l.toLowerCase()]).map(l => (
                  <span
                    key={l}
                    className="text-caption px-2 py-0.5 rounded-full font-medium border bg-ok-soft text-ok border-ok/20"
                  >
                    {LABEL_DISPLAY[l.toLowerCase()]}
                  </span>
                ))}
              </div>
            </div>
            {/* Actions */}
            <div className="flex flex-row flex-wrap md:flex-col gap-2 shrink-0 w-full md:w-auto">
              {fund.kid_url && (
                <Btn
                  variant="outline"
                  size="sm"
                  onClick={() => downloadDici(fund.isin)}
                >
                  <Download size={13} />
                  Télécharger le DICI
                </Btn>
              )}
              <CompleterDici isin={fund.isin} />
              <ImporterVl isin={fund.isin} />
              <Btn
                variant="outline"
                size="sm"
                onClick={() => downloadRapportPptx([fund.isin])}
              >
                <Download size={13} />
                Exporter (PowerPoint)
              </Btn>
            </div>
          </div>

          {/* AUM quick stat.
              🛑 CHAQUE PAIRE EST UN SEUL BLOC (`whitespace-nowrap`). Les six
              `span` étaient frères dans le `flex-wrap` : rien ne tenait un
              libellé avec sa valeur, et en écran étroit le retour à la ligne
              tombait ENTRE les deux — « Création » finissait une ligne,
              « 30/09/2014 » ouvrait la suivante, sans plus rien pour dire de
              quoi c'était la date. Un couple intitulé/valeur se casse en fin
              de ligne comme un nombre se casse entre ses milliers : jamais. */}
          {/* Seule occurrence de ces trois repères sur la fiche (retirés de
              « Caractéristiques ») : la ligne s'affiche dès qu'UN est connu,
              et plus seulement quand l'encours l'est. */}
          {(fund.aum_eur != null || fund.track_record_years != null || fund.inception_date) && (
            <div className="mt-4 pt-4 border-t border-line-soft flex flex-wrap items-center gap-x-5 gap-y-1 md:gap-6 text-label">
              {fund.aum_eur != null && (
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="text-muted">Encours</span>
                {/* 🛑 `fmtAumShort`, pas un Intl.NumberFormat monté ici : cette
                    ligne refabriquait le format et forçait une décimale, quand le
                    bloc « Caractéristiques » du même écran passe par le helper et
                    arrondit au-dessus de 10 Md. Le même encours s'y lisait
                    « 62,0 Md€ » en tête et « 62 Md€ » quatre cents pixels plus bas. */}
                <span className="font-mono text-ink-2 font-medium">{fmtAumShort(fund.aum_eur)}</span>
              </span>
              )}
              {fund.track_record_years != null && (
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="text-muted">Ancienneté</span>
                  <span className="font-mono text-ink-2 font-medium">{fmtYears(fund.track_record_years)}</span>
                </span>
              )}
              {fund.inception_date && (
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="text-muted">Création</span>
                  <span className="font-mono text-ink-2">{dt(fund.inception_date)}</span>
                </span>
              )}
            </div>
          )}
        </Card>

        {/* ══ Bloc 1 — LE FONDS : ce qui est propre au support (vue client) ══ */}
        <SectionHeader title="Le fonds" />

        {/* Non coté : carte dédiée à la place des KPI/graphe de perf */}
        {isPE && <PrivateEquityCard fund={fund} />}

        {/* Produit structuré : carte dédiée (émetteur, mécanisme, sous-jacent,
            barrières, protection, échéance) — en tête du bloc « Le fonds ». */}
        {isStructured(fund.product_type) && <StructuredProductCard fund={fund} />}

        {/* KPI strip — masqué pour le non coté (perf annualisée non pertinente) */}
        {!isPE && <KpiStrip fund={fund} />}

        {/* NAV Chart — masqué pour le non coté (pas de VL quotidienne) */}
        {!isPE && fund.nav_history.length > 1 && (
          <Card className="px-4 py-4 md:px-7 md:py-5 mt-5">
            <NavChart data={fund.nav_history} />
          </Card>
        )}

        {/* Une carte par ligne, pleine largeur : plus aucune zone de vide latérale
            due à des cartes voisines de hauteurs inégales. */}
        <div className="flex flex-col gap-4 md:gap-5 mt-5">
          <CharacteristicsCard fund={fund} />
          {!isPE && <RisqueCard fund={fund} />}
          {!isPE && <PerfNetteCard fund={fund} />}
          {!isPE && <TrackingDifferenceCard fund={fund} />}
          <DurabiliteCard fund={fund} />
          <CompositionCard fund={fund} />
          <SimilarFundsCard isin={fund.isin} />
        </div>

        {/* ══ Bloc 2 — CHEZ LE PARTENAIRE : le volet CGP / comptable ══ */}
        <SectionHeader title="Chez le partenaire" />
        <div className="flex flex-col gap-4 md:gap-5 mt-5">
          <EnveloppesCard fund={fund} />
          <AvantageFiscalCard fund={fund} />
          <ReferencementCard fund={fund} />
          <FeesCard fund={fund} />
          {provenance.length > 0 && (
            <Card className="px-6 py-5">
              <h3 className="text-label uppercase tracking-widest text-muted font-semibold">Sources des données</h3>
              <SourcesListe lignes={provenance} />
            </Card>
          )}
        </div>

      </div>
    </div>
  );
}
