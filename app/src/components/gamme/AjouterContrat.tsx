"use client";

import { useMemo, useState } from "react";
import { Btn } from "@/components/ui/Btn";
import { Tag } from "@/components/ui/Tag";
import type { ContratGamme, Proposition } from "@/lib/gamme/donnees";
import { normaliserNom } from "@/lib/gamme/noms";
import { posterContrat } from "./libelles";

/**
 * Ajouter un contrat à la gamme : on choisit l'assureur, puis l'un de ses contrats
 * connus (catalogue public ou référentiel). À défaut, création à la main.
 */
export function AjouterContrat({
  propositions,
  gamme,
  onAjoute,
}: {
  propositions: Proposition[];
  gamme: ContratGamme[];
  onAjoute(cle: string): void;
}) {
  const [assureur, setAssureur] = useState("");
  const [nouvelAssureur, setNouvelAssureur] = useState("");
  const [nom, setNom] = useState("");
  const [existe, setExiste] = useState<Proposition | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  const dejaLa = useMemo(() => new Set(gamme.map((g) => g.cle)), [gamme]);
  const assureurs = useMemo(() => [...new Set(propositions.map((p) => p.assureur))], [propositions]);
  const contrats = useMemo(
    () =>
      assureur.trim()
        ? propositions.filter((p) => normaliserNom(p.assureur) === normaliserNom(assureur) && !dejaLa.has(p.cle))
        : [],
    [assureur, propositions, dejaLa],
  );

  async function envoyer(corps: { assureur: string; contrat: string; origine: string }) {
    setEnvoi(true);
    setErreur(null);
    try {
      const r = await posterContrat(corps);
      const j = await r.json().catch(() => ({}));
      if (r.status === 409 && j.proposition) {
        setExiste(j.proposition as Proposition);
        return;
      }
      if (!r.ok) {
        setErreur(typeof j.message === "string" ? j.message : "Le contrat n'a pas pu être ajouté.");
        return;
      }
      setExiste(null);
      setNom("");
      onAjoute(typeof j.cle === "string" ? j.cle : "");
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <div className="rounded-lg border border-line p-4 mb-5 flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <label htmlFor="gamme-assureur" className="text-meta text-muted">
          Assureur
        </label>
        <input
          id="gamme-assureur"
          list="gamme-assureurs"
          value={assureur}
          onChange={(e) => setAssureur(e.target.value)}
          placeholder="Tapez ou choisissez un assureur"
          className="h-9 px-3 rounded-lg border border-line bg-paper text-body"
        />
        <datalist id="gamme-assureurs">
          {assureurs.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>
        {contrats.length > 0 && (
          <ul className="flex flex-col">
            {contrats.map((p) => (
              <li key={p.cle} className="flex items-center justify-between gap-3 py-1.5 border-b border-line-soft">
                <span className="text-body text-ink">
                  {p.contrat}
                  {p.aConfirmer && <Tag label="assureur à confirmer" className="ml-2" />}
                </span>
                <Btn
                  size="sm"
                  variant="outline"
                  disabled={envoi}
                  aria-label={`Ajouter ${p.contrat}`}
                  onClick={() => envoyer({ assureur: p.assureur, contrat: p.contrat, origine: p.source })}
                >
                  Ajouter
                </Btn>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-meta text-muted">Contrat introuvable : créez-le à la main.</span>
        <div className="flex flex-wrap gap-2">
          <input
            aria-label="Nouvel assureur"
            value={nouvelAssureur}
            onChange={(e) => setNouvelAssureur(e.target.value)}
            placeholder="Assureur"
            className="h-9 px-3 rounded-lg border border-line bg-paper text-body"
          />
          <input
            aria-label="Nom du contrat"
            value={nom}
            onChange={(e) => setNom(e.target.value)}
            placeholder="Nom du contrat"
            className="h-9 px-3 rounded-lg border border-line bg-paper text-body"
          />
          <Btn
            size="sm"
            variant="outline"
            disabled={envoi || !nouvelAssureur.trim() || !nom.trim()}
            onClick={() => envoyer({ assureur: nouvelAssureur, contrat: nom, origine: "manuel" })}
          >
            Créer le contrat
          </Btn>
        </div>
        {existe && (
          <p className="text-meta text-ink flex flex-wrap items-center gap-2" aria-live="polite">
            <span>
              Ce contrat existe dans le catalogue : {existe.contrat} ({existe.assureur}).
            </span>
            <Btn
              size="sm"
              variant="outline"
              disabled={envoi}
              onClick={() => envoyer({ assureur: existe.assureur, contrat: existe.contrat, origine: existe.source })}
            >
              L&apos;ajouter
            </Btn>
          </p>
        )}
        {erreur && <p className="text-meta text-danger">{erreur}</p>}
      </div>
    </div>
  );
}
