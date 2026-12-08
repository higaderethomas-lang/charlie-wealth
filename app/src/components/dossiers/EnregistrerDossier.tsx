"use client";

import { useEffect, useState } from "react";
import { Btn } from "@/components/ui/Btn";
import { formInputCls } from "@/components/ui/FormSection";
import { capturerTravail, lireDossierCourant, noterDossierCourant, type DossierCourant } from "@/lib/dossierTravail";

/**
 * Enregistre le travail en cours dans un dossier client. Dossier déjà ouvert :
 * il est mis à jour ; sinon on demande le nom du client.
 */
export function EnregistrerDossier() {
  const [courant, setCourant] = useState<DossierCourant | null>(null);
  const [saisie, setSaisie] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState<{ texte: string; erreur: boolean } | null>(null);

  useEffect(() => setCourant(lireDossierCourant()), []);

  async function enregistrer(nom?: string) {
    setEnvoi(true);
    setMessage(null);
    try {
      const contenu = capturerTravail();
      const res = courant
        ? await fetch(`/api/dossiers/${encodeURIComponent(courant.id)}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contenu }),
          })
        : await fetch("/api/dossiers", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ nom, contenu }),
          });
      const corps = (await res.json().catch(() => null)) as { id?: string; nom?: string; message?: string } | null;
      if (res.status === 404 && courant) {
        // Dossier supprimé entre-temps : on repart sur un nouveau.
        noterDossierCourant(null);
        setCourant(null);
        setSaisie(courant.nom);
        setMessage({ texte: "Ce dossier a été supprimé. Enregistrez-le sous un nom.", erreur: true });
        return;
      }
      if (!res.ok || !corps?.id || !corps.nom) {
        setMessage({ texte: corps?.message ?? "Le dossier n'a pas pu être enregistré.", erreur: true });
        return;
      }
      const d = { id: corps.id, nom: corps.nom };
      noterDossierCourant(d);
      setCourant(d);
      setSaisie(null);
      setMessage({ texte: `Dossier « ${d.nom} » enregistré.`, erreur: false });
    } catch {
      setMessage({ texte: "Le dossier n'a pas pu être enregistré. Recommencez.", erreur: true });
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      {saisie === null ? (
        <Btn
          variant="outline"
          size="sm"
          loading={envoi}
          onClick={() => (courant ? void enregistrer() : setSaisie(""))}
          title={courant ? `Mettre à jour le dossier « ${courant.nom} »` : undefined}
        >
          {courant ? `Enregistrer « ${courant.nom} »` : "Enregistrer le dossier"}
        </Btn>
      ) : (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void enregistrer(saisie);
          }}
        >
          <input
            autoFocus
            aria-label="Nom du client"
            placeholder="Nom du client"
            value={saisie}
            maxLength={120}
            onChange={(e) => setSaisie(e.target.value)}
            className={`${formInputCls} w-56`}
          />
          <Btn type="submit" variant="outline" size="sm" loading={envoi}>
            Enregistrer
          </Btn>
          <Btn type="button" variant="ghost" size="sm" onClick={() => setSaisie(null)} disabled={envoi}>
            Annuler
          </Btn>
        </form>
      )}
      {message && (
        <span role={message.erreur ? "alert" : "status"} className={`text-meta ${message.erreur ? "text-danger" : "text-ink-2"}`}>
          {message.texte}
        </span>
      )}
    </div>
  );
}
