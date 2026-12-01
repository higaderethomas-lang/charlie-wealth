import { describe, it, expect } from 'vitest'
import { chipsFromFilters, removeChip } from '@/lib/searchChips'
import { buildParams } from '@/lib/screenerParams'
import type { ParsedFilters } from '@/lib/types'

// Régression : « un etf monde à risque éligible pea » rendait 0 fonds.
//
// Les puces affichées sous la zone de demande étaient un tableau de libellés que le
// modèle rendait À CÔTÉ des filtres. Leur « × » ne retirait que le libellé : le
// filtre restait posé, et devenait invisible. Sur cet écran vide, retirer « Risque
// faible » — le seul geste que l'écran proposait — ne changeait rien.
//
// Elles sont désormais DÉRIVÉES des filtres : une puce n'existe que parce qu'un
// filtre existe, et elle porte les clés que son retrait efface.

describe('chipsFromFilters — les puces disent les filtres', () => {
  it('rend une puce par filtre posé, dans un ordre stable', () => {
    const f: ParsedFilters = { universe: ['etf'], region: ['world'], envelopes: ['PEA'], sri_max: 3 }
    expect(chipsFromFilters(f).map((c) => c.label)).toEqual([
      'ETF', 'Monde', 'PEA éligible', 'Risque 3 au plus',
    ])
  })

  it('ne rend aucune puce sans filtre', () => {
    expect(chipsFromFilters({})).toEqual([])
  })

  it('écrit le cran de risque en clair plutôt qu\'une appréciation', () => {
    // « Risque faible » ne disait pas 3, et laissait croire à un jugement plutôt
    // qu'à un seuil — celui-là même qui vidait la recherche.
    expect(chipsFromFilters({ sri_max: 3 })[0].label).toBe('Risque 3 au plus')
    expect(chipsFromFilters({ sri_min: 4 })[0].label).toBe('Risque 4 au moins')
    expect(chipsFromFilters({ sri_min: 2, sri_max: 5 })[0].label).toBe('Risque 2 à 5')
  })

  it('donne une seule puce à une fourchette de risque, qui porte les deux bornes', () => {
    const [chip] = chipsFromFilters({ sri_min: 2, sri_max: 5 })
    expect(chip.keys).toEqual(['sri_min', 'sri_max'])
  })

  it('ne donne pas de puce au référencement (le bandeau le dit déjà)', () => {
    const f: ParsedFilters = { insurers: ['AXA France'], contracts: ['Suravenir::Linxea Spirit 2'] }
    expect(chipsFromFilters(f)).toEqual([])
  })

  it('dit les exclusions comme on les formule', () => {
    // La ZONE garde ses capitales (nom propre), le SECTEUR les perd (nom commun).
    // Tout minuscler rendrait « Hors états-unis ».
    const f: ParsedFilters = { exclude_regions: ['china'], exclude_sectors: ['Technologie'] }
    expect(chipsFromFilters(f).map((c) => c.label)).toEqual(['Hors Chine', 'Hors technologie'])
  })

  it('ne décapitalise pas un nom propre composé', () => {
    // Le cas qui a fait voir le défaut : « usa » se rend « États-Unis », pas
    // « états-unis ». Le trait d'union et l'accent le rendent particulièrement visible.
    const f: ParsedFilters = { exclude_regions: ['usa'] }
    expect(chipsFromFilters(f)[0].label).toBe('Hors États-Unis')
  })

  it('absorbe la puce « Fonds à échéance » dans le millésime, sans le dire deux fois', () => {
    const f: ParsedFilters = { target_maturity: true, maturity_year_min: 2028, maturity_year_max: 2028 }
    expect(chipsFromFilters(f).map((c) => c.label)).toEqual(['Échéance 2028'])
  })
})

// Un état mémorisé AVANT le correctif porte encore un champ `chips`. Il ne doit
// ni s'afficher, ni voyager jusqu'à l'API. (Le décompte de filtres, lui, comptait
// cette clé fantôme — `countActiveFilters` travaille sur liste NOIRE — d'où le
// passage de la clé de cache de session en v2, qui rend ces entrées inatteignables.)
describe('filtres mémorisés avant le correctif', () => {
  const perime = { universe: ['etf'], region: ['world'], chips: ['ETF', 'Monde', 'Low cost'] } as unknown as ParsedFilters

  it('les puces restent dérivées des filtres, jamais des libellés mémorisés', () => {
    expect(chipsFromFilters(perime).map((c) => c.label)).toEqual(['ETF', 'Monde'])
  })

  it('rien de tout cela n\'atteint la requête', () => {
    expect(buildParams(perime, 1, 'data_completeness', 'desc').toString()).not.toContain('chips')
  })
})

describe('removeChip — le « × » retire le FILTRE', () => {
  it('retire le filtre qui vidait la recherche, pas seulement son étiquette', () => {
    // Le cas vécu : ETF + Monde + PEA + sri_max 3. Aucun ETF monde éligible PEA
    // n'est sous SRI 4 → zéro fonds. Retirer la puce doit lever le plafond.
    const f: ParsedFilters = { universe: ['etf'], region: ['world'], envelopes: ['PEA'], sri_max: 3 }
    const chip = chipsFromFilters(f).find((c) => c.label === 'Risque 3 au plus')!
    const apres = removeChip(f, chip)
    expect(apres.sri_max).toBeUndefined()
    // et rien d'autre n'a bougé : on ne retire que ce que la puce porte
    expect(apres).toEqual({ universe: ['etf'], region: ['world'], envelopes: ['PEA'] })
  })

  it('retire les DEUX bornes d\'une fourchette de risque', () => {
    const f: ParsedFilters = { sri_min: 2, sri_max: 5, universe: ['etf'] }
    const risque = chipsFromFilters(f).find((c) => c.label === 'Risque 2 à 5')!
    expect(removeChip(f, risque)).toEqual({ universe: ['etf'] })
  })

  it('n\'emporte pas les voisines d\'une même clé', () => {
    // Deux zones, une seule retirée : « Europe » doit rester.
    const f: ParsedFilters = { region: ['world', 'europe'] }
    const monde = chipsFromFilters(f).find((c) => c.label === 'Monde')!
    expect(removeChip(f, monde)).toEqual({ region: ['europe'] })
  })

  it('efface la clé quand sa dernière valeur part', () => {
    const f: ParsedFilters = { region: ['world'], universe: ['etf'] }
    const monde = chipsFromFilters(f).find((c) => c.label === 'Monde')!
    expect(removeChip(f, monde)).toEqual({ universe: ['etf'] })
  })

  it('retire le millésime ET le drapeau « fonds daté » d\'un seul geste', () => {
    const f: ParsedFilters = { target_maturity: true, maturity_year_min: 2028, maturity_year_max: 2028 }
    expect(removeChip(f, chipsFromFilters(f)[0])).toEqual({})
  })

  it('laisse le reste intact, y compris ce qui n\'a pas de puce', () => {
    const f: ParsedFilters = { region: ['world'], insurers: ['AXA France'], sort_intent: { field: 'ter', dir: 'asc' } }
    const monde = chipsFromFilters(f).find((c) => c.label === 'Monde')!
    expect(removeChip(f, monde)).toEqual({ insurers: ['AXA France'], sort_intent: { field: 'ter', dir: 'asc' } })
  })

  it('chaque puce se retire sans en laisser derrière elle', () => {
    // Toute puce affichée doit être effaçable : on les retire une à une et il ne
    // doit plus rien rester. Une puce qui survit à son propre retrait serait un
    // filtre qu'on ne peut plus lever — le défaut d'origine.
    let f: ParsedFilters = {
      universe: ['etf'], asset_class: ['action'], region: ['world', 'europe'],
      envelopes: ['PEA'], sector: ['Technologie'], sri_max: 4, sfdr: [8, 9],
      ter_max: 0.3, no_entry_fee: true, has_kid: true, labels: ['isr'],
      management_style: ['passif'], drawdown_max: 15, aum_min: 100,
      exclude_regions: ['china'], free_text: 'CW8',
    }
    let garde = 0
    while (chipsFromFilters(f).length > 0 && garde++ < 50) {
      f = removeChip(f, chipsFromFilters(f)[0])
    }
    expect(chipsFromFilters(f)).toEqual([])
    expect(garde).toBeLessThan(50)
  })
})
