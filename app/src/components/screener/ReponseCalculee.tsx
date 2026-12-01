"use client";

import { decodeHtml, nf, nf2, fmtFees, fmtAumShort } from "@/lib/format";
import {
  critereFondsParColonne,
  libelleQuestionFonds,
  sensDepuisTri,
  type CritereFonds,
} from "@/lib/fundCriteria";
import type { Fund } from "@/lib/types";

// Réponse à une question calculée, en tête de la liste qu'elle a fait trier.
//
// « Le fonds le moins cher » et « le meilleur Sharpe sur 5 ans » demandent UN
// fonds ; le screener rendait une liste de cinquante, correctement triée mais
// muette : rien ne disait lequel répondait, ni de combien, ni sur quel
// périmètre. Ce bandeau porte trois choses, et rien d'autre : le classement
// demandé, le gagnant avec sa valeur et sa place, les poursuivants.
//
// 🛑 Rien n'est transporté : le rang est TOUJOURS 1 sur la page 1 d'une liste
// triée, et le total est celui que le compteur affiche juste au-dessus — même
// requête, même chiffre. Un bandeau qui annoncerait « 1er sur 318 » depuis une
// autre source finirait par contredire la liste qu'il coiffe.
//
// 🛑 La valeur montrée est celle de la COLONNE TRIÉE. C'est aussi celle que la
// ligne du tableau affiche : le classement des frais porte sur
// `ongoing_charges`, exactement ce que la colonne « TER » écrit. Les deux ont
// divergé (tri sur `ter`, affichage sur `ongoing_charges ?? ter`) et le bandeau
// pouvait annoncer un chiffre que la ligne juste dessous contredisait.

/** Écrit une valeur avec son unité, dans les conventions du screener. */
function ecrire(valeur: number, unite: CritereFonds["unite"]): string {
  switch (unite) {
    case "eur":
      return fmtAumShort(valeur);
    case "ratio":
      return nf2.format(valeur);
    case "etoiles":
      return `${nf.format(valeur)} étoile${valeur > 1 ? "s" : ""}`;
    case "annees":
      return `${nf.format(valeur)} an${valeur > 1 ? "s" : ""}`;
    case "pourcent":
    default:
      // Deux décimales sous le point de pourcentage : « 0,05 % » et « 0,07 % »
      // sont deux frais différents, que l'arrondi au dixième rendait égaux. Le
      // tableau écrit ses frais avec le même helper, donc le même chiffre.
      return fmtFees(valeur);
  }
}

/**
 * Nom raccourci d'un poursuivant.
 *
 * 🛑 Tronquer la LIGNE entière (`truncate`) la réduisait à « Puis … » sur un
 * téléphone : les noms de fonds font couramment 60 caractères, et le premier
 * mangeait tout l'espace. On coupe donc chaque nom, et la ligne peut passer sur
 * deux niveaux — deux poursuivants nommés valent mieux qu'une ellipse.
 */
function court(nom: string, max = 34): string {
  return nom.length > max ? `${nom.slice(0, max).trimEnd()}…` : nom;
}

/** Valeur d'un fonds sur une colonne triable, ou `null` si elle manque. */
function valeurDe(fund: Fund, colonne: string): number | null {
  const v = (fund as unknown as Record<string, unknown>)[colonne];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function ReponseCalculee({
  funds,
  total,
  page,
  sortBy,
  sortDir,
  onSelect,
}: {
  funds: Fund[];
  total: number;
  page: number;
  /** Colonne triée, telle que la phrase l'a demandée. */
  sortBy: string;
  sortDir: "asc" | "desc";
  /** Ouvre l'aperçu d'un fonds (même geste qu'un clic sur sa ligne). */
  onSelect: (isin: string) => void;
}) {
  // Le rang n'a de sens que sur la première page : au-delà, le premier de
  // l'écran n'est pas le premier du classement.
  if (page !== 1) return null;
  const lu = critereFondsParColonne(sortBy);
  if (!lu) return null;
  const { critere, horizon } = lu;

  const gagnant = funds[0];
  if (!gagnant) return null;
  const valeur = valeurDe(gagnant, sortBy);
  if (valeur == null) return null;
  if (critere.zeroEstUnTrou && valeur === 0) return null;
  // Trop bas pour être vrai : on se tait plutôt que de couronner une valeur
  // qu'aucun émetteur ne pratique (cf. `plancherPlausible`). La liste, elle, ne
  // bouge pas — corriger la donnée est le travail du pipeline de données, pas du bandeau.
  if (critere.plancherPlausible != null && Math.abs(valeur) < critere.plancherPlausible) return null;

  const sens = sensDepuisTri(critere, sortDir);
  // Les poursuivants : deux suffisent à situer le gagnant, et ceux dont la
  // valeur manque sont écartés plutôt qu'affichés avec un tiret.
  const suivants = funds
    .slice(1, 3)
    .map((f) => ({ fund: f, valeur: valeurDe(f, sortBy) }))
    .filter((s): s is { fund: Fund; valeur: number } => s.valeur != null);

  // 🛑 « 1er » suppose qu'il y en a UN. Sur un critère où plusieurs fonds
  // partagent la même valeur — les frais d'entrée à 0,00 %, depuis que la
  // colonne est massivement renseignée ; deux monétaires à 5,95 de Sharpe — le
  // premier de la liste ne doit rien à son mérite, il doit tout à l'ordre de
  // tri. Il suffit que le PREMIER poursuivant soit à égalité pour que « 1er »
  // devienne une singularité fabriquée.
  //
  // La comparaison porte sur le chiffre AFFICHÉ, pas sur la valeur brute :
  // 5,9512 et 5,9487 s'écrivent tous deux « 5,95 », et annoncer « 1er » au-dessus
  // de deux lignes qui montrent le même nombre serait démenti par l'écran.
  const exAequo =
    suivants.length > 0 &&
    ecrire(suivants[0].valeur, critere.unite) === ecrire(valeur, critere.unite);

  return (
    <div className="rounded-xl border border-accent/20 bg-accent-soft px-4 py-3">
      <p className="text-caption uppercase tracking-widest text-accent-ink font-semibold">
        {libelleQuestionFonds({ critere, sens, horizon })}
      </p>
      {/* La valeur et le rang ne se tronquent jamais : c'est la réponse. Seul le
          nom cède, et les noms de fonds sont longs (« Ossiam Shiller Barclays
          CAPE(R) Global Sector Value TR »). */}
      <p className="mt-1.5 flex items-baseline gap-1.5 text-body text-ink font-medium">
        <button
          onClick={() => onSelect(gagnant.isin)}
          className="min-w-0 truncate text-left underline underline-offset-2 decoration-line hover:text-accent-ink transition-colors"
        >
          {decodeHtml(gagnant.name)}
        </button>
        <span className="shrink-0 tabular-nums">{`· ${ecrire(valeur, critere.unite)}`}</span>
        <span className="shrink-0 text-meta text-ink-2 font-normal">
          {exAequo
            ? `· à égalité, sur ${nf.format(total)} fonds`
            : `· 1er sur ${nf.format(total)} fonds`}
        </span>
      </p>
      {suivants.length > 0 && (
        <p className="mt-1 line-clamp-2 text-meta text-ink-2">
          {"Puis "}
          {suivants.map((s, i) => (
            <span key={s.fund.isin}>
              {i > 0 && ", "}
              <button
                onClick={() => onSelect(s.fund.isin)}
                className="underline underline-offset-2 decoration-line hover:text-ink transition-colors"
              >
                {court(decodeHtml(s.fund.name))}
              </button>
              <span className="tabular-nums">{` ${ecrire(s.valeur, critere.unite)}`}</span>
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
