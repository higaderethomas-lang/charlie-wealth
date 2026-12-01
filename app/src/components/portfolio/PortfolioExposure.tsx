"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Card } from "@/components/ui/Card";
import { donutSegments } from "@/lib/pdf/chartMath";
import { OTHER_LABEL, type Expo, type ExpoRow } from "@/lib/lookthrough";
import { aggregateExposure } from "@/lib/presentationExtras";
import { CHART_EXPOSURE_SERIES, CHART_EXPOSURE_OTHER } from "@/lib/chartColors";

// Répartitions géographique et sectorielle du portefeuille, par transparence
// des fonds (look-through), PONDÉRÉES PAR LES POIDS COURANTS — y compris les
// poids simulés que le conseiller ajuste dans le bloc risque/rendement juste
// au-dessus : les compositions par fonds sont chargées une fois (elles ne
// dépendent que des ISIN), l'agrégation est recalculée à chaque changement de
// poids, les camemberts suivent donc les curseurs en direct.

// Anneaux : source unique dans chartColors, à côté de CLASS_COLORS avec qui ils
// partagent l'écran (voir le commentaire là-bas).
const SLICE_COLORS = CHART_EXPOSURE_SERIES;

// « Autres » n'est pas une zone mais un reliquat : gris neutre, hors palette,
// sinon il se lit comme une catégorie de plus.
const sliceColor = (e: Expo, i: number) =>
  e.label === OTHER_LABEL ? CHART_EXPOSURE_OTHER : SLICE_COLORS[i % SLICE_COLORS.length];

const fmtPct = (w: number) =>
  `${w.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;

// Part minimale du portefeuille qu'une ventilation doit couvrir pour être
// affichée : sous ce seuil, le camembert ne représente qu'une minorité de
// l'encours (fonds euros, immobilier, non coté, structurés, non ventilables par
// transparence) et donnerait une image trompeuse.
//
// 🛑 C'EST CE SEUIL, ET RIEN D'AUTRE, QUI RÉPOND AU MANQUE DE DONNÉE. Pas de part
// « Non ventilé » pour fermer l'anneau (règle produit) :
// design.md §7 tranche « ne jamais exposer la complétude/couverture des données
// en UI (décision ferme) : on enrichit ou on masque côté backend », et une part
// nommée d'après ce qui manque EST une exposition de couverture, si juste soit
// son arithmétique. La règle qui tient est donc binaire, et elle se lit en deux
// temps : au-dessus du seuil on renormalise sur ce qu'on connaît et l'anneau
// somme à 100 % ; en dessous on ne trace pas. Jamais un anneau accompagné d'un
// ratio, d'une part grise ou d'un avertissement.
const COVERAGE_MIN_PCT = 50;

// Ce qui remplace un anneau masqué. Une ligne, à la place du graphe, du même
// ordre que « Ces conditions ne sont pas encore sourcées » de la fiche contrat.
//
// Elle ne dit PAS combien manque : ce serait la couverture que la charte refuse.
// Elle ne disparaît pas non plus en silence, sans quoi le conseiller croit que
// l'écran n'a jamais porté cette répartition et ne saura pas qu'elle existe
// ailleurs. Elle dit ce qu'on ne montre pas, et pourquoi, en une phrase.
function ExposureMasquee({ title }: { title: string }) {
  return (
    <div className="flex-1 min-w-[250px] max-w-md">
      <h3 className="text-title font-semibold text-ink mb-3">{title}</h3>
      <p className="text-meta text-muted">
        La composition des supports n&apos;est pas encore assez sourcée pour la tracer.
      </p>
    </div>
  );
}

/** Camembert (anneau) + légende d'une exposition agrégée (poids en %). */
function ExposureDonut({ title, expo }: { title: string; expo: Expo[] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (expo.length === 0) return null;
  const size = 148;
  const r = size / 2;
  const segs = donutSegments(expo.map((e) => e.weight), { cx: r, cy: r, rOuter: r, rInner: r * 0.62, gap: 2 });
  const active = hover != null ? expo[hover] : null;
  return (
    <div className="flex-1 min-w-[250px] max-w-md">
      <h3 className="text-title font-semibold text-ink mb-3">{title}</h3>
      <div className="flex items-center gap-5">
        <div className="relative shrink-0" style={{ width: size, height: size }}>
          <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label={title}>
            {segs.map((s, i) => (
              <path
                key={i}
                d={s.d}
                fill={sliceColor(expo[i], i)}
                opacity={hover == null || hover === i ? 1 : 0.35}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              >
                <title>{`${expo[i].label} : ${fmtPct(expo[i].weight)}`}</title>
              </path>
            ))}
          </svg>
          {active && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-6">
              <span className="text-label font-semibold text-ink tabular-nums">{fmtPct(active.weight)}</span>
              <span className="text-caption text-muted leading-tight">{active.label}</span>
            </div>
          )}
        </div>
        <ul className="flex-1 min-w-0 space-y-1.5">
          {expo.map((e, i) => (
            <li
              key={e.label}
              className="flex items-baseline gap-2 text-caption"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
            >
              <span
                className="w-2.5 h-2.5 rounded-sm shrink-0 self-center"
                style={{ background: sliceColor(e, i) }}
              />
              <span className="text-ink-2 truncate">{e.label}</span>
              <span className="text-muted tabular-nums ml-auto pl-2 shrink-0">{fmtPct(e.weight)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function PortfolioExposure({ lines }: { lines: { isin: string; weight: number }[] }) {
  const [rows, setRows] = useState<{ geo: ExpoRow[]; sectors: ExpoRow[] } | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  // Les compositions ne dépendent que de l'ENSEMBLE des fonds : pas de re-fetch
  // quand seuls les poids bougent (curseurs de simulation).
  const isinsKey = useMemo(
    () => Array.from(new Set(lines.map((l) => l.isin))).sort().join(","),
    [lines],
  );

  // Même garde de montage que CabinetForm : en mode strict React (dev), le
  // composant est monté/démonté/remonté — sans remise à true, la réponse du
  // fetch serait ignorée pour toujours.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (!isinsKey) return;
    setStatus("loading");
    try {
      fetch(`/api/portfolio/exposure?isins=${encodeURIComponent(isinsKey)}`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error("http"))))
        .then((j: { geo?: ExpoRow[]; sectors?: ExpoRow[] }) => {
          if (!mountedRef.current) return;
          setRows({ geo: j.geo ?? [], sectors: j.sectors ?? [] });
          setStatus("ready");
        })
        .catch(() => { if (mountedRef.current) setStatus("error"); });
    } catch {
      setStatus("error");
    }
  }, [isinsKey]);

  // Agrégation pondérée par les poids courants, recalculée à chaque ajustement
  // des poids simulés (même brique que les exports PDF / PowerPoint).
  const { geo, sectors } = useMemo(
    () => (rows ? aggregateExposure(rows, lines) : { geo: [], sectors: [] }),
    [rows, lines],
  );

  // Part du portefeuille RÉELLEMENT ventilée : weightedExposure renormalise
  // toujours ses parts à 100 % des fonds contributeurs, ce qui masquerait qu'un
  // camembert ne couvre qu'une minorité de l'encours. On mesure donc la
  // couverture sur les lignes BRUTES : poids portefeuille des fonds dont la
  // ventilation est réellement renseignée (un fonds dont les parts somment à ~0
  // — géo vide d'un obligataire — ne compte quasiment pas). Sous le seuil, le
  // camembert n'est pas représentatif : on ne l'affiche pas.
  const coveredWeight = (expoRows: ExpoRow[]) => {
    const ventilated = new Map<string, number>();
    for (const r of expoRows) {
      if (!Number.isFinite(r.weight)) continue;
      ventilated.set(r.isin, (ventilated.get(r.isin) ?? 0) + r.weight);
    }
    return lines.reduce((s, l) => s + l.weight * Math.min(1, ventilated.get(l.isin) ?? 0), 0);
  };
  const showGeo = geo.length > 0 && coveredWeight(rows?.geo ?? []) >= COVERAGE_MIN_PCT;
  const showSectors = sectors.length > 0 && coveredWeight(rows?.sectors ?? []) >= COVERAGE_MIN_PCT;

  // Rien d'exploitable (fonds hors base, erreur réseau, aucune des deux
  // ventilations représentative) → la carte entière disparaît.
  //
  // La phrase de remplacement ne vaut que pour un anneau masqué À CÔTÉ d'un
  // anneau tracé : elle dit alors que la seconde répartition existe et qu'on a
  // choisi de ne pas la dessiner. Deux phrases seules dans une carte, en
  // revanche, deviendraient l'encadré que la règle produit exclut aussi du graphe
  // de VL comparées : « un encadré qui ne dit au conseiller qu'une chose, ce que
  // nous n'avons pas ».
  if (status === "error") return null;
  if (status === "ready" && !showGeo && !showSectors) return null;

  return (
    <Card className="px-5 py-5">
      {status === "loading" ? (
        <p className="text-meta text-muted-2">Chargement des compositions…</p>
      ) : (
        <div className="flex flex-wrap gap-x-12 gap-y-6">
          {showGeo ? (
            <ExposureDonut title="Répartition géographique" expo={geo} />
          ) : (
            <ExposureMasquee title="Répartition géographique" />
          )}
          {showSectors ? (
            <ExposureDonut title="Répartition sectorielle" expo={sectors} />
          ) : (
            <ExposureMasquee title="Répartition sectorielle" />
          )}
        </div>
      )}
    </Card>
  );
}
