import { Card } from "@/components/ui/Card";
import { shortName } from "@/components/portfolio/PortfolioStudioContext";
import { ScrollX } from "@/components/ui/ScrollX";

// ─── Matrice de corrélation des lignes retenues ───────────────────────────────

// Les fonds se calculent (l'opacité suit la force de la corrélation), les textes
// viennent des tokens, jamais d'hexa, pour deux raisons de contraste :
//
//   - un gris `#B9B7B2` sur du papier mesure 2,2:1 pour une cellule sans
//     valeur ; `muted-2` est réglé à la source pour passer.
//   - un texte blanc au-delà de 0,6 de corrélation ne passe pas : ces fonds ne
//     descendent jamais assez (à pleine force, la teinte reste posée à 65 %
//     d'opacité sur du papier, donc claire). Mesuré au canvas (seule méthode
//     fiable, cf. charte) : 1,73:1 dans le pire cas. Une teinte d'encre unique
//     sur toute l'échelle donne 7,42:1 au pire.
function corrStyle(c: number | null): React.CSSProperties {
  if (c == null) return { background: "transparent", color: "var(--color-muted-2)" };
  const x = Math.max(-1, Math.min(1, c));
  // Corrélation positive (redondance à surveiller) : ambre sobre, famille de
  // `warn` (hue 65).
  // Corrélation négative (diversification) : la famille du vert accent (hue 168).
  if (x >= 0) return { background: `oklch(0.62 ${0.15 * x} 65 / ${0.10 + 0.55 * x})`, color: "var(--color-ink)" };
  const a = -x;
  return { background: `oklch(0.70 ${0.13 * a} 168 / ${0.10 + 0.45 * a})`, color: "var(--color-ink)" };
}

// Diversification : le CGP veut savoir « est-ce bien réparti ? » et « y a-t-il
// des doublons ? », pas lire une matrice de coefficients. On traduit la
// corrélation en verdict clair + signalement des paires quasi-identiques
// (redondance), la matrice complète restant accessible (repliée). Bloc PARTAGÉ
// entre les parcours « construire » et « analyser » (rendu identique).
//
// ⚠️ Ces coefficients sont les corrélations MESURÉES sur l'historique commun.
// L'optimiseur n'optimise pas dessus : il les rétrécit
// vers les priors de classe (lib/estimators.shrinkCorrelation) parce qu'un
// Pearson sur 3 ans hebdo est bruité. La volatilité affichée ailleurs vient
// donc de corrélations PLUS ÉLEVÉES que celles de cette carte — les deux
// chiffres sont justes, mais ne se reconstituent pas l'un l'autre.
//
// Mesuré sur quatre assureurs : corrélation moyenne brute de 0,047 à 0,269,
// donc verdict « Bien diversifié » dans les QUATRE cas. Un seuil à 0,3 sur des
// corrélations sous-estimées ne discrimine plus rien. Les seuils sont un choix
// produit, laissé ouvert : ne pas les retoucher sans arbitrage.
export function CorrelationCard({
  names,
  matrix,
  robustAverage,
}: {
  names: string[];
  matrix: (number | null)[][];
  /**
   * Corrélation moyenne APRÈS shrinkage, quand l'appelant l'a (parcours
   * « construire », où l'optimiseur la calcule). C'est elle qui porte le verdict
   * et le chiffre affiché : elle explique la volatilité annoncée, ce que la
   * moyenne mesurée ne fait plus. Absente (parcours « analyser ») → on retombe
   * sur la mesurée, comportement d'origine.
   */
  robustAverage?: number | null;
}) {
  if (names.length < 2) return null;

  let sum = 0;
  let count = 0;
  const redundant: { a: string; b: string; c: number }[] = [];
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const c = matrix[i]?.[j];
      if (c == null) continue;
      sum += c;
      count += 1;
      if (c >= 0.8) redundant.push({ a: names[i], b: names[j], c });
    }
  }
  const mesuree = count > 0 ? sum / count : null;
  // Le verdict se lit sur la corrélation RETENUE par le moteur, pas sur le
  // Pearson brut. Mesuré sur quatre assureurs : le brut donne
  // « Bien diversifié » QUATRE fois sur quatre (0,047 à 0,269) ; le robuste
  // départage (0,213 à 0,392) et fait passer Generali Vie et Suravenir en
  // « Correcte ». Les seuils 0,3 / 0,6 ne bougent pas : ce sont des repères
  // financiers lisibles, c'est l'estimation qui était biaisée, pas l'échelle.
  const avg = robustAverage ?? mesuree;
  const verdict =
    avg == null
      ? { label: "-", tone: "text-muted" }
      : avg < 0.3
        ? { label: "Bien diversifié", tone: "text-ok" }
        : avg <= 0.6
          ? { label: "Correcte", tone: "text-warn" }
          : { label: "Concentration élevée", tone: "text-danger" };

  return (
    <Card className="px-5 py-5">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h2 className="text-title text-ink font-semibold">Diversification</h2>
        <div className="flex items-baseline gap-2">
          {avg != null && (
            <span className="text-caption text-muted tabular-nums">Corrélation moyenne {avg.toFixed(2).replace(".", ",")}</span>
          )}
          <span className={`text-meta font-semibold ${verdict.tone}`}>{verdict.label}</span>
        </div>
      </div>

      {redundant.length > 0 ? (
        <ul className="space-y-2">
          {redundant.map((p, i) => (
            <li
              key={i}
              className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-warn-soft/50 px-3 py-2 text-meta"
            >
              <span className="font-medium text-ink">{shortName(p.a, 26)}</span>
              <span className="text-muted-2">↔</span>
              <span className="font-medium text-ink">{shortName(p.b, 26)}</span>
              <span className="ml-auto text-warn font-semibold tabular-nums">{p.c.toFixed(2).replace(".", ",")}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-meta text-muted-2">Aucune redondance marquée entre les supports.</p>
      )}

      <details className="group mt-3 border-t border-line-soft pt-3">
        <summary className="text-label text-muted font-medium cursor-pointer select-none marker:content-['']">
          Voir la matrice détaillée
          <span className="ml-1 text-muted-2 group-open:hidden">＋</span>
          <span className="ml-1 text-muted-2 hidden group-open:inline">−</span>
        </summary>
        {/* Aucune note de méthode sous la matrice (règle produit), pour expliquer
            pourquoi la moyenne du haut (prudente, celle qui porte le verdict) diffère
            des cases ci-dessous (les mesures brutes) : ce serait un paragraphe explicatif
            sous un tableau déjà replié, que le principe 2 interdit. Si l'écart devient un
            problème, il se règle par le CHIFFRE affiché, pas par un texte qui le commente. */}
        <ScrollX className="mt-3">
          <table className="border-collapse text-caption tabular-nums">
            <thead>
              <tr>
                <th className="p-1.5" />
                {names.map((n, i) => (
                  <th key={i} className="p-1.5 text-muted font-normal text-left whitespace-nowrap" title={n}>
                    {shortName(n, 14)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {names.map((n, ri) => (
                <tr key={ri}>
                  <td className="p-1.5 text-ink-2 whitespace-nowrap pr-3" title={n}>{shortName(n)}</td>
                  {matrix[ri]?.map((c, ci) => (
                    <td key={ci} className="p-1.5 text-center rounded w-12" style={corrStyle(c)}>
                      {c == null ? "-" : c.toFixed(2).replace(".", ",")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
      </details>
    </Card>
  );
}
