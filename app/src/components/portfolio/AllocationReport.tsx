"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { MorningstarBadge } from "@/components/ui/Badge";
import { X } from "@/components/ui/icons";
import { CLASS_COLORS, CLASS_COLOR_FALLBACK } from "@/lib/chartColors";
import { groupByPoche, officialLabels, type Poche } from "@/lib/allocationRationale";
import { sfdrShort } from "@/lib/sustainability";
import type { AllocationPresentation } from "@/lib/allocationRationale";
import type { AllocationLine } from "@/lib/optimizer";
import { ScrollX } from "@/components/ui/ScrollX";
import { estFondsEurosContrat } from "@/lib/fondsEurosContrat";

// Restitution détaillée d'une allocation — la synthèse (donut, métriques, jauge
// SRI) et la répartition par classe vivent désormais dans PortfolioSummary /
// AllocationClassBars. Ici ne restent que le tableau ligne à ligne, la
// distribution du risque et les mentions légales (repliées). Purement
// présentationnel : consomme buildPresentation(), aucun état ni fetch.

function fmtPct(n: number | null | undefined): string {
  return n == null ? "-" : `${n.toFixed(1).replace(".", ",")} %`;
}
const colorOf = (assetClass: string) => CLASS_COLORS[assetClass] ?? CLASS_COLOR_FALLBACK;

/**
 * Le tableau se lit POCHE PAR POCHE : une ligne d'en-tête par classe d'actifs
 * (pastille, libellé, poids de la poche), puis ses supports, dans l'ordre de la
 * répartition par classe. La colonne « Catégorie » a disparu avec ce
 * regroupement : elle redisait sur chaque ligne ce que l'en-tête de poche dit
 * une fois. Elle lisait déjà la taxonomie des graphes (`assetClass`) et non le
 * champ brut `category`, qui contredisait le camembert de la même page (le
 * Xtrackers Euro Stoxx 50 en « Multi-Actifs » à côté d'une pastille Actions) ;
 * `groupByPoche` garde cette règle, `category` ne sert qu'au repli.
 */
/** Saisie française ou anglaise, même nombre : « 23,8 » vaut « 23.8 ». */
const parseWeight = (raw: string): number => Number(raw.replace(",", "."));

/** Ce qu'on laisse taper : des chiffres et UN séparateur décimal, rien d'autre. */
const SAISIE_VALIDE = /^\d*[.,]?\d*$/;

/**
 * Poids éditable d'une ligne. Le champ garde SA PROPRE saisie (`draft`) tant
 * qu'il est en cours de frappe, et ne remonte au parent que ce qui est
 * exploitable.
 *
 * Sans ce tampon, un champ contrôlé directement sur `l.weight` renvoyait 0 à
 * chaque état intermédiaire de saisie — or `buildPresentation` écarte les
 * lignes à poids nul du tableau : la ligne en cours d'édition DISPARAISSAIT
 * sous les doigts, le champ était démonté, le focus perdu, et la saisie ne
 * pouvait plus être terminée. Trois gestes courants tombaient dedans :
 *  - vider la case pour retaper (chaîne vide → `Number("")` vaut 0) ;
 *  - commencer par « 0 » pour saisir « 0,5 » ;
 *  - taper la virgule décimale, séparateur français partout ailleurs dans
 *    l'app : un `input[type=number]` vide sa valeur sur une saisie invalide.
 *
 * D'où la règle : on ne propage pendant la frappe qu'un poids strictement
 * positif ; le zéro délibéré n'est transmis qu'à la sortie du champ, où il
 * vaut retrait assumé de la ligne.
 *
 * CE N'EST PAS UN `input[type=number]`. Deux raisons, et la première est celle
 * du troisième geste ci-dessus : un champ numérique refuse la virgule, alors que
 * tout le reste du produit l'écrit (charte §7). Le tampon rattrape la disparition
 * de la ligne, pas la frappe elle-même — « 23,8 » ne pourrait pas se taper. La
 * seconde est de forme : un champ numérique porterait le
 * gabarit d'un champ de formulaire pleine hauteur dans une cellule de tableau
 * dense, flanqué des deux flèches système. Ici, un cadre compact, l'unité
 * dedans, et les bornes tenues en JavaScript puisque `min`/`max` ne s'appliquent
 * plus.
 */
function WeightCell({
  isin,
  name,
  weight,
  onWeightChange,
}: {
  isin: string;
  name: string;
  weight: number;
  onWeightChange: (isin: string, weightPct: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-line-field bg-paper py-0.5 pl-2 pr-1.5 transition-colors focus-within:border-brown/50">
      <input
        type="text"
        inputMode="decimal"
        value={draft ?? String(weight).replace(".", ",")}
        aria-label={`Poids de ${name}`}
        title="Modifie ce poids et repondère les autres supports proportionnellement"
        onChange={(e) => {
          const raw = e.target.value;
          // Une frappe hors chiffres ne fait rien : le champ n'a plus la
          // validation native, et un « e » laissé passer donnerait un NaN.
          if (raw !== "" && !SAISIE_VALIDE.test(raw)) return;
          setDraft(raw);
          const n = parseWeight(raw);
          if (raw !== "" && Number.isFinite(n) && n > 0) onWeightChange(isin, Math.min(100, n));
        }}
        onBlur={() => {
          const n = parseWeight(draft ?? "");
          // Sortie du champ : c'est ici, et seulement ici, qu'un zéro assumé
          // (ou une case laissée vide) est validé. Le tampon est ensuite rendu
          // à la valeur réelle, qu'une repondération ait eu lieu ou non.
          if (draft !== null && draft !== "" && Number.isFinite(n)) {
            onWeightChange(isin, Math.min(100, Math.max(0, n)));
          }
          setDraft(null);
        }}
        className="w-10 bg-transparent text-meta text-right tabular-nums text-ink outline-none"
      />
      <span className="text-meta text-muted">%</span>
    </span>
  );
}

/**
 * Ordre des poches, figé pendant qu'un poids est en cours de saisie. Modifier un
 * poids recalcule la répartition, et deux poches peuvent échanger leur rang :
 * la ligne qu'on édite changerait de place sous les doigts et perdrait le
 * focus. L'ordre est relevé à l'entrée dans le tableau et relâché à sa sortie.
 */
function selonOrdre(poches: Poche<AllocationLine>[], ordre: string[] | null) {
  if (!ordre) return poches;
  const rang = new Map(ordre.map((k, i) => [k, i]));
  const r = (k: string) => rang.get(k) ?? Number.MAX_SAFE_INTEGER;
  return [...poches].sort((a, b) => r(a.key) - r(b.key));
}

export function AllocationReport({
  presentation,
  onRemoveLine,
  onWeightChange,
}: {
  presentation: AllocationPresentation;
  /** Si fourni : bouton « retirer ce fonds » sur chaque ligne du tableau. */
  onRemoveLine?: (isin: string) => void;
  /**
   * Si fourni : le poids devient un champ éditable au lieu d'un texte figé.
   * La saisie fixe un pourcentage ABSOLU (`pinWeight`) — contrairement aux
   * curseurs du plan de Markowitz, dont la valeur n'est que proportionnelle :
   * un champ qui se réaffiche différent de ce qui vient d'être tapé empêche
   * de saisir un nombre à deux chiffres. Les AUTRES lignes, elles, sont
   * repondérées entre elles au prorata du reste (100 − valeur saisie).
   */
  onWeightChange?: (isin: string, weightPct: number) => void;
}) {
  const p = presentation;
  const [ordreFige, setOrdreFige] = useState<string[] | null>(null);
  const poches = selonOrdre(groupByPoche(p.table, p.classBreakdown), ordreFige);
  // Colonnes de la ligne de poche après « Poids » : SRI, SFDR, Notation, Frais,
  // et la croix de retrait quand elle existe.
  const apresPoids = onRemoveLine ? 5 : 4;

  return (
    <div className="space-y-5" data-testid="allocation-report">
      {/* Tableau détaillé */}
      {/* Le titre reste hors de la zone qui défile : il nomme le tableau, il ne
          se déplace pas avec ses colonnes. */}
      <Card className="px-5 py-5">
        <h3 className="text-title text-ink font-semibold mb-3">Détail des supports</h3>
        <ScrollX>
        <table className="w-full text-meta">
          <thead>
            <tr className="text-muted border-b border-line-soft">
              <th className="text-left font-medium py-1.5 pr-2">Fonds</th>
              <th className="text-left font-medium py-1.5 pr-2">ISIN</th>
              <th className="text-right font-medium py-1.5 pr-2">Poids</th>
              <th className="text-center font-medium py-1.5 pr-2">SRI</th>
              <th className="text-center font-medium py-1.5 pr-2">SFDR</th>
              <th className="text-center font-medium py-1.5 pr-2">Notation</th>
              <th className="text-right font-medium py-1.5">Frais</th>
              {onRemoveLine && <th className="py-1.5" aria-label="Retirer" />}
            </tr>
          </thead>
          <tbody
            onFocus={() => setOrdreFige((o) => o ?? poches.map((x) => x.key))}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOrdreFige(null);
            }}
          >
            {poches.map((poche) => (
              <Fragment key={poche.key}>
                <tr className="border-b border-line-soft/60">
                  <th scope="rowgroup" colSpan={2} className="pt-4 pb-2 pr-2 text-left font-medium text-ink">
                    <span className="flex items-center gap-2">
                      <span
                        className="w-2 h-2 rounded-sm shrink-0"
                        style={{ backgroundColor: colorOf(poche.lines[0]?.assetClass ?? "") }}
                      />
                      {poche.label}
                    </span>
                  </th>
                  <td className="pt-4 pb-2 pr-2 text-right text-ink font-semibold tabular-nums">{fmtPct(poche.weight)}</td>
                  <td colSpan={apresPoids} />
                </tr>
                {poche.lines.map((l) => (
                <tr key={l.isin} className="border-b border-line-soft/60">
                  {/* Décalé de la largeur de la pastille : le nom s'aligne sur
                      le libellé de sa poche, la hiérarchie se lit sans filet. */}
                  <td className="py-2 pl-4 pr-2">
                    <span className="flex items-center gap-2 min-w-0">
                      {estFondsEurosContrat(l.isin) ? (
                        // Fonds euros du contrat, d'après ses conditions : pas de fiche fonds.
                        <span className="text-ink-2 truncate">{l.name}</span>
                      ) : (
                        <Link
                          href={`/fonds/${l.isin}`}
                          className="text-ink-2 hover:text-ink hover:underline underline-offset-2 transition-colors truncate"
                          title={`Voir la fiche de ${l.name}`}
                        >
                          {l.name}
                        </Link>
                      )}
                      {l.exclusionsUnverified && (
                        <span
                          className="text-warn shrink-0"
                          title="Exclusions demandées non vérifiables sur les données de ce support"
                        >
                          *
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="py-2 pr-2 font-mono text-label text-muted">{estFondsEurosContrat(l.isin) ? "-" : l.isin}</td>
                  <td className="py-2 pr-2 text-right text-ink font-semibold tabular-nums">
                    {onWeightChange ? (
                      <WeightCell
                        key={l.isin}
                        isin={l.isin}
                        name={l.name}
                        weight={l.weight}
                        onWeightChange={onWeightChange}
                      />
                    ) : (
                      fmtPct(l.weight)
                    )}
                  </td>
                  <td className="py-2 pr-2 text-center text-ink-2">{l.sri ?? "-"}</td>
                  <td className="py-2 pr-2 text-center text-ink-2">
                    {sfdrShort(l.sfdr)}
                    {/* Label officiel (ISR/Greenfin/Finansol) : référentiel INDÉPENDANT de
                        l'article SFDR — un fonds peut porter l'un sans l'autre. Sans ce
                        badge, un support retenu sous « Labellisé » n'affichait que son
                        SFDR (parfois Art. 6, sans lien avec pourquoi il a été choisi). */}
                    {officialLabels(l).map((label) => (
                      <span key={label} className="block text-caption text-muted">{label}</span>
                    ))}
                  </td>
                  <td className="py-2 pr-2 text-center whitespace-nowrap">{l.rating ? <MorningstarBadge rating={l.rating} /> : <span className="text-ink-2">-</span>}</td>
                  <td className="py-2 text-right text-ink-2 tabular-nums">{l.ter == null ? "-" : `${(l.ter * 100).toFixed(2).replace(".", ",")} %`}</td>
                  {onRemoveLine && (
                    <td className="py-2 pl-2 text-right">
                      <button
                        onClick={() => onRemoveLine(l.isin)}
                        aria-label={`Retirer ${l.name} du portefeuille`}
                        title="Retirer ce fonds et réoptimiser"
                        className="text-muted hover:text-danger transition-colors align-middle"
                      >
                        <X size={13} />
                      </button>
                    </td>
                  )}
                </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
        </ScrollX>
        {p.table.some((l) => l.exclusionsUnverified) && (
          <p className="text-caption text-muted mt-3 leading-snug">
            * Exclusions demandées par le client non vérifiables sur les données publiées de ce
            support : à contrôler dans le DIC avant souscription.
          </p>
        )}
      </Card>

      {/* Mentions légales — repliées : présentes mais hors du chemin visuel. */}
      <details className="group px-5 py-3 bg-paper-2 rounded-xl border border-line-soft">
        <summary className="text-label text-muted font-medium cursor-pointer select-none marker:content-['']">
          Mentions &amp; avertissements
          <span className="ml-1 text-muted-2 group-open:hidden">＋</span>
          <span className="ml-1 text-muted-2 hidden group-open:inline">−</span>
        </summary>
        <ul className="space-y-1 mt-2">
          {p.disclaimers.map((d, i) => (
            <li key={i} className="text-label text-muted leading-snug">• {d}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}
