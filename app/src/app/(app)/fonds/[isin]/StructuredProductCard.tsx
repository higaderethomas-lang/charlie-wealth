import type { FundDetailHF } from "@/lib/types";
import { Card } from "@/components/ui/Card";
import { capitalize } from "@/lib/format";

// Produit structuré / fonds à formule — même schéma de neutralisation que le PE :
// partagé avec FundSheetClient pour décider l'affichage de la carte dédiée.
export function isStructured(productType: string | null | undefined): boolean {
  return !!productType && productType.toLowerCase() === "structuré";
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-caption uppercase tracking-wider text-muted font-semibold mb-1">{label}</div>
      <div className="text-body text-ink-2 font-medium">{value}</div>
    </div>
  );
}

function moisAnnee(d: string | null): string | null {
  if (!d) return null;
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return null;
  return capitalize(dt.toLocaleDateString("fr-FR", { month: "long", year: "numeric" }));
}

// Formule de protection du capital, lue en priorité sur la protection à l'échéance
// (garantie/protégé %), sinon sur la barrière désactivante (PDI, ex. −40 %).
function protectionLabel(s: NonNullable<FundDetailHF["structured"]>): string | null {
  if (s.protection_capital_pct != null) {
    const t = s.protection_type ?? (s.protection_capital_pct >= 100 ? "garanti à échéance" : "protégé");
    return `${s.protection_capital_pct} % (${t})`;
  }
  if (s.barriere_protection_pct != null) {
    return `Barrière −${s.barriere_protection_pct} %`;
  }
  return null;
}

// Affichage dédié aux produits structurés : expose les caractéristiques propres à
// ce type de support (émetteur, mécanisme, sous-jacent, barrières, coupon,
// protection du capital, échéance) — introuvables sur un OPCVM classique.
export function StructuredProductCard({ fund }: { fund: FundDetailHF }) {
  if (!isStructured(fund.product_type)) return null;
  const s = fund.structured;
  if (!s) return null;

  const echu = s.statut === "échu";
  const protection = protectionLabel(s);
  const echeance = moisAnnee(s.date_echeance);
  const sousJacent = s.sous_jacent
    ? s.sous_jacent + (s.sous_jacent_type ? ` · ${s.sous_jacent_type}` : "")
    : null;

  const facts: { label: string; value: string }[] = [];
  if (s.emetteur) facts.push({ label: "Émetteur / garant", value: s.emetteur });
  if (s.gestionnaire) facts.push({ label: "Gestionnaire", value: s.gestionnaire });
  if (sousJacent) facts.push({ label: "Sous-jacent", value: sousJacent });
  if (protection) facts.push({ label: "Protection du capital", value: protection });
  if (s.coupon_pct != null) facts.push({ label: "Coupon", value: `${s.coupon_pct} %/an` });
  if (s.barriere_rappel_pct != null) facts.push({ label: "Barrière de rappel", value: `${s.barriere_rappel_pct} %` });
  if (s.barriere_coupon_pct != null) facts.push({ label: "Barrière de coupon", value: `${s.barriere_coupon_pct} %` });
  if (s.frequence_observation) facts.push({ label: "Observation", value: capitalize(s.frequence_observation) ?? s.frequence_observation });
  if (echeance) facts.push({ label: "Échéance", value: echeance });
  if (s.duree_max_annees != null) facts.push({ label: "Durée maximale", value: `${s.duree_max_annees} ans` });

  return (
    <Card className="px-5 py-5 md:px-7 md:py-6 mt-5">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <h3 className="text-label uppercase tracking-widest text-muted font-semibold">
          Produit structuré{s.famille ? ` · ${s.famille}` : ""}
        </h3>
        {s.mecanisme && (
          <span className="text-caption px-2 py-0.5 rounded-full font-medium bg-accent-soft text-accent-ink border border-accent/20">
            {capitalize(s.mecanisme)}
          </span>
        )}
        <span
          className={
            echu
              ? "text-caption px-2 py-0.5 rounded-full font-medium bg-paper-2 text-muted border border-line"
              : "text-caption px-2 py-0.5 rounded-full font-medium bg-ok-soft text-ok border border-ok/20"
          }
        >
          {echu ? "Échu" : "En cours"}
        </span>
      </div>

      {facts.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mt-4">
          {facts.map((f) => (
            <Fact key={f.label} label={f.label} value={f.value} />
          ))}
        </div>
      )}

      <p className="text-caption text-muted-2 mt-5 leading-snug max-w-2xl">
        Capital à risque en cas de franchissement des barrières de protection. Les coupons et le rappel
        anticipé sont conditionnels au niveau du sous-jacent aux dates d&apos;observation. Consultez le
        DIC (PRIIPs) avant toute souscription
        {s.source_url ? (
          <>
            {" · "}
            <a href={s.source_url} target="_blank" rel="noopener noreferrer" className="underline hover:text-ink-2">
              document de référence
            </a>
          </>
        ) : null}
        .
      </p>
    </Card>
  );
}
