import { pct, fmtSharpe } from "@/lib/format";
import type { FundDetailHF } from "@/lib/types";
import { Card } from "@/components/ui/Card";
import { SpecGrid, SpecRow } from "./SpecGrid";

function SriScale({ value }: { value: number }) {
  return (
    <div className="flex items-center gap-1 mt-1">
      {[1, 2, 3, 4, 5, 6, 7].map(n => (
        <div
          key={n}
          className={`flex-1 h-2 rounded-sm transition-all ${
            n <= value
              ? n <= 2 ? "bg-ok" : n <= 4 ? "bg-warn/60" : "bg-warn"
              : "bg-paper-3"
          }`}
        />
      ))}
      <span className="ml-2 text-label font-mono text-ink-2">{value}/7</span>
    </div>
  );
}

export function RisqueCard({ fund }: { fund: FundDetailHF }) {
  const sri = fund.risk_score ?? fund.srri;
  // Même garde que le bandeau KPI : une ancienneté inconnue n'invalide rien. La
  // compter pour 0 an masquait la volatilité et le Sharpe à 3 ans de fonds qui
  // les portent, alors que le tableau de résultats les affiche.
  const tr = fund.track_record_years;
  const has3yData = tr == null || tr >= 3 - 0.25;
  // Volatilité 1A et Sharpe 1A sont dans le bandeau KPI en haut de fiche, avec
  // la même valeur : les répéter ici, c'est le principe 4 de design.md (« jamais
  // deux indicateurs qui disent la même chose »). La carte ne garde que ce que
  // le bandeau ne porte pas — le SRI, la perte maximale, et les millésimes 3 ans.
  const hasData =
    sri != null ||
    fund.max_drawdown_1y != null ||
    (has3yData && (fund.volatility_3y != null || fund.max_drawdown_3y != null || fund.sharpe_3y != null));

  // Rien à ajouter au bandeau : la carte disparaît, elle n'annonce pas une
  // absence. Écrire « Données de risque non disponibles » sous un bandeau qui
  // affiche « VOLATILITÉ 1A 45,0 % » fait se contredire la page — c'est le cas
  // d'un fonds sans SRI ni perte maximale, comme une action individuelle.
  if (!hasData) return null;

  return (
    <Card className="px-6 py-5">
      <h3 className="text-label uppercase tracking-widest text-muted font-semibold mb-4">Risque</h3>

      {sri != null && (
        <div className="mb-4">
          <p className="text-label text-muted mb-1">SRI</p>
          <SriScale value={sri} />
        </div>
      )}

      <SpecGrid>
        {fund.max_drawdown_1y != null && (
          <SpecRow label="Perte max. 1A" value={pct(fund.max_drawdown_1y)} mono tone="warn" />
        )}
        {fund.volatility_3y != null && has3yData && (
          <SpecRow label="Volatilité 3A" value={pct(fund.volatility_3y)} mono />
        )}
        {fund.max_drawdown_3y != null && has3yData && (
          <SpecRow label="Perte max. 3A" value={pct(fund.max_drawdown_3y)} mono tone="warn" />
        )}
        {fund.sharpe_3y != null && has3yData && (
          <SpecRow label="Sharpe 3A" value={fmtSharpe(fund.sharpe_3y)} mono />
        )}
      </SpecGrid>
    </Card>
  );
}
