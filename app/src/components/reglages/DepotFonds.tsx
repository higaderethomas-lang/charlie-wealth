"use client";

import { useRef, useState } from "react";
import { Card } from "@/components/ui/Card";
import { CardTitle } from "@/components/ui/SectionLabel";
import { Btn } from "@/components/ui/Btn";
import { Upload } from "@/components/ui/icons";
import { ApercuDepot, phraseResultat, type ReponseDepot, type ResultatDepot } from "@/components/reglages/ApercuDepot";

const ETAPES_EXPORT = [
  "Dans votre outil de données fonds, recherchez les fonds à reprendre (par exemple les supports d'un contrat).",
  "Sélectionnez-les tous.",
  "Exportez-les en CSV ou en Excel, avec le plus de colonnes possible.",
];

/** « Mes fonds » : dépôt d'un export, aperçu, validation. */
export function DepotFonds({ onEcrit }: { onEcrit: () => void }) {
  const entree = useRef<HTMLInputElement>(null);
  const [envoi, setEnvoi] = useState(false);
  const [survol, setSurvol] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [depot, setDepot] = useState<ReponseDepot | null>(null);
  const [resultat, setResultat] = useState<string | null>(null);
  const [guide, setGuide] = useState(false);

  async function envoyer(fichier: File | undefined) {
    if (!fichier || envoi) return;
    setEnvoi(true);
    setErreur(null);
    setResultat(null);
    setDepot(null);
    try {
      const form = new FormData();
      form.append("fichier", fichier);
      const res = await fetch("/api/reglages/depot", { method: "POST", body: form });
      const corps = await res.json().catch(() => null);
      if (res.ok) setDepot(corps as ReponseDepot);
      else setErreur((corps as { message?: string } | null)?.message ?? "Ce fichier n'a pas pu être lu.");
    } catch {
      setErreur("Ce fichier n'a pas pu être envoyé. Vérifiez que Charlie tourne toujours et recommencez.");
    } finally {
      setEnvoi(false);
      if (entree.current) entree.current.value = "";
    }
  }

  function valide(r: ResultatDepot) {
    setDepot(null);
    setResultat(phraseResultat(r));
    onEcrit();
  }

  function annule(message?: string) {
    setDepot(null);
    setErreur(message ?? null);
  }

  return (
    <Card className="p-5 sm:p-6 space-y-5">
      <CardTitle>Mes fonds</CardTitle>

      {!depot && (
        <div
          className={`rounded-lg border border-dashed p-5 transition-colors ${
            survol ? "border-accent bg-accent-tint" : "border-line"
          }`}
          onDragOver={(e) => {
            e.preventDefault();
            setSurvol(true);
          }}
          onDragLeave={() => setSurvol(false)}
          onDrop={(e) => {
            e.preventDefault();
            setSurvol(false);
            void envoyer(e.dataTransfer.files?.[0]);
          }}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
            <Btn
              variant="primary"
              onClick={() => entree.current?.click()}
              loading={envoi}
              className="shrink-0 w-full sm:w-auto"
            >
              {!envoi && <Upload size={14} />}
              Déposer un fichier
            </Btn>
            <p className="text-meta text-muted" role={envoi ? "status" : undefined}>
              {envoi ? "Lecture du fichier…" : "CSV ou Excel exporté de votre outil de données fonds."}
            </p>
          </div>
          <input
            ref={entree}
            type="file"
            accept=".csv,.txt,.xlsx,.xls"
            aria-label="Fichier de fonds"
            className="hidden"
            onChange={(e) => void envoyer(e.target.files?.[0])}
          />
        </div>
      )}

      {erreur && (
        <p role="alert" className="text-meta text-danger">
          {erreur}
        </p>
      )}
      {resultat && (
        <p role="status" className="text-body text-ok">
          {resultat}
        </p>
      )}

      {depot && <ApercuDepot depot={depot} onValide={valide} onAnnule={annule} />}

      {!depot && (
        <div>
          <div className="flex items-center justify-between gap-4">
            <p className="text-body text-ink-2">Obtenir l&apos;export depuis votre outil de données fonds</p>
            <Btn variant="ghost" size="sm" aria-expanded={guide} onClick={() => setGuide((g) => !g)}>
              {guide ? "Masquer" : "Afficher"}
            </Btn>
          </div>
          {guide && (
            <ol className="mt-2 list-decimal pl-5 space-y-1 text-meta text-ink-2">
              {ETAPES_EXPORT.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ol>
          )}
        </div>
      )}
    </Card>
  );
}
