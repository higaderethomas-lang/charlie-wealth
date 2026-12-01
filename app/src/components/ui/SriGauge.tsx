
/**
 * Jauge SRI 1-7 segmentée — primitive partagée (fiche DICI + portefeuille).
 * Le niveau atteint est rempli (vert → ambre → brique) ; les crans au-delà
 * restent en filet neutre. `sri` peut être fractionnaire (SRI moyen pondéré) :
 * le curseur pointe le cran arrondi.
 *
 * Variantes :
 *  - défaut : crans épais + numéros dessous
 *  - compact : crans fins, sans numéros (bandeau de synthèse)
 */
const colorFor = (level: number) =>
  level <= 2 ? "var(--color-ok)" : level <= 4 ? "var(--color-warn)" : "var(--color-danger)";

export function SriGauge({ sri, compact = false }: { sri: number; compact?: boolean }) {
  const rounded = Math.max(1, Math.min(7, Math.round(sri)));
  return (
    <div>
      <div className={compact ? "flex gap-1" : "flex gap-1.5"}>
        {Array.from({ length: 7 }, (_, i) => {
          const level = i + 1;
          const filled = level <= rounded;
          const active = level === rounded;
          return (
            <div key={i} className="flex-1">
              <div
                className={`${compact ? "h-1.5" : "h-2.5"} rounded-full transition-all ${
                  active && !compact ? "ring-2 ring-ink/15" : ""
                }`}
                style={{ backgroundColor: filled ? colorFor(level) : "var(--color-line)" }}
              />
              {!compact && (
                <p
                  className={`mt-1 text-center text-caption font-mono ${
                    active ? "text-ink font-bold" : "text-muted-2"
                  }`}
                >
                  {level}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
