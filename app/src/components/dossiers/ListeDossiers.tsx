"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PageShell } from "@/components/ui/Page";
import { Card } from "@/components/ui/Card";
import { Btn } from "@/components/ui/Btn";
import { btnClass } from "@/components/ui/controlStyles";
import { formInputCls } from "@/components/ui/FormSection";
import { dt } from "@/lib/format";
import type { ResumeDossier, Dossier } from "@/lib/dossiers";
import { lireDossierCourant, noterDossierCourant, restaurerTravail } from "@/lib/dossierTravail";

/** Liste des dossiers clients : ouvrir, renommer, supprimer. */
export function ListeDossiers() {
  const [dossiers, setDossiers] = useState<ResumeDossier[] | null>(null);
  const [relire, setRelire] = useState(0);
  const [erreur, setErreur] = useState<string | null>(null);
  const [aSupprimer, setASupprimer] = useState<string | null>(null);
  const [renommage, setRenommage] = useState<{ id: string; nom: string } | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [courant, setCourant] = useState<string | null>(null);

  useEffect(() => setCourant(lireDossierCourant()?.id ?? null), []);

  useEffect(() => {
    let vivant = true;
    fetch("/api/dossiers")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((l: ResumeDossier[]) => vivant && setDossiers(l))
      .catch(() => vivant && setErreur("Les dossiers n'ont pas pu être lus."));
    return () => {
      vivant = false;
    };
  }, [relire]);

  async function ouvrir(id: string) {
    setEnvoi(true);
    setErreur(null);
    try {
      const res = await fetch(`/api/dossiers/${encodeURIComponent(id)}`);
      if (!res.ok) throw new Error();
      const d = (await res.json()) as Dossier;
      restaurerTravail(d.contenu, { id: d.id, nom: d.nom });
      // Rechargement complet : l'atelier relit le travail restauré à son ouverture.
      const aUnResultat = "charlie_studio_snapshot" in d.contenu.session;
      window.location.href = aUnResultat ? "/portefeuille/resultat" : "/portefeuille";
    } catch {
      setErreur("Ce dossier n'a pas pu être ouvert.");
      setEnvoi(false);
    }
  }

  async function supprimer(id: string) {
    setEnvoi(true);
    try {
      const res = await fetch(`/api/dossiers/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok && res.status !== 404) throw new Error();
      if (courant === id) noterDossierCourant(null);
      setASupprimer(null);
      setRelire((n) => n + 1);
    } catch {
      setErreur("Le dossier n'a pas pu être supprimé.");
    } finally {
      setEnvoi(false);
    }
  }

  async function renommer() {
    if (!renommage) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const res = await fetch(`/api/dossiers/${encodeURIComponent(renommage.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nom: renommage.nom }),
      });
      const corps = (await res.json().catch(() => null)) as { nom?: string; message?: string } | null;
      if (!res.ok) {
        setErreur(corps?.message ?? "Le dossier n'a pas pu être renommé.");
        return;
      }
      if (courant === renommage.id && corps?.nom) noterDossierCourant({ id: renommage.id, nom: corps.nom });
      setRenommage(null);
      setRelire((n) => n + 1);
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <PageShell>
      <div className="space-y-5">
        <p className="text-meta text-muted max-w-[72ch]">
          Le travail d&apos;un client (profil, cahier des charges, portefeuille, analyse de l&apos;existant), enregistré
          sur cet ordinateur. Pour en créer un, construisez le portefeuille puis choisissez « Enregistrer le dossier ».
        </p>

        {dossiers && dossiers.length === 0 && (
          <Card className="p-5 sm:p-6 space-y-3">
            <p className="text-body text-ink-2">Aucun dossier enregistré.</p>
            <Link href="/portefeuille" className={btnClass("outline", "sm")}>
              Construire un portefeuille
            </Link>
          </Card>
        )}

        {dossiers && dossiers.length > 0 && (
          <Card className="divide-y divide-line">
            {dossiers.map((d) => (
              <div key={d.id} className="p-4 sm:px-6 flex flex-wrap items-center gap-3">
                {renommage?.id === d.id ? (
                  <form
                    className="flex flex-wrap items-center gap-2 flex-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void renommer();
                    }}
                  >
                    <input
                      autoFocus
                      aria-label="Nouveau nom"
                      value={renommage.nom}
                      maxLength={120}
                      onChange={(e) => setRenommage({ id: d.id, nom: e.target.value })}
                      className={`${formInputCls} w-64`}
                    />
                    <Btn type="submit" variant="outline" size="sm" loading={envoi}>
                      Renommer
                    </Btn>
                    <Btn type="button" variant="ghost" size="sm" onClick={() => setRenommage(null)}>
                      Annuler
                    </Btn>
                  </form>
                ) : (
                  <div className="flex-1 min-w-0">
                    <p className="text-body text-ink truncate">
                      {d.nom}
                      {courant === d.id && <span className="text-meta text-muted"> · ouvert</span>}
                    </p>
                    <p className="text-meta text-muted">Modifié le {dt(d.modifieLe)}</p>
                  </div>
                )}

                {aSupprimer === d.id ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-meta text-ink">Supprimer ce dossier ?</span>
                    <Btn variant="outline" size="sm" onClick={() => supprimer(d.id)} loading={envoi}>
                      Supprimer
                    </Btn>
                    <Btn variant="ghost" size="sm" onClick={() => setASupprimer(null)}>
                      Annuler
                    </Btn>
                  </div>
                ) : (
                  renommage?.id !== d.id && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Btn variant="outline" size="sm" onClick={() => ouvrir(d.id)} disabled={envoi}>
                        Ouvrir
                      </Btn>
                      <Btn variant="ghost" size="sm" onClick={() => setRenommage({ id: d.id, nom: d.nom })}>
                        Renommer
                      </Btn>
                      <Btn variant="ghost" size="sm" onClick={() => setASupprimer(d.id)}>
                        Supprimer
                      </Btn>
                    </div>
                  )
                )}
              </div>
            ))}
          </Card>
        )}

        {erreur && (
          <p role="alert" className="text-meta text-danger">
            {erreur}
          </p>
        )}
      </div>
    </PageShell>
  );
}
