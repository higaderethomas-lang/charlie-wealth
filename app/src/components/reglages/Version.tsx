"use client";

import { useEffect, useState } from "react";
import { Card } from "@/components/ui/Card";
import { CardTitle } from "@/components/ui/SectionLabel";
import { Btn } from "@/components/ui/Btn";
import { btnClass } from "@/components/ui/controlStyles";
import { dt } from "@/lib/format";
import { lienSignalement } from "@/lib/signalement";

type Etat = { git: boolean; commit: string | null; date: string | null; enRetard: number | null };
type Resultat = { ok: true; aRelancer: boolean } | { ok: false; message: string };

function phrase(e: Etat): string {
  const version = e.commit ? `Version ${e.commit}${e.date ? ` du ${dt(e.date)}` : ""}.` : "Version inconnue.";
  if (!e.git) return `${version} Pour mettre à jour, téléchargez la nouvelle version depuis GitHub.`;
  if (e.enRetard === null) return `${version} La version publiée n'a pas pu être vérifiée.`;
  if (e.enRetard === 0) return `${version} À jour.`;
  return `${version} Une mise à jour est disponible.`;
}

/** « Version » : la version installée, sa mise à jour, et le lien pour signaler un problème. */
export function Version() {
  const [etat, setEtat] = useState<Etat | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState<{ texte: string; erreur: boolean } | null>(null);

  useEffect(() => {
    let vivant = true;
    fetch("/api/reglages/version")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((e: Etat | null) => {
        if (vivant) setEtat(e ?? { git: false, commit: null, date: null, enRetard: null });
      });
    return () => {
      vivant = false;
    };
  }, []);

  async function mettreAJour() {
    setEnvoi(true);
    setMessage(null);
    try {
      const r = (await (await fetch("/api/reglages/version", { method: "POST" })).json()) as Resultat;
      if (!r.ok) {
        setMessage({ texte: r.message, erreur: true });
      } else if (r.aRelancer) {
        setMessage({ texte: "Mise à jour récupérée. Fermez Charlie Wealth et relancez-le pour la terminer.", erreur: false });
      } else {
        setMessage({ texte: "Mise à jour faite. La page va se recharger.", erreur: false });
        setTimeout(() => window.location.reload(), 4000);
      }
    } catch {
      setMessage({ texte: "La mise à jour n'a pas pu être faite. Recommencez.", erreur: true });
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <Card className="p-5 sm:p-6 space-y-4">
      <CardTitle>Version</CardTitle>
      {etat && <p className="text-body text-ink-2">{phrase(etat)}</p>}
      <div className="flex flex-wrap gap-3">
        {etat?.git && (etat.enRetard ?? 0) > 0 && (
          <Btn variant="outline" size="sm" onClick={mettreAJour} loading={envoi}>
            Mettre à jour
          </Btn>
        )}
        <a
          href={lienSignalement({ version: etat?.commit, ecran: "/reglages" })}
          target="_blank"
          rel="noopener noreferrer"
          className={btnClass("ghost", "sm")}
        >
          Signaler un problème
        </a>
      </div>
      {message && (
        <p role={message.erreur ? "alert" : "status"} className={`text-meta ${message.erreur ? "text-danger" : "text-ink-2"}`}>
          {message.texte}
        </p>
      )}
    </Card>
  );
}
