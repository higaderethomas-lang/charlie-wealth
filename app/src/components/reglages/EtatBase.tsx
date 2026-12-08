"use client";

import { useEffect, useState } from "react";
import { Card } from "@/components/ui/Card";
import { CardTitle } from "@/components/ui/SectionLabel";
import { Btn } from "@/components/ui/Btn";
import { BASE_VIDE_TITRE } from "@/lib/baseVide";
import { dt, nf } from "@/lib/format";

/** Réponse de GET /api/reglages/base (cf. `etatBase` de lib/depot/ecriture). */
type Etat = {
  nbFonds: number;
  dernierDepot: { nomFichier: string; le: string; dateDonnees: string | null } | null;
  aRafraichir: boolean;
  nbDemo?: number;
};

function phrases({ nbFonds, dernierDepot, aRafraichir, nbDemo = 0 }: Etat): string[] {
  const out = [`${nf.format(nbFonds)} fonds.`];
  if (nbDemo > 0) out.push(nbDemo === nbFonds ? "Tous fictifs, pour la démonstration." : `Dont ${nf.format(nbDemo)} fictifs, pour la démonstration.`);
  if (dernierDepot?.dateDonnees) out.push(`Données du ${dt(dernierDepot.dateDonnees)}.`);
  if (aRafraichir) out.push("Déposez un export récent.");
  else if (dernierDepot) out.push(`Dernier dépôt le ${dt(dernierDepot.le)} (${dernierDepot.nomFichier}).`);
  return out;
}

/** « Ma base » : combien de fonds, de quand, et la remise à zéro. `version` change après chaque écriture. */
export function EtatBase({ version }: { version: number }) {
  const [etat, setEtat] = useState<Etat | null>(null);
  const [relire, setRelire] = useState(0);
  const [confirmer, setConfirmer] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let vivant = true;
    fetch("/api/reglages/base")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((e: Etat | null) => {
        if (!vivant) return;
        if (e) setEtat(e);
        else setErreur("L'état de la base n'a pas pu être lu.");
      });
    return () => {
      vivant = false;
    };
  }, [version, relire]);

  async function demo(method: "POST" | "DELETE") {
    setEnvoi(true);
    setErreur(null);
    try {
      const res = await fetch("/api/reglages/demo", { method });
      if (!res.ok) throw new Error();
      setRelire((n) => n + 1);
    } catch {
      setErreur(
        method === "POST"
          ? "Les fonds de démonstration n'ont pas pu être chargés. Recommencez."
          : "Les fonds de démonstration n'ont pas pu être retirés. Recommencez.",
      );
    } finally {
      setEnvoi(false);
    }
  }

  async function reinitialiser() {
    setEnvoi(true);
    setErreur(null);
    try {
      const res = await fetch("/api/reglages/base", { method: "DELETE" });
      if (!res.ok) throw new Error();
      setConfirmer(false);
      setRelire((n) => n + 1);
    } catch {
      setErreur("La base n'a pas pu être réinitialisée. Recommencez.");
    } finally {
      setEnvoi(false);
    }
  }

  const vide = etat?.nbFonds === 0;

  return (
    <Card className="p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4 min-h-9">
        <CardTitle>Ma base</CardTitle>
        {etat && !vide && !confirmer && (
          <Btn variant="outline" size="sm" onClick={() => setConfirmer(true)}>
            Réinitialiser
          </Btn>
        )}
      </div>

      {etat && (
        <p className={`text-body ${etat.aRafraichir ? "text-warn" : "text-ink-2"}`}>
          {vide ? BASE_VIDE_TITRE : phrases(etat).join(" ")}
        </p>
      )}

      {vide && (
        <div className="space-y-3">
          <p className="text-meta text-muted max-w-[72ch]">
            Pour essayer l&apos;outil avant de déposer vos fonds, chargez 48 fonds fictifs. Vous les retirerez ensuite
            en un clic, sans toucher à vos propres fonds.
          </p>
          <Btn variant="outline" size="sm" onClick={() => demo("POST")} loading={envoi}>
            Charger les fonds de démonstration
          </Btn>
        </div>
      )}

      {etat && (etat.nbDemo ?? 0) > 0 && !confirmer && (
        <Btn variant="ghost" size="sm" onClick={() => demo("DELETE")} loading={envoi}>
          Retirer les fonds de démonstration
        </Btn>
      )}

      {confirmer && etat && (
        <div className="rounded-lg bg-paper-2 p-4 space-y-3">
          <p className="text-body text-ink">
            {etat.nbFonds > 1 ? `Supprimer les ${nf.format(etat.nbFonds)} fonds ?` : "Supprimer le fonds ?"} Les
            données de référence et vos réglages sont conservés.
          </p>
          <div className="flex flex-wrap gap-3">
            <Btn variant="outline" size="sm" onClick={reinitialiser} loading={envoi}>
              Supprimer
            </Btn>
            <Btn variant="ghost" size="sm" onClick={() => setConfirmer(false)} disabled={envoi}>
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
