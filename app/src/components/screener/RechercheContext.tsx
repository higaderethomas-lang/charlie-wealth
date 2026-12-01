"use client";

import { createContext, useContext, useState, useCallback } from "react";
import type { ParsedFilters } from "@/lib/types";

// L'onglet Recherche a deux écrans — les réglages (/recherche) et le tableau
// (/recherche/resultat). Ce que le conseiller a saisi vit ICI, au layout de
// l'onglet, et non dans l'écran de réglages : App Router garde le layout en
// place d'un écran à l'autre, seul le contenu change.
//
// Laissés en état local de `RechercheAtelier`, la phrase et les filtres
// disparaissaient au premier aller-retour : aller voir le tableau démonte
// l'écran de réglages, revenir le remonte vierge. Frais et Portefeuille gardent
// déjà les leurs dans leur contexte pour cette raison ; les trois onglets qui
// séparent réglages et résultat se comportent maintenant pareil.
//
// L'écran de RÉSULTAT y verse aussi ce qu'il a compris (`reportFilters`). Il ne le
// faisait pas : les filtres tirés de la phrase vivaient dans son seul état local,
// si bien qu'après « un etf monde à risque éligible pea » — quatre filtres à
// l'œuvre, dont un qui vidait la liste — le retour aux réglages rendait un panneau
// VIERGE. L'écran affirmait n'avoir aucun filtre tout en en appliquant quatre.

type RechercheState = {
  /** La demande écrite en plein texte. */
  query: string;
  setQuery: (v: string) => void;
  /** Les filtres à l'œuvre : posés à la main, ou compris depuis la phrase. */
  filters: ParsedFilters;
  setFilters: (v: ParsedFilters) => void;
  /**
   * La phrase DONT ces filtres sont issus, `""` s'ils ont été posés à la main.
   *
   * Sert à trancher au moment de relancer : des filtres compris depuis une phrase
   * ne doivent pas primer sur une phrase qu'on vient de RÉÉCRIRE (l'écran de
   * résultat fait primer les filtres d'URL sur sa relecture, à dessein — c'est ce
   * qui protège un réglage manuel). Sans cet ancrage, corriger sa demande aux
   * réglages puis relancer rejouait l'ancienne interprétation.
   */
  filtersQuery: string;
  /** Verse les filtres compris par l'écran de résultat, avec leur phrase d'origine. */
  reportFilters: (filters: ParsedFilters, fromQuery: string) => void;
};

const Ctx = createContext<RechercheState | null>(null);

export function RechercheProvider({ children }: { children: React.ReactNode }) {
  const [query, setQuery] = useState("");
  const [filters, setFiltersRaw] = useState<ParsedFilters>({});
  const [filtersQuery, setFiltersQuery] = useState("");

  // Un réglage posé à la main détache les filtres de toute phrase : ils valent
  // alors par eux-mêmes et priment sur une relecture.
  const setFilters = useCallback((v: ParsedFilters) => {
    setFiltersRaw(v);
    setFiltersQuery("");
  }, []);

  const reportFilters = useCallback((v: ParsedFilters, fromQuery: string) => {
    setFiltersRaw(v);
    setFiltersQuery(fromQuery);
  }, []);

  return (
    <Ctx.Provider value={{ query, setQuery, filters, setFilters, filtersQuery, reportFilters }}>
      {children}
    </Ctx.Provider>
  );
}

export function useRecherche(): RechercheState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useRecherche hors de RechercheProvider");
  return ctx;
}
