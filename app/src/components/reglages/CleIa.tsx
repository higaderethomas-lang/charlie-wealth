"use client";

import { useEffect, useState } from "react";
import { Card } from "@/components/ui/Card";
import { CardTitle } from "@/components/ui/SectionLabel";
import { Btn } from "@/components/ui/Btn";
import { formInputCls } from "@/components/ui/FormSection";

type EtatCle = { presente: boolean; masquee: string | null; source: "reglages" | "environnement" | null };

// Ce que la clé ouvre, relevé dans le code : la lecture par l'IA d'un fichier de
// fonds hors Quantalys (api/reglages/depot), la lecture des documents du client
// (api/parse-profile) et les demandes en langage libre, recherche (api/parse) et
// portefeuille (api/portfolio/brief). Les routes DICI et relevés n'ont pas
// d'écran qui les appelle : on ne les annonce pas.
const FACULTATIF =
  "Facultatif. Sans clé, tout fonctionne sauf la lecture automatique des fichiers dans un autre format que Quantalys, la lecture des documents du client et les demandes en langage libre (recherche et portefeuille).";

/** « Intelligence artificielle » : la clé Anthropic du poste, jamais affichée en entier. */
export function CleIa() {
  const [etat, setEtat] = useState<EtatCle | null>(null);
  const [saisie, setSaisie] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let vivant = true;
    fetch("/api/reglages/cle-ia")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((e: EtatCle | null) => {
        // État illisible : on propose la saisie plutôt qu'un bloc vide.
        if (vivant) setEtat(e ?? { presente: false, masquee: null, source: null });
      });
    return () => {
      vivant = false;
    };
  }, []);

  async function appeler(method: "PUT" | "DELETE") {
    setEnvoi(true);
    setErreur(null);
    try {
      const res = await fetch("/api/reglages/cle-ia", {
        method,
        ...(method === "PUT"
          ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cle: saisie.trim() }) }
          : {}),
      });
      const corps = await res.json().catch(() => null);
      if (res.ok) {
        setEtat(corps as EtatCle);
        setSaisie("");
      } else {
        setErreur((corps as { message?: string } | null)?.message ?? "La clé n'a pas pu être enregistrée.");
      }
    } catch {
      setErreur("La clé n'a pas pu être enregistrée. Vérifiez que Charlie tourne toujours et recommencez.");
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <Card className="p-5 sm:p-6 space-y-4">
      <CardTitle>Intelligence artificielle</CardTitle>
      <p className="text-meta text-muted max-w-[72ch]">{FACULTATIF}</p>

      {etat?.source === "reglages" && (
        <div className="flex flex-wrap items-center gap-4">
          <p className="text-body text-ink">Clé enregistrée {etat.masquee}</p>
          <Btn variant="ghost" size="sm" onClick={() => appeler("DELETE")} loading={envoi}>
            Supprimer
          </Btn>
        </div>
      )}

      {etat?.source === "environnement" && <p className="text-body text-ink">Clé fournie par le fichier .env</p>}

      {etat && !etat.presente && (
        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-center"
          onSubmit={(e) => {
            e.preventDefault();
            void appeler("PUT");
          }}
        >
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            aria-label="Clé IA"
            placeholder="sk-ant-…"
            value={saisie}
            onChange={(e) => setSaisie(e.target.value)}
            className={`${formInputCls} sm:max-w-sm`}
          />
          <Btn type="submit" variant="outline" loading={envoi} className="shrink-0">
            Vérifier et enregistrer
          </Btn>
        </form>
      )}

      {erreur && (
        <p role="alert" className="text-meta text-danger">
          {erreur}
        </p>
      )}
    </Card>
  );
}
