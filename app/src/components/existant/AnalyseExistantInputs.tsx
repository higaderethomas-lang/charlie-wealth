"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Card } from "@/components/ui/Card";
import { Btn } from "@/components/ui/Btn";
import { PageShell } from "@/components/ui/Page";
import { Upload, X, AlertTriangle } from "@/components/ui/icons";
import { SectionCard } from "@/components/ui/FormSection";
import { RISK_LABEL, type RiskProfile, type PerteMax } from "@/lib/clientProfile";
import { sriBandLabel } from "@/lib/profileToConstraints";
import { FundAdder } from "@/components/portfolio/FundAdder";
import { reconcileTotal, type ReleveApiPosition as ApiPosition } from "@/lib/releve";
import { parsePortfolioParams } from "@/lib/portfolio";
import { loadReleveHandoff } from "@/lib/releveHandoff";
import {
  useAnalyse, estPortefeuilleType, EUR, NUM_INPUT, type Releve,
} from "@/components/existant/AnalyseExistantContext";
import { ScrollX } from "@/components/ui/ScrollX";

// Simulateur « Analyser un portefeuille », étape de dépôt : relevés → validation
// des positions → bouton « Analyser ». Le calcul produit la synthèse (contexte)
// puis redirige vers la page resultat, entièrement dédiée au diagnostic.
//
// En-tête d'un simulateur ouvert, comme les autres : retour au catalogue, puis
// le titre du simulateur hors carte. Le grand titre de l'onglet appartient au
// catalogue, il ne se répète pas ici.
export function AnalyseExistantInputs() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    releves, setReleves, busy, analysing, error,
    setReportTarget, reportBusy,
    consolidated, ignorees, onFiles, onReportFile, updateAmount, removeLine, removeReleve,
    manualContract, setContractFees, clientRisk, setClientRisk, perteMax, setPerteMax,
    enrichPosition, addFund, analyse,
  } = useAnalyse();

  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const reportInput = useRef<HTMLInputElement>(null);
  // Rien n'a encore été apporté : l'écran calcule, mais sur un exemple.
  const typeSeul = estPortefeuilleType(releves);

  // Dépôt du document d'un fonds hors catalogue : mémorise la cible puis ouvre
  // le sélecteur de fichier (le travail est fait dans le contexte, onReportFile).
  function pickReport(rid: string, isin: string | null) {
    setReportTarget({ rid, isin });
    reportInput.current?.click();
  }

  // Préremplissage par lien profond : /simulateurs/analyse-portefeuille?isins=&weights=&montant=
  // (bouton « Analyser » du simulateur de frais) ou relais d'un relevé parsé
  // (sessionStorage). On ne rejoue qu'une fois, et jamais si un dépôt est déjà
  // présent (cache restauré ou navigation retour). Le portefeuille type, lui,
  // ne fait pas obstacle : un lien entrant porte de vrais supports, il le remplace.
  const preloaded = useRef(false);
  useEffect(() => {
    if (preloaded.current || (releves.length > 0 && !estPortefeuilleType(releves))) return;
    const handoff = loadReleveHandoff(searchParams.get("handoff"));
    if (handoff && handoff.length > 0) {
      preloaded.current = true;
      setReleves(handoff.map((r) => ({ ...r, warning: undefined })));
      return;
    }
    const holdings = parsePortfolioParams(searchParams.get("isins"), searchParams.get("weights"));
    if (holdings.length === 0) return;
    preloaded.current = true;
    const montant = Number(searchParams.get("montant"));
    const hasMontant = Number.isFinite(montant) && montant > 0;
    const rid = "import-lien";
    const positions: ApiPosition[] = holdings.map((h) => ({
      isin: h.isin,
      label: "",
      amount: hasMontant ? Math.round((montant * h.weight) / 100) : null,
      known: true,
      name: h.isin,
      ter: null,
      sri: null,
    }));
    setReleves([{
      id: rid,
      fileName: "Supports importés",
      positions,
      matches: [],
      chosen: -1,
      documentTotal: hasMontant ? Math.round(montant) : null,
    }]);
    for (const h of holdings) enrichPosition(rid, h.isin);
  }, [searchParams, releves.length, setReleves, enrichPosition]);

  async function runAnalyse() {
    const ok = await analyse();
    if (!ok) return;
    router.push("/analyse/resultat");
  }

  return (
    <PageShell>
      {/* L'action tient sur la ligne du titre, comme « Construire » en tête des
          blocs de l'atelier : reléguée en pied de page, on ne la trouvait qu'après
          avoir dépassé tout le dépôt. Elle est là dès l'ouverture depuis que le
          portefeuille type l'accompagne ; la garde `releves.length > 0` ne parle
          plus que du cas où l'on a tout retiré à la main, où elle annoncerait
          une action qu'aucun contenu ne permet. */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h2 className="text-title-lg text-ink">Analyser un portefeuille</h2>
        {releves.length > 0 && (
          <div className="flex items-center gap-3 flex-wrap">
            {consolidated.length < 2 && (
              <span className="inline-flex items-center gap-1.5 text-meta text-muted">
                <AlertTriangle size={12} className="text-muted-2" />
                2 supports valorisés minimum
              </span>
            )}
            <Btn
              type="button"
              variant="primary"
              size="md"
              loading={analysing}
              disabled={consolidated.length < 2}
              onClick={() => void runAnalyse()}
            >
              {analysing ? "Analyse en cours…" : "Analyser"}
            </Btn>
          </div>
        )}
      </div>

      {/* ── Dépôt des relevés (glisser-déposer PDF / Excel / CSV) ── */}
      <input
        ref={fileInput}
        type="file"
        accept=".pdf,.csv,.xlsx,.xls,application/pdf,text/csv"
        multiple
        className="hidden"
        data-testid="releve-input"
        onChange={(e) => {
          const files = e.target.files;
          void onFiles(files).finally(() => { if (fileInput.current) fileInput.current.value = ""; });
        }}
      />
      {/* Dépôt du document d'un fonds hors catalogue (un seul PDF à la fois). */}
      <input
        ref={reportInput}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        data-testid="report-input"
        onChange={(e) => {
          const files = e.target.files;
          void onReportFile(files).finally(() => { if (reportInput.current) reportInput.current.value = ""; });
        }}
      />
      {busy ? (
        <div className="flex flex-col items-center justify-center gap-4 py-20 mb-6">
          <div className="w-12 h-12 rounded-full border-2 border-accent border-t-transparent animate-spin" />
          <p className="text-body font-medium text-ink-2">Lecture en cours…</p>
        </div>
      ) : (
        <div
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void onFiles(e.dataTransfer.files);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onClick={() => fileInput.current?.click()}
          /* Une fois des relevés déposés, la zone n'est plus le sujet de l'écran :
             elle reste ouverte pour en ajouter, mais cède la hauteur aux positions
             à vérifier, qui sont le vrai travail. */
          className={`relative flex items-center justify-center gap-4 rounded-2xl border-2 border-dashed transition-colors cursor-pointer px-8 text-center mb-6 ${
            releves.length > 0 ? "py-5" : "flex-col py-16"
          } ${
            dragging
              ? "border-accent bg-accent-soft/30"
              : "border-line bg-paper hover:border-accent/40 hover:bg-paper-2"
          }`}
        >
          <div className={`rounded-2xl flex items-center justify-center shrink-0 transition-colors ${
            releves.length > 0 ? "w-9 h-9" : "w-14 h-14"
          } ${dragging ? "bg-accent/20" : "bg-paper-2 border border-line"}`}>
            <Upload size={releves.length > 0 ? 16 : 24} className={dragging ? "text-accent" : "text-muted"} />
          </div>
          {/* « Un autre » suppose un premier : tant que seul le portefeuille type
              est là, rien n'a été déposé, et les formats restent à dire. */}
          <div className={releves.length > 0 ? "text-left" : ""}>
            <p className={`font-medium text-ink-2 ${releves.length > 0 ? "text-body" : "text-body-lg"}`}>
              {dragging
                ? "Relâchez pour analyser"
                : releves.length > 0 && !typeSeul
                  ? "Déposer un autre relevé"
                  : "Déposez les relevés du client"}
            </p>
            {(releves.length === 0 || typeSeul) && (
              <p className="text-caption text-muted-2 mt-1">PDF · Excel · CSV</p>
            )}
          </div>
          {/* Sur un téléphone, « déposez » nomme un geste qui n'existe pas : il
              n'y a pas de glisser-déposer, et la zone ne montrait rien à toucher.
              Le bouton rend l'action visible, comme sur les deux autres surfaces
              de dépôt du produit (accueil public, profil client). Il est aussi le
              seul chemin au clavier : la zone reste un div de glisser-déposer.
              `stopPropagation` sinon le clic remonte au div et ouvre deux fois
              le sélecteur de fichiers. */}
          {!dragging && (
            <Btn
              variant="outline"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                fileInput.current?.click();
              }}
            >
              Parcourir
            </Btn>
          )}
        </div>
      )}
      {error && <p className="text-caption text-danger -mt-3 mb-6">{error}</p>}

      {/* 🛑 Un montant négatif était SILENCIEUSEMENT écarté du portefeuille
          consolidé : l'écran annonçait « 5 supports » et un patrimoine amputé
          pour un relevé qui en montrait 6, la valeur négative toujours à
          l'écran. Un conseiller ne voit pas qu'une ligne a quitté son analyse.
          On le dit, et on nomme la ligne. */}
      {ignorees.length > 0 && (
        <p role="alert" className="text-caption text-danger -mt-3 mb-6">
          Montant{ignorees.length > 1 ? "s" : ""} négatif{ignorees.length > 1 ? "s" : ""} sur{" "}
          {ignorees.map((p) => p.name).join(", ")} : {ignorees.length > 1 ? "ces lignes sont exclues" : "la ligne est exclue"}{" "}
          de l&apos;analyse.
        </p>
      )}

      {/* ── Validation par relevé ── */}
      {releves.map((r) => (
        <Card key={r.id} className="p-5 mb-4" data-testid="releve-card">
          <div className="flex items-start justify-between gap-3 mb-3">
            <div>
              {/* h3 : le titre de l'écran est le nom du simulateur au-dessus. */}
              <h3 className="text-body font-semibold text-ink">{r.fileName}</h3>
              {r.warning && <p className="text-caption text-warn mt-0.5">{r.warning}</p>}
            </div>
            <button
              type="button"
              onClick={() => removeReleve(r.id)}
              aria-label={`Retirer ${r.fileName}`}
              className="inline-flex items-center justify-center rounded-md p-1 text-muted transition-colors hover:bg-danger/10 hover:text-danger"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Le nom d'un fonds ne se plie pas à 375 px : sans plancher, la colonne
              Support se cassait en un mot par ligne pendant que l'ISIN et le
              montant gardaient leur place. Le tableau défile, comme les autres
              tableaux denses du produit. */}
          {r.positions.length > 0 && (
            <ScrollX>
              <table className="w-full min-w-[520px] text-caption">
                <thead>
                  <tr className="text-left text-muted border-b border-line-soft">
                    <th className="py-1.5 pr-3 font-medium">Support</th>
                    <th className="py-1.5 pr-3 font-medium">ISIN</th>
                    <th className="py-1.5 pr-3 font-medium text-right">Montant (€)</th>
                    <th className="py-1.5 w-8" />
                  </tr>
                </thead>
                <tbody>
                  {r.positions.map((p) => (
                    <tr key={p.isin} className="border-b border-line-soft/60">
                      <td className={`py-1.5 pr-3 ${p.known ? "text-ink" : "text-muted line-through"}`}>
                        {p.name ?? p.label ?? "-"}
                        {/* Rattaché par son nom (ISIN absent du relevé) : à contrôler. */}
                        {p.matchedBy === "name" && (
                          <span
                            className="ml-1.5 no-underline align-middle text-muted"
                            title={`Rattaché par son nom, l'ISIN ne figurait pas sur le relevé${
                              p.confidence != null ? ` (proximité ${Math.round(p.confidence * 100)} %)` : ""
                            }. Vérifiez qu'il s'agit du bon fonds.`}
                          >
                            à vérifier
                          </span>
                        )}
                        {!p.known && (
                          <span
                            className="ml-1 no-underline"
                            title={
                              p.matchedBy === "external"
                                ? "Fonds identifié via une source externe (AMF GECO / justETF). Déposez son DIC pour l'analyser en entier."
                                : undefined
                            }
                          >
                            ({p.matchedBy === "external" ? "identifié, hors catalogue" : "hors catalogue"})
                          </span>
                        )}
                        {p.viaReporting && (
                          <span
                            className="ml-1.5 inline-flex items-center rounded-full border border-accent-soft bg-accent-tint px-1.5 py-px text-caption font-medium text-accent-ink align-middle"
                            title="Nom, frais et SRI lus dans le document déposé"
                          >
                            Reporting
                          </span>
                        )}
                        {!p.known && (
                          <button
                            type="button"
                            onClick={() => pickReport(r.id, p.isin)}
                            disabled={reportBusy !== null}
                            className="ml-2 no-underline text-accent-ink underline-offset-2 hover:underline disabled:opacity-50"
                            data-testid={`report-btn-${p.isin}`}
                          >
                            {reportBusy === `${r.id}:${p.isin}` ? "Analyse…" : "Déposer son DIC/reporting"}
                          </button>
                        )}
                      </td>
                      <td className="py-1.5 pr-3 font-mono text-muted">{p.isin}</td>
                      <td className="py-1.5 pr-3 text-right">
                        {/* Un montant négatif est écarté du calcul : la ligne le
                            dit ici, à l'endroit où il a été tapé, et la synthèse
                            sous le tableau le récapitule. Le refuser à la frappe
                            reviendrait à réécrire la saisie en douce. */}
                        <input
                          type="number"
                          min={0}
                          value={p.amount ?? ""}
                          placeholder="-"
                          aria-label={`Montant ${p.isin}`}
                          aria-invalid={p.amount !== null && p.amount < 0}
                          onChange={(e) =>
                            updateAmount(r.id, p.isin, e.target.value === "" ? null : Number(e.target.value))
                          }
                          className={`w-28 text-right tabular-nums rounded-md border bg-paper px-2 py-1 focus:outline-none ${
                            p.amount !== null && p.amount < 0
                              ? "border-danger text-danger focus:border-danger"
                              : "border-line-field focus:border-accent"
                          } ${NUM_INPUT}`}
                        />
                      </td>
                      <td className="py-1.5 text-right">
                        <button
                          type="button"
                          onClick={() => removeLine(r.id, p.isin)}
                          aria-label={`Retirer ${p.isin}`}
                          className="inline-flex items-center justify-center rounded-md p-1 text-muted transition-colors hover:bg-danger/10 hover:text-danger"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollX>
          )}

          {/* Contrôle de cohérence : somme des lignes vs total imprimé sur le relevé. */}
          <ReconciliationBadge releve={r} />

          {/* Un fonds a échappé à l'extraction ? Recherche directe dans la base. */}
          <div className="mt-3 max-w-md" data-testid="fund-adder">
            <FundAdder
              onAdd={(isin, name) => addFund(r.id, isin, name)}
              existing={new Set(r.positions.map((p) => p.isin))}
            />
            <button
              type="button"
              onClick={() => pickReport(r.id, null)}
              disabled={reportBusy !== null}
              className="mt-1.5 text-caption text-muted hover:text-accent-ink transition-colors underline underline-offset-2 disabled:opacity-50"
              data-testid="report-adder"
            >
              {reportBusy === `${r.id}:+`
                ? "Analyse du document…"
                : "Fonds introuvable ? Déposez son DIC ou son reporting"}
            </button>
          </div>
        </Card>
      ))}

      {/* ── Profil MIF du client : saisie optionnelle ──
          R6 compare le risque RÉEL du portefeuille à la bande du profil déclaré.
          🛑 Il faut une déclaration : comparer le SRI au profil qu'on déduit du
          SRI serait une tautologie, la règle ne pourrait jamais se déclencher.
          Sans saisie, le diagnostic reste muet. */}
      {releves.length > 0 && (
        <div className="mb-6">
          <SectionCard title="Profil du client" filled={clientRisk != null || perteMax != null}>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(RISK_LABEL) as RiskProfile[]).map((r) => {
                const actif = clientRisk === r;
                return (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={actif}
                    onClick={() => setClientRisk(actif ? null : r)}
                    className={`rounded-full border px-3 py-1 text-caption transition-colors ${
                      actif
                        ? "border-accent bg-accent-soft text-ink"
                        : "border-line-field text-muted hover:border-accent/50"
                    }`}
                  >
                    {RISK_LABEL[r]}
                    <span className="ml-1.5 text-muted tabular-nums">{sriBandLabel(r)}</span>
                  </button>
                );
              })}
            </div>
            {/* Perte maximale acceptée (questionnaire MIF) : ancre R9 sur une
                DÉCLARATION du client. Il n'existe pas de barème profil → perte
                dans ce projet, et en inventer un ferait juger un portefeuille
                sur une règle que personne n'a choisie. */}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-caption text-muted">Perte maximale acceptée</span>
              {(["5", "10", "20", "30", "illimitee"] as PerteMax[]).map((v) => {
                const actif = perteMax === v;
                return (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={actif}
                    onClick={() => setPerteMax(actif ? null : v)}
                    className={`rounded-full border px-3 py-1 text-caption tabular-nums transition-colors ${
                      actif
                        ? "border-accent bg-accent-soft text-ink"
                        : "border-line-field text-muted hover:border-accent/50"
                    }`}
                  >
                    {v === "illimitee" ? "Illimitée" : `${v} %`}
                  </button>
                );
              })}
            </div>
          </SectionCard>
        </div>
      )}

      {/* ── Frais du/des contrat(s) : saisie manuelle optionnelle ──
          Plus d'auto-détection (souvent fausse, et un reporting agrège plusieurs
          contrats). L'analyse est centrée investissement ; le CGP renseigne les
          frais s'il veut le coût client complet et la rémunération cabinet. */}
      {releves.length > 0 && (
        <div className="mb-6">
          <SectionCard
            title="Frais du contrat"
            filled={manualContract.feePct != null || manualContract.entryPct != null}
          >
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            <label className="text-caption text-muted">
              Frais de gestion (%/an)
              <input
                type="number"
                min={0}
                step={0.1}
                value={manualContract.feePct ?? ""}
                placeholder="-"
                onChange={(e) =>
                  setContractFees({ feePct: e.target.value === "" ? null : Number(e.target.value) })
                }
                className={`block mt-1 w-32 text-right tabular-nums rounded-md border border-line-field bg-paper px-2 py-1 focus:outline-none focus:border-accent ${NUM_INPUT}`}
              />
            </label>
            <label className="text-caption text-muted">
              Frais d&apos;entrée (%)
              <input
                type="number"
                min={0}
                step={0.1}
                value={manualContract.entryPct ?? ""}
                placeholder="-"
                onChange={(e) =>
                  setContractFees({ entryPct: e.target.value === "" ? null : Number(e.target.value) })
                }
                className={`block mt-1 w-32 text-right tabular-nums rounded-md border border-line-field bg-paper px-2 py-1 focus:outline-none focus:border-accent ${NUM_INPUT}`}
              />
            </label>
          </div>
          </SectionCard>
        </div>
      )}

    </PageShell>
  );
}

/**
 * Badge de réconciliation : la somme des montants du relevé doit retrouver le
 * total imprimé sur le document. Vert = extraction fiable ; orange = il manque
 * des lignes, avec l'écart chiffré pour guider la saisie.
 */
function ReconciliationBadge({ releve }: { releve: Releve }) {
  const sum = releve.positions.reduce(
    (s, p) => s + (Number.isFinite(p.amount) ? (p.amount as number) : 0),
    0,
  );
  const rec = reconcileTotal(sum, releve.documentTotal);
  if (!rec) return null;
  if (rec.status === "ok") {
    return (
      <p className="mt-3 text-caption text-ok" data-testid="reconciliation-ok">
        ✓ Total réconcilié avec le relevé ({EUR.format(rec.total)})
      </p>
    );
  }
  return (
    <p
      className="mt-3 inline-flex items-center gap-1.5 text-caption text-danger tabular-nums"
      data-testid="reconciliation-gap"
      title={`Total relevé ${EUR.format(rec.total)}. Il manque probablement des lignes (fonds en euros sans code ISIN, support non extrait) : complétez avec la barre d'ajout ou corrigez les montants.`}
    >
      <AlertTriangle size={12} className="shrink-0" />
      Écart de {EUR.format(Math.abs(rec.diff))} avec le relevé
    </p>
  );
}
