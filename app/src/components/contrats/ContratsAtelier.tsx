"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Workbench, BlockHeader } from "@/components/ui/Workbench";
import { PromptBox } from "@/components/ui/PromptBox";
import { Card } from "@/components/ui/Card";
import { Chip } from "@/components/ui/Chip";
import { Tag } from "@/components/ui/Tag";
import { Btn } from "@/components/ui/Btn";
import { ScrollX } from "@/components/ui/ScrollX";
import { EmptyState } from "@/components/ui/EmptyState";
import { fmtFees, fmtSharpe, pct } from "@/lib/format";
import type { ContratLigne, Enveloppe } from "@/lib/contrats/donnees";
import {
  EXEMPLES_CONTRATS,
  LIBELLE_ENVELOPPE,
  LIBELLE_TRI,
  demandeVide,
  filtrerContrats,
  lireDemandeContrat,
  pastillesDemande,
  type DemandeContrat,
  type Tri,
} from "@/lib/contrats/demande";
import { cheminComparaison, cheminContrat } from "@/lib/contrats/libelles";
import type { ContratGamme, Proposition } from "@/lib/gamme/donnees";
import { PastillesAssureurs } from "@/components/gamme/PastillesAssureurs";
import { MaGamme } from "@/components/gamme/MaGamme";
import { AjouterContrat } from "@/components/gamme/AjouterContrat";
import { posterContrat } from "@/components/gamme/libelles";

const PAR_PAGE = 40;
/** Où l'on garde la liste telle qu'on l'a laissée (clé de travail, cf. lib/dossier). */
export const CLE_LISTE = "charlie_contrats_liste";
const MAX_COMPARAISON = 3;
const ENVELOPPES: Enveloppe[] = ["av", "capi", "per", "pea"];
const TRIS: Tri[] = ["supports", "sharpe", "perf", "vol", "frais", "fondsEuros"];

/**
 * L'état de l'écran vit dans l'adresse : `q` (la phrase), `env`, `lux`, `tri`, `vue`
 * (gamme ou catalogue) et `assureurs` (pastilles, séparées par des virgules).
 * Revenir d'une fiche contrat retrouve donc la liste telle qu'on l'a laissée,
 * sans stockage à classer.
 */
function lireEtat(sp: URLSearchParams) {
  const tri = sp.get("tri");
  const env = sp.get("env");
  return {
    q: sp.get("q") ?? "",
    env: (ENVELOPPES as string[]).includes(env ?? "") ? (env as Enveloppe) : null,
    lux: sp.get("lux") === "1",
    tri: (TRIS as string[]).includes(tri ?? "") ? (tri as Tri) : null,
    vue: sp.get("vue") === "gamme" || sp.get("vue") === "catalogue" ? (sp.get("vue") as "gamme" | "catalogue") : null,
    assureurs: (sp.get("assureurs") ?? "").split(",").filter(Boolean),
  };
}

type Cle = "q" | "env" | "lux" | "tri" | "vue" | "assureurs";

export function ContratsAtelier({
  lignes,
  gamme = [],
  propositions = [],
}: {
  lignes: ContratLigne[];
  gamme?: ContratGamme[];
  propositions?: Proposition[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const etat = lireEtat(new URLSearchParams(sp.toString()));
  const [saisie, setSaisie] = useState(etat.q);
  const [page, setPage] = useState(1);
  const [choix, setChoix] = useState<string[]>([]);
  const [ajout, setAjout] = useState(false);
  const [envoi, setEnvoi] = useState<string | null>(null);
  // Une gamme vide n'a rien à montrer : le catalogue s'ouvre par défaut.
  const vue = etat.vue ?? (gamme.length > 0 ? "gamme" : "catalogue");
  const dansGamme = useMemo(() => new Set(gamme.map((g) => g.cle)), [gamme]);

  // Revenir sur l'onglet sans réglage dans l'adresse retrouve la liste laissée.
  // Une seule fois, au montage : ensuite l'adresse fait foi et on la recopie.
  const restauree = useRef(false);
  const courant = sp.toString();
  useEffect(() => {
    if (!restauree.current) {
      restauree.current = true;
      if (!courant) {
        let garde: string | null = null;
        try {
          garde = sessionStorage.getItem(CLE_LISTE);
        } catch {}
        if (garde) {
          const g = lireEtat(new URLSearchParams(garde));
          setSaisie(g.q);
          router.replace(`${pathname}?${garde}`, { scroll: false });
          return;
        }
      }
    }
    try {
      if (courant) sessionStorage.setItem(CLE_LISTE, courant);
      else sessionStorage.removeItem(CLE_LISTE);
    } catch {}
  }, [courant]); // eslint-disable-line react-hooks/exhaustive-deps

  const assureurs = useMemo(() => [...new Set(lignes.map((l) => l.assureur))], [lignes]);
  const lue = useMemo(() => lireDemandeContrat(etat.q, assureurs), [etat.q, assureurs]);
  // Les pastilles de l'écran l'emportent sur la phrase : on les règle après l'avoir lue.
  const demande: DemandeContrat = {
    ...lue,
    ...(etat.env ? { enveloppe: etat.env } : {}),
    ...(etat.lux ? { luxembourg: true } : {}),
    ...(etat.tri ? { tri: etat.tri } : {}),
  };
  const filtres = useMemo(() => filtrerContrats(lignes, demande), [lignes, JSON.stringify(demande)]); // eslint-disable-line react-hooks/exhaustive-deps
  const assureursVue = useMemo(
    () =>
      [...new Set((vue === "gamme" ? gamme : filtres).map((c) => c.assureur))].sort((a, b) => a.localeCompare(b, "fr")),
    [vue, gamme, filtres],
  );
  const parAssureur = <T extends { assureur: string }>(l: T[]) =>
    etat.assureurs.length ? l.filter((c) => etat.assureurs.includes(c.assureur)) : l;
  const resultat = parAssureur(filtres);
  const gammeVisible = parAssureur(gamme);
  const visibles = resultat.slice(0, page * PAR_PAGE);

  function poser(maj: Partial<Record<Cle, string | null>>) {
    const n = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(maj)) {
      if (v === null || v === "") n.delete(k);
      else n.set(k, v);
    }
    setPage(1);
    const s = n.toString();
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  }

  function soumettre() {
    // Une nouvelle phrase repart de zéro : les pastilles posées pour l'ancienne n'ont plus lieu d'être.
    poser({ q: saisie.trim(), env: null, lux: null, tri: null });
  }

  function reinitialiser() {
    setSaisie("");
    setChoix([]);
    poser({ q: null, env: null, lux: null, tri: null, assureurs: null });
  }

  async function ajouterDuCatalogue(c: ContratLigne) {
    setEnvoi(c.key);
    try {
      const r = await posterContrat({ assureur: c.assureur, contrat: c.contrat, origine: "catalogue" });
      if (r.ok) router.refresh();
    } finally {
      setEnvoi(null);
    }
  }

  const basculer = (key: string) =>
    setChoix((c) => (c.includes(key) ? c.filter((k) => k !== key) : c.length < MAX_COMPARAISON ? [...c, key] : c));

  const travail =
    etat.q !== "" || etat.env !== null || etat.lux || etat.tri !== null || etat.assureurs.length > 0 || choix.length > 0;
  const pastilles = etat.q ? pastillesDemande(lue) : [];

  return (
    <Workbench
      word="contrat"
      onReset={travail ? reinitialiser : undefined}
      prompt={
        <PromptBox
          value={saisie}
          onChange={setSaisie}
          onSubmit={soumettre}
          placeholder={EXEMPLES_CONTRATS}
          action="Rechercher"
          ariaLabel="Décrire le contrat recherché"
        />
      }
      under={
        etat.q ? (
          <div className="mt-3 flex flex-wrap items-center gap-2" aria-live="polite">
            {demandeVide(lue) ? (
              <p className="text-meta text-muted">
                Rien de lisible dans cette phrase. Essayez une enveloppe, un assureur, un plafond de frais.
              </p>
            ) : (
              pastilles.map((p) => <Tag key={p} label={p} />)
            )}
          </div>
        ) : null
      }
    >
      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Vue">
            <Chip active={vue === "gamme"} aria-pressed={vue === "gamme"} onClick={() => poser({ vue: "gamme" })}>
              {`Ma gamme (${gamme.length})`}
            </Chip>
            <Chip
              active={vue === "catalogue"}
              aria-pressed={vue === "catalogue"}
              onClick={() => poser({ vue: "catalogue" })}
            >
              Catalogue
            </Chip>
          </div>
          <Btn variant="outline" size="sm" onClick={() => setAjout((a) => !a)} aria-expanded={ajout}>
            Ajouter un contrat
          </Btn>
        </div>
        {ajout && (
          <AjouterContrat
            propositions={propositions}
            gamme={gamme}
            onAjoute={() => {
              setAjout(false);
              router.refresh();
            }}
          />
        )}
        <div className="mb-4">
          <PastillesAssureurs
            assureurs={assureursVue}
            choisis={etat.assureurs}
            onChange={(next) => poser({ assureurs: next.length ? next.join(",") : null })}
          />
        </div>
        {vue === "gamme" ? (
          <MaGamme gamme={gammeVisible} lignes={lignes} />
        ) : (
        <>
        <BlockHeader title={`${resultat.length} contrat${resultat.length > 1 ? "s" : ""}`}>
          {choix.length >= 2 ? (
            <Link
              href={cheminComparaison(choix)}
              className="inline-flex items-center h-9 px-4 rounded-lg bg-ink text-paper text-body font-medium hover:bg-ink-strong transition-colors active:translate-y-px"
            >
              Comparer ({choix.length})
            </Link>
          ) : (
            <span className="text-meta text-muted">
              {choix.length === 1 ? "Cochez un second contrat pour comparer" : "Cochez jusqu'à trois contrats pour les comparer"}
            </span>
          )}
        </BlockHeader>

        <div className="flex flex-col gap-3 mb-5">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Enveloppe">
            <Chip active={!demande.enveloppe} onClick={() => poser({ env: null })} aria-pressed={!demande.enveloppe}>
              Toutes
            </Chip>
            {ENVELOPPES.map((e) => (
              <Chip
                key={e}
                active={demande.enveloppe === e}
                aria-pressed={demande.enveloppe === e}
                onClick={() => poser({ env: demande.enveloppe === e && etat.env ? null : e })}
              >
                {LIBELLE_ENVELOPPE[e]}
              </Chip>
            ))}
            <span className="w-px h-5 bg-line mx-1" aria-hidden />
            <Chip
              active={Boolean(demande.luxembourg)}
              aria-pressed={Boolean(demande.luxembourg)}
              onClick={() => poser({ lux: etat.lux ? null : "1" })}
            >
              Luxembourg
            </Chip>
          </div>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Trier par">
            <span className="text-meta text-muted mr-1">Trier par</span>
            {TRIS.map((t) => (
              <Chip
                key={t}
                active={(demande.tri ?? "supports") === t}
                aria-pressed={(demande.tri ?? "supports") === t}
                onClick={() => poser({ tri: t === "supports" ? null : t })}
              >
                {LIBELLE_TRI[t]}
              </Chip>
            ))}
          </div>
        </div>

        {resultat.length === 0 ? (
          <EmptyState
            title={lignes.length === 0 ? "Aucun contrat dans votre base." : "Aucun contrat ne répond à ces critères."}
            hint={
              lignes.length === 0
                ? "Les contrats apparaissent quand vos fonds déposés portent leur référencement chez les assureurs."
                : "Un critère chiffré écarte les contrats dont la donnée manque."
            }
            action={
              lignes.length === 0 ? (
                <Link href="/reglages" className="text-body text-accent font-medium underline underline-offset-2">
                  Déposer vos fonds
                </Link>
              ) : (
                <Btn variant="outline" size="sm" onClick={reinitialiser}>
                  Réinitialiser
                </Btn>
              )
            }
          />
        ) : (
          <>
            <ScrollX>
              <table className="w-full min-w-[860px] text-meta tabular-nums">
                <caption className="sr-only">
                  Contrats, avec les médianes à 3 ans des unités de compte de chaque contrat
                </caption>
                <thead>
                  <tr className="text-left text-muted border-b border-line">
                    <th className="py-2 pr-2 w-8 font-medium">
                      <span className="sr-only">Comparer</span>
                    </th>
                    <th className="py-2 pr-4 font-medium">Contrat</th>
                    <th className="py-2 px-2 font-medium text-right whitespace-nowrap">Supports</th>
                    <th className="py-2 px-2 font-medium text-right whitespace-nowrap" title="Frais annuels de gestion sur les unités de compte">
                      Gestion UC
                    </th>
                    <th className="py-2 px-2 font-medium text-right whitespace-nowrap">Entrée</th>
                    <th className="py-2 px-2 font-medium text-right whitespace-nowrap">Fonds euros</th>
                    <th className="py-2 px-2 font-medium text-right whitespace-nowrap" title="Médiane des performances annualisées à 3 ans des unités de compte">
                      Perf. 3 ans
                    </th>
                    <th className="py-2 px-2 font-medium text-right whitespace-nowrap" title="Médiane des volatilités à 3 ans des unités de compte">
                      Vol. 3 ans
                    </th>
                    <th className="py-2 pl-2 font-medium text-right whitespace-nowrap" title="Médiane des ratios de Sharpe à 3 ans des unités de compte">
                      Sharpe 3 ans
                    </th>
                    <th className="py-2 pl-4 font-medium text-right whitespace-nowrap">
                      <span className="sr-only">Ma gamme</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibles.map((c) => {
                    const coche = choix.includes(c.key);
                    const plein = !coche && choix.length >= MAX_COMPARAISON;
                    return (
                      <tr key={c.key} className="border-b border-line-soft hover:bg-paper-2 transition-colors">
                        <td className="py-2.5 pr-2">
                          <input
                            type="checkbox"
                            checked={coche}
                            disabled={plein}
                            onChange={() => basculer(c.key)}
                            aria-label={`Comparer ${c.contrat}`}
                            className="w-4 h-4 accent-[var(--color-accent)] disabled:opacity-40"
                          />
                        </td>
                        <td className="py-2.5 pr-4">
                          <Link href={cheminContrat(c.key)} className="group block min-w-0">
                            <span className="block text-body text-ink font-medium group-hover:text-accent transition-colors">
                              {c.contrat}
                            </span>
                            <span className="block text-meta text-muted">
                              {c.assureur}
                              {c.luxembourg ? " · Luxembourg" : ""}
                              {" · "}
                              {c.enveloppes.map((e) => LIBELLE_ENVELOPPE[e]).join(", ")}
                            </span>
                          </Link>
                        </td>
                        <td className="py-2.5 px-2 text-right text-ink">{c.supports}</td>
                        <td className="py-2.5 px-2 text-right text-ink">{fmtFees(c.fraisGestionUc)}</td>
                        <td className="py-2.5 px-2 text-right text-ink">{fmtFees(c.fraisEntree)}</td>
                        <td className="py-2.5 px-2 text-right text-ink">{pct(c.fondsEurosTaux)}</td>
                        <td className={`py-2.5 px-2 text-right ${ton(c.perf3)}`}>{pct(c.perf3, true)}</td>
                        <td className="py-2.5 px-2 text-right text-ink">{pct(c.vol3)}</td>
                        <td className="py-2.5 pl-2 text-right text-ink font-medium">{fmtSharpe(c.sharpe3)}</td>
                        <td className="py-2.5 pl-4 text-right whitespace-nowrap">
                          {dansGamme.has(c.key) ? (
                            <span className="text-meta text-muted">Dans ma gamme</span>
                          ) : (
                            <Btn
                              variant="ghost"
                              size="sm"
                              disabled={envoi === c.key}
                              aria-label={`Ajouter ${c.contrat} à ma gamme`}
                              onClick={() => ajouterDuCatalogue(c)}
                            >
                              Ajouter
                            </Btn>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ScrollX>
            {resultat.length > visibles.length && (
              <div className="mt-4 flex justify-center">
                <Btn variant="ghost" size="sm" onClick={() => setPage((p) => p + 1)}>
                  Afficher {Math.min(PAR_PAGE, resultat.length - visibles.length)} de plus
                </Btn>
              </div>
            )}
          </>
        )}
        </>
        )}
      </Card>
    </Workbench>
  );
}

function ton(v: number | null): string {
  if (v === null) return "text-muted";
  return v >= 0 ? "text-ok" : "text-danger";
}
