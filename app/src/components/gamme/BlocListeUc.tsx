"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/Card";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { Btn } from "@/components/ui/Btn";
import type { ContratGamme } from "@/lib/gamme/donnees";
import { jourFr } from "./libelles";

type Apercu = { jeton: string; lus: number; trouves: number; nonTrouves: string[]; ignorees: number; nomFichier: string };

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

/**
 * La liste d'UC d'un contrat de la gamme : d'où elle vient, ce qui en est trouvé dans
 * les données, et le dépôt de la liste remise par l'assureur (aperçu, puis validation).
 */
export function BlocListeUc({ g }: { g: ContratGamme }) {
  const router = useRouter();
  const [apercu, setApercu] = useState<Apercu | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [deplie, setDeplie] = useState(false);
  const deposee = g.listeFichier !== null && g.listeLe !== null;
  const q = `cle=${encodeURIComponent(g.cle)}`;

  async function appeler(url: string, init: RequestInit): Promise<Record<string, unknown> | null> {
    setEnvoi(true);
    setErreur(null);
    try {
      const r = await fetch(url, init);
      const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
      if (!r.ok) {
        setErreur(typeof j.message === "string" ? j.message : "L'opération n'a pas abouti.");
        return null;
      }
      return j;
    } catch {
      setErreur("L'outil ne répond pas. Réessayez.");
      return null;
    } finally {
      setEnvoi(false);
    }
  }

  async function deposer(fichier: File) {
    const fd = new FormData();
    fd.set("fichier", fichier);
    fd.set("cle", g.cle);
    const j = await appeler("/api/gamme/liste", { method: "POST", body: fd });
    if (j) setApercu(j as unknown as Apercu);
  }

  async function valider() {
    if (!apercu) return;
    const j = await appeler("/api/gamme/liste/valider", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jeton: apercu.jeton }),
    });
    if (j) {
      setApercu(null);
      router.refresh();
    }
  }

  async function revenir() {
    if (await appeler(`/api/gamme/liste?${q}`, { method: "DELETE" })) router.refresh();
  }

  async function retirer() {
    if (await appeler(`/api/gamme?${q}`, { method: "DELETE" })) {
      router.push("/contrats");
      router.refresh();
    }
  }

  return (
    <Card className="px-6 py-5 mb-5">
      <SectionLabel spaced={false} className="mb-3">Liste des UC</SectionLabel>
      <p className="text-body text-ink">
        {deposee ? `Liste assureur du ${jourFr(g.listeLe!)}, ${g.listeFichier}` : "Catalogue public"}
      </p>
      {deposee && (
        <p className="mt-1 text-meta text-muted">{`${g.ucListe} UC, dont ${g.ucTrouvees} trouvées dans vos données`}</p>
      )}
      {deposee && g.nonTrouvees.length > 0 && (
        <div className="mt-2">
          <button
            type="button"
            aria-expanded={deplie}
            onClick={() => setDeplie((d) => !d)}
            className="text-meta text-accent font-medium underline underline-offset-2"
          >
            {`${g.nonTrouvees.length} UC non trouvées dans vos données`}
          </button>
          {deplie && (
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-meta text-muted tabular-nums">
              {g.nonTrouvees.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {apercu ? (
        <div className="mt-4 rounded-lg border border-line p-4" aria-live="polite">
          <p className="text-body text-ink">
            {`${apercu.lus} UC lues, ${apercu.trouves} trouvées dans vos données, ${apercu.nonTrouves.length} non trouvées.`}
          </p>
          {apercu.ignorees > 0 && (
            <p className="mt-1 text-meta text-muted">{`${pluriel(apercu.ignorees, "ligne")} sans ISIN valide, ignorées.`}</p>
          )}
          <p className="mt-1 text-meta text-muted">Cette liste remplacera celle du contrat.</p>
          <div className="mt-3 flex gap-2">
            <Btn size="sm" variant="primary" disabled={envoi} onClick={valider}>
              Valider la liste
            </Btn>
            <Btn size="sm" variant="ghost" disabled={envoi} onClick={() => setApercu(null)}>
              Annuler
            </Btn>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center h-8 px-3 rounded-lg border border-line text-meta font-medium text-ink cursor-pointer hover:bg-paper-2">
            Déposer la liste de l&apos;assureur
            <input
              type="file"
              accept=".xlsx,.xls,.csv,.txt"
              className="sr-only"
              disabled={envoi}
              aria-label="Déposer la liste de l'assureur"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) deposer(f);
              }}
            />
          </label>
          {deposee && (
            <Btn size="sm" variant="ghost" disabled={envoi} onClick={revenir}>
              Revenir au catalogue
            </Btn>
          )}
          <Btn size="sm" variant="ghost" disabled={envoi} onClick={retirer}>
            Retirer de ma gamme
          </Btn>
        </div>
      )}
      {erreur && <p className="mt-3 text-meta text-danger">{erreur}</p>}
    </Card>
  );
}
