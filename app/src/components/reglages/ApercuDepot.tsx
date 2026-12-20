"use client";

import { useState } from "react";
import { Btn } from "@/components/ui/Btn";
import { Select } from "@/components/ui/Select";
import { ScrollX } from "@/components/ui/ScrollX";
import {
  CHAMPS_CIBLES,
  definitionChamp,
  type ChampCible,
  type Correspondance,
  type LigneCorrespondance,
  type OrigineCorrespondance,
  type SourceUnite,
} from "@/lib/depot/correspondance";
import type { AlerteUnite, Ecart, FondsConverti } from "@/lib/depot/conversion";
import { dt, feeFracToPct, fmtAum, fmtEur, fmtFees, fmtSharpe, nf, pct } from "@/lib/format";

/** Réponse de POST /api/reglages/depot. */
export type ReponseDepot = {
  jeton: string;
  origine: OrigineCorrespondance;
  /** Format lu sans IA, d'après les noms de colonnes : à vérifier. */
  note?: string | null;
  correspondance: Correspondance;
  colonnesIgnorees: string[];
  exemples: FondsConverti[];
  /** absents : fonds de la base que ce fichier ne cite pas (hors démonstration). */
  bilan: { lus: number; nouveaux: number; dejaEnBase: number; absents?: number; ecartes: Record<string, number> };
  alertes: AlerteUnite[];
  entetes: string[];
  dateDonnees: string | null;
};

export type ResultatDepot = { ajoutes: number; misAJour: number; retires?: number; ucGammeIntrouvables?: number };

/** Lignes du fichier écartées, par motif. `valeur_hors_bornes` vise une case, pas une ligne. */
const MOTIFS: Record<Exclude<Ecart["motif"], "valeur_hors_bornes">, string> = {
  isin_absent: "sans ISIN",
  isin_invalide: "ISIN invalide",
  nom_absent: "sans nom",
  doublon: "en double",
  hors_perimetre: "hors périmètre",
};

/** « 4 fonds lus » mais « 1 fonds lu » : accord sur le nombre, 0 et 1 au singulier. */
function accord(n: number, singulier: string, pluriel: string): string {
  return `${nf.format(n)} ${n > 1 ? pluriel : singulier}`;
}

/** Nature par défaut d'une colonne ajoutée à la main pour `champ`. */
export function sourceParDefaut(champ: ChampCible): SourceUnite {
  const def = definitionChamp(champ);
  if (def.type === "nombre") return def.unite ? "pourcent" : "nombre";
  return def.type;
}

export function phraseResultat({ ajoutes, misAJour, retires = 0, ucGammeIntrouvables = 0 }: ResultatDepot): string {
  const fonds = `${accord(ajoutes, "fonds ajouté", "fonds ajoutés")}, ${nf.format(misAJour)} mis à jour${
    retires > 0 ? `, ${accord(retires, "retiré", "retirés")}` : ""
  }.`;
  if (ucGammeIntrouvables === 0) return fonds;
  return `${fonds} ${nf.format(ucGammeIntrouvables)} UC de vos listes d'assureur ${
    ucGammeIntrouvables > 1 ? "ne sont pas" : "n'est pas"
  } dans ce fichier.`;
}

function valeurExemple(ligne: LigneCorrespondance, v: FondsConverti[keyof FondsConverti] | undefined): string {
  if (v == null || v === "") return "-";
  const def = definitionChamp(ligne.champ);
  if (Array.isArray(v)) return v.join(", ");
  if (typeof v === "boolean") return v ? "Oui" : "Non";
  if (typeof v === "number") {
    if (def.unite === "fraction") return fmtFees(feeFracToPct(v));
    if (def.unite) return pct(v);
    if (ligne.champ === "aum_eur") return fmtAum(v);
    if (ligne.champ === "min_subscription_eur") return fmtEur(v);
    if (def.type === "nombre") return fmtSharpe(v);
    if (def.type === "sfdr") return `Article ${v}`;
    return nf.format(v);
  }
  if (def.type === "date") return dt(v);
  return v;
}

/**
 * Aperçu d'un dépôt avant écriture : un champ reconnu par ligne, sa colonne, les
 * valeurs converties des deux premiers fonds. Les corrections (colonne, retrait,
 * unité) ne changent que la correspondance envoyée à la validation ; les valeurs
 * d'exemple restent celles lues par le serveur, et s'effacent (« - ») sur une ligne
 * dont la colonne ou l'unité a changé.
 */
export function ApercuDepot({
  depot,
  onValide,
  onAnnule,
}: {
  depot: ReponseDepot;
  onValide: (r: ResultatDepot) => void;
  onAnnule: (message?: string) => void;
}) {
  const [lignes, setLignes] = useState<LigneCorrespondance[]>(depot.correspondance.lignes);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const lignesLues = new Map(depot.correspondance.lignes.map((l) => [l.champ, l]));
  const alertes = new Map(depot.alertes.map((a) => [a.champ, a]));

  const modifier = (champ: string, patch: Partial<LigneCorrespondance>) =>
    setLignes((ls) => ls.map((l) => (l.champ === champ ? { ...l, ...patch } : l)));
  const retirer = (champ: string) => setLignes((ls) => ls.filter((l) => l.champ !== champ));
  const ajouter = (champ: ChampCible) => {
    const def = definitionChamp(champ);
    const perf3ou5 = champ.startsWith("performance_") && (def.periode ?? 1) > 1;
    setLignes((ls) => [
      ...ls,
      { champ, colonne: depot.entetes[0] ?? "", source: sourceParDefaut(champ), ...(perf3ou5 ? { forme: "cumulee" as const } : {}) },
    ]);
  };
  const absents = CHAMPS_CIBLES.filter((c) => !lignes.some((l) => l.champ === c.champ));
  // Format non reconnu : unités et forme des performances sont réglables partout.
  const reglable = depot.origine !== "charlie";

  const [retirerAbsents, setRetirerAbsents] = useState(false);
  const nbAbsents = depot.bilan.absents ?? 0;

  async function valider() {
    setEnvoi(true);
    setErreur(null);
    try {
      const res = await fetch("/api/reglages/depot/valider", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jeton: depot.jeton,
          correspondance: { ...depot.correspondance, lignes },
          ...(retirerAbsents ? { retirerAbsents: true } : {}),
        }),
      });
      const corps = await res.json().catch(() => null);
      if (res.ok) return onValide(corps as ResultatDepot);
      const message = (corps as { message?: string } | null)?.message ?? "L'enregistrement a échoué.";
      // Dépôt expiré : l'aperçu ne peut plus rien valider, il faut redéposer.
      if (res.status === 410) return onAnnule(message);
      setErreur(message);
    } catch {
      setErreur("L'enregistrement a échoué. Vérifiez que Charlie tourne toujours et recommencez.");
    } finally {
      setEnvoi(false);
    }
  }

  const { lus, nouveaux, dejaEnBase, ecartes } = depot.bilan;
  const ecartesLignes = Object.entries(ecartes)
    .filter(([m, n]) => m in MOTIFS && n > 0)
    .map(([m, n]) => `${nf.format(n)} ${MOTIFS[m as keyof typeof MOTIFS]}`);
  const horsBornes = ecartes.valeur_hors_bornes ?? 0;

  return (
    <div className="space-y-5">
      {depot.note && <p className="text-meta text-ink-2 max-w-[72ch]">{depot.note}</p>}
      <ScrollX>
        <table className="w-full text-meta">
          <thead>
            <tr className="text-left text-muted border-b border-line-soft">
              <th className="py-2 pr-4 font-medium">Champ</th>
              <th className="py-2 pr-4 font-medium">Colonne</th>
              {depot.exemples.map((f) => (
                <th key={f.isin} className="py-2 pr-4 font-medium max-w-[16ch] truncate">
                  {typeof f.name === "string" ? f.name : f.isin}
                </th>
              ))}
              <th className="py-2" aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {lignes.map((l) => {
              const def = definitionChamp(l.champ);
              const alerte = alertes.get(l.champ);
              // Colonne ou unité changée : les exemples lus par le serveur ne valent plus.
              const lue = lignesLues.get(l.champ);
              const inchangee = lue?.colonne === l.colonne && lue?.source === l.source;
              const obligatoire = l.champ === "isin" || l.champ === "name";
              return (
                <tr key={l.champ} className="border-b border-line-soft align-middle">
                  <td className="py-2 pr-4 text-ink">
                    <span className="inline-flex flex-wrap items-center gap-2">
                      {def.libelle}
                      {alerte && alerte.proposition !== l.source && (
                        <span className="text-caption text-warn bg-warn-soft rounded-md px-1.5 py-0.5 whitespace-nowrap">
                          Unité douteuse
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="py-2 pr-4">
                    <Select
                      aria-label={`Colonne pour ${def.libelle}`}
                      value={l.colonne}
                      onChange={(e) => modifier(l.champ, { colonne: e.target.value })}
                    >
                      {depot.entetes.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </Select>
                  </td>
                  {depot.exemples.map((f) => (
                    <td key={f.isin} className="py-2 pr-4 text-ink-2 max-w-[16ch] truncate">
                      {inchangee ? valeurExemple(l, f[l.champ]) : "-"}
                    </td>
                  ))}
                  <td className="py-2 text-right whitespace-nowrap">
                    {(alerte?.proposition || reglable) && (l.source === "fraction" || l.source === "pourcent") && (
                      <Btn
                        variant="outline"
                        size="sm"
                        onClick={() => modifier(l.champ, { source: l.source === "pourcent" ? "fraction" : "pourcent" })}
                        className="mr-2"
                        title={l.source === "pourcent" ? "Lu aujourd'hui en pourcentage (12,5 = 12,5 %)" : "Lu aujourd'hui en fraction (0,125 = 12,5 %)"}
                      >
                        {l.source === "pourcent" ? "Lire en fraction" : "Lire en pourcentage"}
                      </Btn>
                    )}
                    {reglable && l.forme && (
                      <Btn
                        variant="outline"
                        size="sm"
                        onClick={() => modifier(l.champ, { forme: l.forme === "cumulee" ? "annualisee" : "cumulee" })}
                        className="mr-2"
                      >
                        {l.forme === "cumulee" ? "Lire en annualisée" : "Lire en cumulée"}
                      </Btn>
                    )}
                    {!obligatoire && (
                      <Btn variant="ghost" size="sm" onClick={() => retirer(l.champ)}>
                        Retirer
                      </Btn>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollX>

      {absents.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <Select
            aria-label="Ajouter un champ"
            value=""
            onChange={(e) => e.target.value && ajouter(e.target.value as ChampCible)}
          >
            <option value="">Ajouter un champ…</option>
            {absents.map((c) => (
              <option key={c.champ} value={c.champ}>
                {c.libelle}
              </option>
            ))}
          </Select>
          {!lignes.some((l) => l.champ === "isin") || !lignes.some((l) => l.champ === "name") ? (
            <span className="text-meta text-danger">L&apos;ISIN et le nom du fonds sont indispensables.</span>
          ) : null}
        </div>
      )}

      <div className="space-y-1 text-body text-ink-2">
        <p>
          {accord(lus, "fonds lu", "fonds lus")}, {accord(nouveaux, "nouveau", "nouveaux")}, {nf.format(dejaEnBase)} déjà dans votre base.
        </p>
        {ecartesLignes.length > 0 && <p className="text-meta text-muted">Lignes écartées : {ecartesLignes.join(", ")}.</p>}
        {horsBornes > 0 && (
          <p className="text-meta text-muted">
            {accord(horsBornes, "valeur hors bornes ignorée", "valeurs hors bornes ignorées")}.
          </p>
        )}
      </div>

      {erreur && (
        <p role="alert" className="text-meta text-danger">
          {erreur}
        </p>
      )}

      {nbAbsents > 0 && (
        <label className="flex items-start gap-2 text-meta text-ink-2">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={retirerAbsents}
            onChange={(e) => setRetirerAbsents(e.target.checked)}
          />
          <span>
            Retirer de votre base les {accord(nbAbsents, "fonds absent", "fonds absents")} de ce fichier (fichier complet du mois)
          </span>
        </label>
      )}

      <div className="flex flex-wrap gap-3">
        <Btn variant="primary" onClick={valider} loading={envoi}>
          Valider
        </Btn>
        <Btn variant="ghost" onClick={() => onAnnule()} disabled={envoi}>
          Annuler
        </Btn>
      </div>
    </div>
  );
}
