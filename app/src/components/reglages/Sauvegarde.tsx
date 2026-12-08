"use client";

import { useEffect, useRef, useState } from "react";
import { Card } from "@/components/ui/Card";
import { CardTitle } from "@/components/ui/SectionLabel";
import { Btn } from "@/components/ui/Btn";
import { dt, nf } from "@/lib/format";
import { ecrireNavigateur, lireNavigateur } from "@/lib/sauvegardeNavigateur";

type Fichier = { creeLe?: string; fonds?: unknown[]; navigateur?: Record<string, string> } & Record<string, unknown>;

const EXPLICATION =
  "Un fichier qui reprend vos fonds, vos réglages, les informations du cabinet et vos dossiers clients. Gardez-le hors de cet ordinateur. La clé IA n'y figure pas.";

function telecharger(contenu: string, nom: string) {
  const url = URL.createObjectURL(new Blob([contenu], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nom;
  a.click();
  URL.revokeObjectURL(url);
}

/** « Sauvegarde » : enregistrer ses données dans un fichier, et les reprendre. `onEcrit` après une restauration. */
export function Sauvegarde({ version, onEcrit }: { version: number; onEcrit: () => void }) {
  const [derniere, setDerniere] = useState<string | null | undefined>(undefined);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [aRestaurer, setARestaurer] = useState<Fichier | null>(null);
  const entree = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let vivant = true;
    fetch("/api/reglages/sauvegarde")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((e: { derniere: string | null } | null) => {
        if (vivant) setDerniere(e?.derniere ?? null);
      });
    return () => {
      vivant = false;
    };
  }, [version]);

  async function sauvegarder() {
    setEnvoi(true);
    setErreur(null);
    try {
      const res = await fetch("/api/reglages/sauvegarde", { method: "POST" });
      if (!res.ok) throw new Error();
      const s = (await res.json()) as Fichier;
      try {
        s.navigateur = lireNavigateur(window.localStorage);
      } catch {
        s.navigateur = {};
      }
      telecharger(JSON.stringify(s), `charlie-wealth-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`);
      setDerniere(new Date().toISOString());
    } catch {
      setErreur("La sauvegarde n'a pas pu être créée. Recommencez.");
    } finally {
      setEnvoi(false);
    }
  }

  async function choisir(f: File | undefined) {
    if (entree.current) entree.current.value = "";
    if (!f) return;
    setErreur(null);
    try {
      setARestaurer(JSON.parse(await f.text()) as Fichier);
    } catch {
      setErreur("Ce fichier n'est pas une sauvegarde de Charlie Wealth.");
    }
  }

  async function restaurer() {
    if (!aRestaurer) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const res = await fetch("/api/reglages/sauvegarde", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(aRestaurer),
      });
      const corps = await res.json().catch(() => null);
      if (!res.ok) {
        setErreur((corps as { message?: string } | null)?.message ?? "La restauration a échoué.");
        return;
      }
      try {
        ecrireNavigateur(window.localStorage, aRestaurer.navigateur ?? {});
      } catch {
        /* navigateur sans stockage : les fonds et réglages sont tout de même restaurés */
      }
      setARestaurer(null);
      onEcrit();
      // Le cabinet et les dossiers sont lus au chargement de l'application.
      window.location.reload();
    } catch {
      setErreur("La restauration a échoué. Vérifiez que Charlie tourne toujours et recommencez.");
    } finally {
      setEnvoi(false);
    }
  }

  const nbFonds = Array.isArray(aRestaurer?.fonds) ? aRestaurer.fonds.length : 0;

  return (
    <Card className="p-5 sm:p-6 space-y-4">
      <CardTitle>Sauvegarde</CardTitle>
      <p className="text-meta text-muted max-w-[72ch]">{EXPLICATION}</p>
      {derniere !== undefined && (
        <p className="text-body text-ink-2">
          {derniere ? `Dernière sauvegarde le ${dt(derniere)}.` : "Aucune sauvegarde pour l'instant."}
        </p>
      )}

      {!aRestaurer && (
        <div className="flex flex-wrap gap-3">
          <Btn variant="outline" size="sm" onClick={sauvegarder} loading={envoi}>
            Sauvegarder
          </Btn>
          <Btn variant="ghost" size="sm" onClick={() => entree.current?.click()} disabled={envoi}>
            Restaurer une sauvegarde
          </Btn>
          <input
            ref={entree}
            type="file"
            accept="application/json,.json"
            className="hidden"
            aria-label="Fichier de sauvegarde"
            onChange={(e) => void choisir(e.target.files?.[0])}
          />
        </div>
      )}

      {aRestaurer && (
        <div className="rounded-lg bg-paper-2 p-4 space-y-3">
          <p className="text-body text-ink">
            Remplacer vos fonds et vos réglages par ceux de la sauvegarde
            {aRestaurer.creeLe ? ` du ${dt(aRestaurer.creeLe)}` : ""} ({nf.format(nbFonds)} fonds) ? Votre clé IA est
            conservée.
          </p>
          <div className="flex flex-wrap gap-3">
            <Btn variant="outline" size="sm" onClick={restaurer} loading={envoi}>
              Restaurer
            </Btn>
            <Btn variant="ghost" size="sm" onClick={() => setARestaurer(null)} disabled={envoi}>
              Annuler
            </Btn>
          </div>
        </div>
      )}

      {erreur && (
        <p role="alert" className="text-meta text-danger">
          {erreur}
        </p>
      )}
    </Card>
  );
}
