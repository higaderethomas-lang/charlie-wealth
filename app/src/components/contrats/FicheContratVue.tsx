"use client";

import React from "react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { PageShell } from "@/components/ui/Page";
import { Card } from "@/components/ui/Card";
import { CardTitle, SectionLabel } from "@/components/ui/SectionLabel";
import { Kpi } from "@/components/ui/Kpi";
import { Chip, chipClass } from "@/components/ui/Chip";
import { Btn } from "@/components/ui/Btn";
import { ScrollX } from "@/components/ui/ScrollX";
import { ArrowLeft } from "@/components/ui/icons";
import { SpecRow } from "@/app/(app)/fonds/[isin]/SpecGrid";
import { dt, fmtFees, fmtSharpe, pct } from "@/lib/format";
import type { FicheContrat, Support } from "@/lib/contrats/donnees";
import type { ContratGamme } from "@/lib/gamme/donnees";
import { BlocListeUc } from "@/components/gamme/BlocListeUc";
import { AjouterALaGamme } from "@/components/gamme/AjouterALaGamme";
import { LIBELLE_ENVELOPPE } from "@/lib/contrats/demande";
import { cheminRechercheContrat, libelleClasse } from "@/lib/contrats/libelles";
import { construireDansContratHref } from "@/lib/portfolioSpec";
import {
  SENS_TRI,
  classesPresentes,
  colonnesRenseignees,
  meilleursParClasse,
  trierSupports,
  type TriSupport,
} from "@/lib/contrats/univers";
import { CarteRisqueRendement } from "./CarteRisqueRendement";

const PAR_PAGE = 50;

const COLONNES: { tri: TriSupport; libelle: string; titre?: string }[] = [
  { tri: "perf1", libelle: "Perf. 1 an" },
  { tri: "perf3", libelle: "Perf. 3 ans", titre: "Performance annualisée à 3 ans" },
  { tri: "perf5", libelle: "Perf. 5 ans", titre: "Performance annualisée à 5 ans" },
  { tri: "vol3", libelle: "Vol. 3 ans" },
  { tri: "sharpe3", libelle: "Sharpe 3 ans" },
  { tri: "perteMax3", libelle: "Perte max. 3 ans" },
  { tri: "frais", libelle: "Frais", titre: "Frais courants du support" },
  { tri: "retro", libelle: "Rétro.", titre: "Rétrocession au CGP" },
  { tri: "sri", libelle: "SRI" },
];

/** La colonne est-elle affichée du plus grand au plus petit ? */
const decroissant = (t: TriSupport, inverse: boolean) => (SENS_TRI[t] === "haut") !== inverse;

/** Une colonne de paires intitulé / valeur, filet entre les lignes seulement (demi-carte). */
function Lignes({ children }: { children: React.ReactNode }) {
  return <dl className="[&>*:first-child]:border-t-0">{children}</dl>;
}

/** « triés par perf. 3 ans », mais « triés par Sharpe 3 ans » et « par SRI » : un nom propre garde sa capitale. */
function enMinuscule(libelle: string): string {
  return /^(Sharpe|SRI)/.test(libelle) ? libelle : libelle.charAt(0).toLowerCase() + libelle.slice(1);
}

const fr = (n: number, d = 0) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: d }).format(n);

function valeur(s: Support, t: TriSupport): string {
  switch (t) {
    case "perf1":
    case "perf3":
    case "perf5":
      return pct(s[t], true);
    case "vol3":
    case "perteMax3":
      return pct(s[t]);
    case "sharpe3":
      return fmtSharpe(s.sharpe3);
    case "frais":
    case "retro":
      return fmtFees(s[t]);
    case "sri":
      return s.sri === null ? "-" : String(s.sri);
  }
}

function ton(s: Support, t: TriSupport): string {
  if (t === "perf1" || t === "perf3" || t === "perf5") {
    const v = s[t];
    return v === null ? "text-muted" : v >= 0 ? "text-ok" : "text-danger";
  }
  if (t === "perteMax3") return s.perteMax3 === null ? "text-muted" : "text-warn";
  if (t === "sharpe3") return "text-ink font-medium";
  return s[t] === null ? "text-muted" : "text-ink";
}

export function FicheContratVue({ c, gamme = null }: { c: FicheContrat; gamme?: ContratGamme | null }) {
  const [classe, setClasse] = useState<string | null>(null);
  const [tri, setTri] = useState<TriSupport>("sharpe3");
  const [inverse, setInverse] = useState(false);
  const [page, setPage] = useState(1);

  const classes = useMemo(() => classesPresentes(c.supportsListe), [c.supportsListe]);
  const meilleurs = useMemo(() => meilleursParClasse(c.supportsListe), [c.supportsListe]);
  const filtres = useMemo(
    () => (classe ? c.supportsListe.filter((s) => libelleClasse(s.classe) === classe) : c.supportsListe),
    [c.supportsListe, classe],
  );
  const tries = useMemo(() => trierSupports(filtres, tri, inverse), [filtres, tri, inverse]);
  const visibles = tries.slice(0, page * PAR_PAGE);
  const colonnes = useMemo(() => {
    const presentes = colonnesRenseignees(c.supportsListe, COLONNES.map((k) => k.tri));
    return COLONNES.filter((k) => presentes.includes(k.tri));
  }, [c.supportsListe]);

  const choisirTri = (t: TriSupport) => {
    if (t === tri) setInverse((v) => !v);
    else {
      setTri(t);
      setInverse(false);
    }
    setPage(1);
  };

  const fondsEuros =
    c.fondsEurosTaux === null ? null : `${pct(c.fondsEurosTaux)}${c.fondsEurosAnnee ? ` en ${c.fondsEurosAnnee}` : ""}`;

  return (
    <PageShell>
      <Link
        href="/contrats"
        className="tap-32 inline-flex items-center gap-1 text-meta text-muted hover:text-ink transition-colors w-fit mb-6"
      >
        <ArrowLeft size={14} />
        Gamme produit
      </Link>

      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-6">
        <div className="min-w-0">
          <h2 className="text-display text-ink font-medium">{c.contrat}</h2>
          <p className="mt-2 text-body text-muted">
            {c.assureur}
            {c.luxembourg ? " · Luxembourg" : ""}
            {" · "}
            {c.enveloppes.map((e) => LIBELLE_ENVELOPPE[e]).join(", ")}
            {c.ferme ? " · Fermé à la commercialisation" : ""}
          </p>
          {c.variantes.length > 0 && (
            <p className="mt-1 text-meta text-muted">
              Même univers : {c.variantes.map((v) => v.contrat).join(", ")}
            </p>
          )}
        </div>
        {!gamme && <AjouterALaGamme assureur={c.assureur} contrat={c.contrat} />}
      </div>

      {gamme && <BlocListeUc g={gamme} />}

      <div className="grid grid-cols-2 md:flex gap-3 mb-5">
        <Kpi label="Unités de compte" value={fr(c.supports)} />
        <Kpi label="Gestion UC" value={c.fraisGestionUc === null ? "-" : fmtFees(c.fraisGestionUc)} />
        <Kpi label={c.fondsEurosAnnee ? `Fonds euros ${c.fondsEurosAnnee}` : "Fonds euros"} value={pct(c.fondsEurosTaux)} />
        <Kpi label="Sharpe médian 3 ans" value={fmtSharpe(c.sharpe3)} />
      </div>

      <div className="grid md:grid-cols-2 gap-5 mb-5">
        <Card className="px-6 py-5">
          <SectionLabel spaced={false} className="mb-3">Le contrat</SectionLabel>
          <Lignes>
            <SpecRow label="Frais d'entrée" value={c.fraisEntree === null ? null : fmtFees(c.fraisEntree)} />
            <SpecRow label="Gestion UC" value={c.fraisGestionUc === null ? null : `${fmtFees(c.fraisGestionUc)} par an`} />
            <SpecRow
              label="Gestion fonds euros"
              value={c.fraisGestionFondsEuros === null ? null : `${fmtFees(c.fraisGestionFondsEuros)} par an`}
              />
            <SpecRow
              label="Arbitrage"
              value={c.fraisArbitrage === null ? c.fraisArbitrageNote : fmtFees(c.fraisArbitrage)}
            />
            <SpecRow label="Fonds euros" value={c.fondsEurosNom} />
            <SpecRow label="Taux servi" value={fondsEuros} />
            <SpecRow label="Ticket d'entrée" value={c.ticketEntree} />
            <SpecRow label="Gestion sous mandat" value={c.sousMandat === null ? null : c.sousMandat ? "Oui" : "Non"} />
          </Lignes>
          {c.termesAu && <p className="mt-3 text-caption text-muted-2">Conditions relevées le {dt(c.termesAu)}</p>}
          {c.fraisEntree === null && c.fraisGestionUc === null && c.fondsEurosTaux === null && (
            <p className="text-meta text-muted">Conditions du contrat non renseignées dans votre base.</p>
          )}
        </Card>

        <Card className="px-6 py-5">
          <SectionLabel spaced={false} className="mb-3">L&apos;assureur</SectionLabel>
          <Lignes>
            <SpecRow label="Compagnie" value={c.assureur} />
            <SpecRow label="Groupe" value={c.groupe} />
            <SpecRow label="Implantation" value={c.luxembourg ? "Luxembourg" : "France"} />
            <SpecRow label="Solvabilité II" value={c.solvabilite === null ? null : `${fr(c.solvabilite)} %`} />
            <SpecRow label="Notation" value={c.notation} />
            <SpecRow label="Provision pour participation aux bénéfices" value={c.ppb === null ? null : pct(c.ppb)} />
          </Lignes>
        </Card>
      </div>

      <Card className="px-6 py-5 mb-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3 mb-4">
          <CardTitle>Univers d&apos;unités de compte</CardTitle>
          <p className="text-meta text-muted tabular-nums">
            Médianes 3 ans : perf. {pct(c.perf3, true)} · vol. {pct(c.vol3)} · Sharpe {fmtSharpe(c.sharpe3)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 mb-5" role="group" aria-label="Classe d'actifs">
          <Chip active={classe === null} aria-pressed={classe === null} onClick={() => { setClasse(null); setPage(1); }}>
            Toutes ({fr(c.supports)})
          </Chip>
          {classes.map((k) => (
            <Chip
              key={k.classe}
              active={classe === k.classe}
              aria-pressed={classe === k.classe}
              onClick={() => { setClasse(classe === k.classe ? null : k.classe); setPage(1); }}
            >
              {k.classe} ({fr(k.n)})
            </Chip>
          ))}
        </div>
        <CarteRisqueRendement supports={filtres} classe={classe} />
      </Card>

      {meilleurs.length > 0 && !classe && (
        <Card className="px-6 py-5 mb-5">
          <CardTitle>Meilleurs Sharpe par classe</CardTitle>
          <div className="mt-4 grid sm:grid-cols-2 gap-x-10 gap-y-6">
            {meilleurs.map((g) => (
              <div key={g.classe}>
                <SectionLabel spaced={false} className="mb-2">{g.classe}</SectionLabel>
                <ol className="space-y-1">
                  {g.supports.map((s) => (
                    <li key={s.isin}>
                      <Link
                        href={`/fonds/${s.isin}`}
                        className="group flex items-baseline justify-between gap-4 py-1.5 border-t border-line-soft first:border-t-0"
                      >
                        <span className="text-meta text-ink group-hover:text-accent transition-colors truncate">{s.nom}</span>
                        <span className="text-meta tabular-nums text-muted whitespace-nowrap">
                          <span className="text-ink font-medium">{fmtSharpe(s.sharpe3)}</span> · {pct(s.perf3, true)} · vol. {pct(s.vol3)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="px-6 py-5 mb-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3 mb-4">
          <CardTitle>{classe ?? "Unités de compte"}</CardTitle>
          <p className="text-meta text-muted">{fr(filtres.length)} supports, triés par {enMinuscule(COLONNES.find((k) => k.tri === tri)?.libelle ?? "")}</p>
        </div>
        <ScrollX>
          <table className="w-full min-w-[980px] text-meta tabular-nums">
            <thead>
              <tr className="text-left text-muted border-b border-line">
                <th className="py-2 pr-4 font-medium">Support</th>
                {colonnes.map((k) => (
                  <th
                    key={k.tri}
                    className="py-2 px-2 font-medium text-right whitespace-nowrap"
                    aria-sort={tri === k.tri ? (decroissant(k.tri, inverse) ? "descending" : "ascending") : undefined}
                  >
                    <button
                      type="button"
                      title={k.titre}
                      onClick={() => choisirTri(k.tri)}
                      className={`tap-32 hover:text-ink transition-colors ${tri === k.tri ? "text-ink" : ""}`}
                    >
                      {k.libelle}
                      {tri === k.tri ? (decroissant(k.tri, inverse) ? " ↓" : " ↑") : ""}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibles.map((s) => (
                <tr key={s.isin} className="border-b border-line-soft hover:bg-paper-2 transition-colors">
                  <td className="py-2.5 pr-4 max-w-[320px]">
                    <Link href={`/fonds/${s.isin}`} className="group block min-w-0">
                      <span className="block text-ink font-medium truncate group-hover:text-accent transition-colors">{s.nom}</span>
                      <span className="block text-muted truncate">
                        {libelleClasse(s.classe)}
                        {s.gestionnaire ? ` · ${s.gestionnaire}` : ""}
                      </span>
                    </Link>
                  </td>
                  {colonnes.map((k) => (
                    <td key={k.tri} className={`py-2.5 px-2 text-right ${ton(s, k.tri)}`}>
                      {valeur(s, k.tri)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
        {tries.length > visibles.length && (
          <div className="mt-4 flex justify-center">
            <Btn variant="ghost" size="sm" onClick={() => setPage((p) => p + 1)}>
              Afficher {Math.min(PAR_PAGE, tries.length - visibles.length)} de plus
            </Btn>
          </div>
        )}
      </Card>

      <section className="mt-10">
        <SectionLabel>Aller plus loin</SectionLabel>
        <div className="flex flex-wrap gap-2">
          <Link href={construireDansContratHref(gamme?.cle ?? c.key)} className={chipClass(true)}>
            Construire un portefeuille dans ce contrat
          </Link>
          <Link href={cheminRechercheContrat(c.key)} className={chipClass(false)}>
            Rechercher dans cet univers
          </Link>
        </div>
      </section>
    </PageShell>
  );
}
