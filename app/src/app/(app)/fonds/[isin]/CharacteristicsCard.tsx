import { productTypeLabel, capitalize, regionLabel, fmtEur, nf1, nf2 } from "@/lib/format";
import type { FundDetailHF } from "@/lib/types";
import { Card } from "@/components/ui/Card";
import { SpecGrid, SpecRow } from "./SpecGrid";

const STYLE_LABELS: Record<string, string> = {
  actif:      "Gestion active",
  passif:     "Gestion passive (index)",
  smart_beta: "Smart beta",
  alternatif: "Gestion alternative",
};

// Libellés FR de la classe d'actif large (colonne normalisée asset_class_broad).
// Évite les doublons de la colonne fine (ex. « diversifie » vs « multi-actifs »).
const ASSET_CLASS_LABELS: Record<string, string> = {
  action:            "Actions",
  actions:           "Actions",
  diversifie:        "Diversifié",
  "multi-actifs":    "Diversifié",
  obligation:        "Obligations",
  obligations:       "Obligations",
  monetaire:         "Monétaire",
  immobilier:        "Immobilier",
  alternatif:        "Alternatif",
  matieres_premieres:"Matières premières",
  private_equity:    "Private equity",
  "private equity":  "Private equity",
  euro_garanti:      "Fonds en euros",
  fonds_euros:       "Fonds en euros",
  livret:            "Livret",
  crypto:            "Crypto-actifs",
};

function assetClassLabel(broad: string | null, fine: string | null): string | null {
  const raw = broad ?? fine;
  if (!raw) return null;
  return ASSET_CLASS_LABELS[raw.toLowerCase()] ?? capitalize(raw);
}

// Profil d'allocation des fonds diversifiés (heuristique, colonne allocation_profile).
const ALLOCATION_PROFILE_LABELS: Record<string, string> = {
  prudent:   "Prudent",
  equilibre: "Équilibré",
  dynamique: "Dynamique",
  flexible:  "Flexible",
};

function allocationProfileLabel(p: string | null): string | null {
  if (!p) return null;
  return ALLOCATION_PROFILE_LABELS[p.toLowerCase()] ?? capitalize(p);
}

// Politique de distribution des revenus : capitalisation (réinvestis) vs
// distribution (versés). Structurant pour l'adéquation client (croissance vs revenus).
const DISTRIBUTION_LABELS: Record<string, string> = {
  capitalisation: "Capitalisation",
  distribution: "Distribution",
};
function distributionLabel(p: string | null): string | null {
  if (!p) return null;
  return DISTRIBUTION_LABELS[p.toLowerCase()] ?? capitalize(p);
}

function Row({ label, value }: { label: string; value: string | null }) {
  return <SpecRow label={label} value={value} />;
}

// Affiche une ligne booléenne même quand la valeur est "Non" (mais pas quand null/inconnu).
function BoolRow({ label, value, yes = "Oui", no = "Non" }: { label: string; value: boolean | null; yes?: string; no?: string }) {
  if (value == null) return null;
  return <SpecRow label={label} value={value ? yes : no} tone={value ? "default" : "muted"} />;
}

const LABEL_DISPLAY: Record<string, string> = {
  isr: "ISR",
  greenfin: "Greenfin",
  finansol: "Finansol",
  relance: "Label Relance",
  esg: "ESG",
  solidaire: "Solidaire",
  novethic: "Novethic",
  "towards-sustainability": "Towards Sustainability",
  "luxflag-esg": "LuxFLAG ESG",
  "luxflag-environment": "LuxFLAG Env.",
  "luxflag-climate-finance": "LuxFLAG Climat",
};

function LabelsRow({ labels }: { labels: string[] | null }) {
  const visible = labels?.filter(l => LABEL_DISPLAY[l.toLowerCase()]) ?? [];
  if (visible.length === 0) return null;
  return (
    <SpecRow
      label="Labels"
      wide
      value={
        <div className="flex flex-wrap gap-1 justify-end">
          {visible.map(l => (
            <span
              key={l}
              className="text-caption px-1.5 py-0.5 rounded border font-medium bg-ok-soft text-ok border-ok/20"
            >
              {LABEL_DISPLAY[l.toLowerCase()]}
            </span>
          ))}
        </div>
      }
    />
  );
}

// 🛑 Encours, création, ancienneté et note Morningstar n'y figurent PLUS : l'en-tête
// de la fiche les porte déjà, au premier écran, là où le CGP trie un fonds d'un
// coup d'œil (taille, historique, note à côté du SRI et du SFDR). Les répéter ici,
// quatre cents pixels plus bas, était un doublon (design.md, zéro redondance).
export function CharacteristicsCard({ fund }: { fund: FundDetailHF }) {
  const styleLabel = fund.management_style ? (STYLE_LABELS[fund.management_style] ?? capitalize(fund.management_style)) : null;
  // Métriques SCPI (investissement_scpi_metrics) : DVM et TOF sont des chiffres
  // ANNUELS — on suffixe l'année (de `period`, ex. « 2024-Q4 ») pour la transparence.
  const scpiYear = fund.scpi_period?.slice(0, 4) ?? null;
  const yearSuffix = scpiYear ? ` (${scpiYear})` : "";

  return (
    <Card className="px-6 py-5">
      <h3 className="text-label uppercase tracking-widest text-muted font-semibold mb-4">Caractéristiques</h3>
      <SpecGrid>
          <Row label="Type" value={productTypeLabel(fund.product_type)} />
          <Row label="Ticker" value={fund.tickers?.length ? fund.tickers.join(" · ") : null} />
          <Row label="Style" value={styleLabel} />
          <Row label="Classe d'actif" value={assetClassLabel(fund.asset_class_broad, fund.asset_class)} />
          <Row label="Profil d'allocation" value={allocationProfileLabel(fund.allocation_profile)} />
          <Row label="Catégorie" value={capitalize(fund.category_normalized)} />
          <Row label="Zone géographique" value={regionLabel(fund.region_normalized)} />
          <Row label="Devise" value={fund.currency} />
          <Row label="Domicile" value={fund.fund_domicile} />
          <Row label="Politique de revenus" value={distributionLabel(fund.distribution_policy)} />
          <Row label="Minimum d'investissement" value={fund.min_subscription_eur != null ? fmtEur(fund.min_subscription_eur) : null} />
          <Row label="Prix de part" value={fund.price_per_share != null ? fmtEur(fund.price_per_share) : null} />
          <Row label={`Taux de distribution${yearSuffix}`} value={fund.dvm != null ? `${nf2.format(fund.dvm)} %` : null} />
          <Row label={`Taux d'occupation${yearSuffix}`} value={fund.tof != null ? `${nf1.format(fund.tof)} %` : null} />
          {/* `hedged` ne vaut que true (le nom de la part le déclare) ou null :
              « Non couvert » ne s'affirme pas, cf. lib/couvertureChange. */}
          <BoolRow label="Couverture de change" value={fund.hedged} yes="Couvert" />
          <Row label="Gestionnaire" value={fund.gestionnaire ?? fund.management_company} />
          <BoolRow label="Conforme UCITS" value={fund.ucits_compliant} />
          <BoolRow label="Distribué en France" value={fund.distributor_france} />
          <LabelsRow labels={fund.labels} />
      </SpecGrid>
    </Card>
  );
}
