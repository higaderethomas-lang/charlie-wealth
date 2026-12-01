"use client";

import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/Card";
import { Btn } from "@/components/ui/Btn";
import { PromptBox } from "@/components/ui/PromptBox";
import { EXEMPLES_RECHERCHE } from "@/lib/promptExamples";
import { ArrowRight } from "@/components/ui/icons";
import { Workbench, BlockHeader } from "@/components/ui/Workbench";
import { FilterFamilies } from "@/components/screener/FilterFamilies";
import { ParsedFilterChips } from "@/components/screener/ParsedFilterChips";
import { useRecherche } from "@/components/screener/RechercheContext";
import { removeChip, type SearchChip } from "@/lib/searchChips";
import { buildParams, countActiveFilters, DEFAULT_SORT } from "@/lib/screenerParams";

// Onglet Recherche, écran de réglages — le même objet que Portefeuille, avec
// une autre matière. Titre, zone de demande, puis les rubriques repliées : la
// forme vient de `Workbench`, les rubriques sont les six familles du screener
// (`FilterFamilies`), exactement celles du tiroir de la page de résultats.
//
// Deux chemins vers le même endroit, et on peut les mélanger :
//   - écrire la demande en plein texte et lancer ;
//   - régler les filtres à la main et lancer ;
//   - écrire ET régler : les deux voyagent ensemble dans l'adresse.
//
// Le calcul, lui, n'a pas lieu ici : lancer emmène sur /recherche/resultat, la
// page dédiée au tableau, comme /portefeuille/resultat l'est au portefeuille.

export function RechercheAtelier() {
  const router = useRouter();
  // La phrase et les filtres vivent au layout de l'onglet (`RechercheProvider`),
  // pas ici : en état local ils repartaient à vide au retour du tableau.
  const { query, setQuery, filters, setFilters, filtersQuery } = useRecherche();

  const activeCount = countActiveFilters(filters);

  // Retirer une puce retire le FILTRE qu'elle porte — et passe par `setFilters`, qui
  // détache les filtres de la phrase dont ils venaient (cf. `RechercheContext`) : une
  // main est passée dessus, ils valent désormais par eux-mêmes.
  const retirerPuce = (chip: SearchChip) => setFilters(removeChip(filters, chip));

  /**
   * Part chercher avec ce qu'on a : la phrase, les filtres, ou les deux.
   *
   * Sans phrase ni filtre, on part quand même — la page de résultats sait
   * ouvrir l'univers borné à la distribution du cabinet. Un bouton qui ne fait
   * rien serait pire qu'un écran de résultats large.
   */
  function lancer() {
    const q = query.trim();

    // Le geste n'est PAS signalé ici. Il l'est à l'arrivée sur l'écran de résultat, qui
    // est le seul point commun aux deux façons de chercher : ce bouton, et un lien
    // profond (`/recherche/resultat?q=…`) venu d'un signet ou de la landing. Signalé des
    // deux côtés, un clic normal aurait compté double et les seuils seraient tombés à la
    // moitié de ce qui est écrit dans `lib/mur`.

    // Phrase seule : adresse propre `?q=`, que la page de résultats parse en
    // filtres. Dès qu'un filtre manuel est posé, tout est sérialisé — le réglage
    // à la main ne doit pas se faire réécrire par la lecture de la phrase.
    //
    // Les filtres AFFICHÉS ici peuvent aussi venir de la phrase, versés par
    // l'écran de résultat pour que ce panneau dise enfin ce qui est à l'œuvre.
    // Ceux-là ne doivent PAS primer sur une phrase qu'on vient de corriger :
    // quand le texte a changé depuis, on repart de la phrase, seule.
    const filtresPerimes = !!q && !!filtersQuery && q !== filtersQuery;
    if (!activeCount || filtresPerimes) {
      router.push(q ? `/recherche/resultat?q=${encodeURIComponent(q)}` : "/recherche/resultat");
      return;
    }
    const params = buildParams(filters, 1, DEFAULT_SORT.sort_by, DEFAULT_SORT.sort_dir);
    if (q) params.set("q", q);
    router.push(`/recherche/resultat?${params.toString()}`);
  }

  // `outline` : l'accent appartient au bouton de la zone de demande. Ce
  // raccourci lance la même recherche depuis le bloc des filtres (design.md §4,
  // « jamais deux `primary` côte à côte »).
  const rechercher = (depuis: string) => (
    <Btn
      variant="outline"
      size="md"
      onClick={lancer}
      aria-label={`Rechercher depuis ${depuis}`}
    >
      Rechercher
      <ArrowRight size={15} />
    </Btn>
  );

  return (
    <Workbench
      word="support"
      prompt={
        <PromptBox
          value={query}
          onChange={setQuery}
          onSubmit={lancer}
          action="Rechercher"
          ariaLabel="Décrire le support cherché"
          actionAriaLabel="Rechercher depuis la demande"
          placeholder={EXEMPLES_RECHERCHE}
        />
      }
    >
      {/* Régler à la main : les six familles, toutes repliées. Une pastille sur
          l'en-tête d'une famille repliée dit qu'un filtre y dort — sinon un
          réglage posé puis replié devient invisible et on relance sans
          comprendre d'où vient la contrainte. */}
      <Card className="px-5 py-5">
        <BlockHeader title="Filtres">
          {activeCount > 0 && (
            <button
              type="button"
              onClick={() => setFilters({})}
              className="tap-32 text-label font-medium text-muted hover:text-ink transition-colors"
            >
              Effacer
            </button>
          )}
          {rechercher("les filtres")}
        </BlockHeader>

        <div className="space-y-3">
          {/* Ce que la phrase a compris et qu'aucune case ci-dessous ne porte : les
              exclusions (« hors tech »), la devise. Le badge et « Effacer » les COMPTENT
              — sans ces puces, le panneau annonçait quatre filtres en n'en montrant que
              deux, et proposait d'effacer des réglages invisibles. C'est le défaut que le
              reversement des filtres compris venait corriger, et il se rouvrait ici sur
              les seules clés que les familles ne savent pas dire. */}
          <ParsedFilterChips filters={filters} onRemoveChip={retirerPuce} seulementHorsPanneau />
          <FilterFamilies filters={filters} onChange={setFilters} variant="page" />
        </div>
      </Card>
    </Workbench>
  );
}
