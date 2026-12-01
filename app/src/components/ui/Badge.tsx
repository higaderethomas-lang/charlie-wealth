
// SFDR Article badge
export function SfdrBadge({ article }: { article: number | null | undefined }) {
  if (!article) return null;
  const cfg: Record<number, { label: string; cls: string }> = {
    6: { label: "Art. 6", cls: "bg-paper-2 text-ink-2" },
    8: { label: "Art. 8", cls: "bg-ok-soft text-ok" },
    9: { label: "Art. 9", cls: "bg-ok-soft text-ok font-semibold" },
  };
  const c = cfg[article] ?? { label: `Art. ${article}`, cls: "bg-paper-2 text-ink-2" };
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-meta font-medium ${c.cls}`}
      style={{ fontFamily: "var(--font-mono)" }}
    >
      {c.label}
    </span>
  );
}

// SRI badge (1-7)
// Même échelle que SriGauge (1-2 ok · 3-4 warn · 5-7 danger). Le palier moyen
// ne porte pas l'accent : l'accent étant vert, c'est le MÊME vert que le risque
// faible — un 4/7 se lirait aussi rassurant qu'un 2/7, à l'inverse de la
// jauge qui peint le même niveau en ambre sur la fiche.
export function SriBadge({ sri }: { sri: number | null | undefined }) {
  if (!sri) return null;
  const isHigh = sri >= 5;
  const isMed  = sri >= 3;
  const cls = isHigh
    ? "bg-danger-soft text-danger"
    : isMed
    ? "bg-warn-soft text-warn"
    : "bg-ok-soft text-ok";
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-meta font-medium ${cls}`}
      style={{ fontFamily: "var(--font-mono)" }}
    >
      {sri}/7
    </span>
  );
}

// Morningstar stars
export function MorningstarBadge({ rating }: { rating: number | null | undefined }) {
  if (!rating) return null;
  return (
    <span className="text-warn text-meta" title={`Morningstar ${rating}/5`} role="img" aria-label={`Note Morningstar ${rating} sur 5`}>
      {"★".repeat(rating)}{"☆".repeat(5 - rating)}
    </span>
  );
}
