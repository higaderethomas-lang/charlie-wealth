import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildParams } from '../app/(app)/recherche/resultat/page'
import { filtersFromParams, sortFromIntent, relaxationOrder, relaxLabel, RELAXABLE_ORDER, searchUrlWithReferencing, countActiveFilters, computeInitialSearchState, defaultDistributionInsurers, matchesCabinetDistribution, FILTER_KEYS, NON_FILTER_KEYS, CLES_HORS_PANNEAU } from '../lib/screenerParams'
import { chipsFromFilters } from '../lib/searchChips'
import type { ParsedFilters } from '../lib/types'

// Régression : la recherche par classe d'actif. Avant le correctif, le parser NLP
// et l'UI ne transmettaient AUCUN filtre asset_class à /api/funds — « fonds
// obligataire » remontait ~59 % de non-obligataire (diversifié, monétaire,
// actions). buildParams doit sérialiser asset_class pour que l'API filtre sur
// asset_class_broad. Ce filtre est distinct de « universe » (type de produit).
describe('buildParams — filtre classe d\'actif', () => {
  it('sérialise asset_class en paramètre séparé', () => {
    const f: ParsedFilters = { asset_class: ['obligation'] }
    const sp = buildParams(f, 1, 'data_completeness', 'desc')
    expect(sp.get('asset_class')).toBe('obligation')
  })

  it('joint plusieurs classes d\'actif par des virgules', () => {
    const f: ParsedFilters = { asset_class: ['action', 'diversifie'] }
    const sp = buildParams(f, 1, 'data_completeness', 'desc')
    expect(sp.get('asset_class')).toBe('action,diversifie')
  })

  it('n\'émet pas asset_class quand il est absent', () => {
    const sp = buildParams({}, 1, 'data_completeness', 'desc')
    expect(sp.has('asset_class')).toBe(false)
  })

  it('garde asset_class et universe distincts (un OPCVM peut être obligataire)', () => {
    const f: ParsedFilters = { universe: ['opcvm'], asset_class: ['obligation'] }
    const sp = buildParams(f, 1, 'data_completeness', 'desc')
    expect(sp.get('universe')).toBe('opcvm')
    expect(sp.get('asset_class')).toBe('obligation')
  })
})

// Profil d'allocation : sous-filtre des diversifiés (prudent/équilibré/dynamique/
// flexible), demandé par un gérant qui cherchait « la classification Flexible ».
// buildParams doit le sérialiser pour que l'API filtre sur la colonne allocation_profile.
describe('buildParams — filtre profil d\'allocation', () => {
  it('sérialise allocation_profile en paramètre séparé', () => {
    const f: ParsedFilters = { allocation_profile: ['flexible'] }
    const sp = buildParams(f, 1, 'data_completeness', 'desc')
    expect(sp.get('allocation_profile')).toBe('flexible')
  })

  it('joint plusieurs profils par une virgule', () => {
    const f: ParsedFilters = { allocation_profile: ['prudent', 'flexible'] }
    const sp = buildParams(f, 1, 'data_completeness', 'desc')
    expect(sp.get('allocation_profile')).toBe('prudent,flexible')
  })

  it('n\'émet pas allocation_profile quand il est absent', () => {
    const sp = buildParams({}, 1, 'data_completeness', 'desc')
    expect(sp.has('allocation_profile')).toBe(false)
  })
})

// Défiscalisation : dispositif fiscal (FIP/FCPI/FCPR) demandé par un CGP cherchant du
// produit défisc. buildParams doit sérialiser tax_schemes vers le paramètre tax_scheme
// pour que l'API filtre la vue sur la colonne tax_scheme (in.(...)).
describe('buildParams — filtre défiscalisation', () => {
  it('sérialise tax_schemes vers le paramètre "tax_scheme"', () => {
    const f: ParsedFilters = { tax_schemes: ['fip'] }
    const sp = buildParams(f, 1, 'data_completeness', 'desc')
    expect(sp.get('tax_scheme')).toBe('fip')
  })

  it('joint plusieurs dispositifs par des virgules', () => {
    const f: ParsedFilters = { tax_schemes: ['fip', 'fcpi', 'fcpr'] }
    const sp = buildParams(f, 1, 'data_completeness', 'desc')
    expect(sp.get('tax_scheme')).toBe('fip,fcpi,fcpr')
  })

  it('n\'émet pas "tax_scheme" quand il est absent', () => {
    const sp = buildParams({}, 1, 'data_completeness', 'desc')
    expect(sp.has('tax_scheme')).toBe(false)
  })

  it('round-trip URL → filtres', () => {
    const sp = buildParams({ tax_schemes: ['fip_corse', 'fip_outremer'] }, 1, 'data_completeness', 'desc')
    expect(filtersFromParams(sp).tax_schemes).toEqual(['fip_corse', 'fip_outremer'])
  })


  // FPCI (report/exonération de PV, 150-0 B ter) est une 2ᵉ famille du filtre défisc,
  // distincte de la réduction d'IR. Il doit se sérialiser et se décrire comme les autres.
  it('sérialise FPCI (famille report/exo de PV)', () => {
    const sp = buildParams({ tax_schemes: ['fpci', 'fcpr'] }, 1, 'data_completeness', 'desc')
    expect(sp.get('tax_scheme')).toBe('fpci,fcpr')
    expect(filtersFromParams(sp).tax_schemes).toEqual(['fpci', 'fcpr'])
  })
})

describe('buildParams — filtre assureur (référencement)', () => {
  it('sérialise insurers vers le paramètre "insurer"', () => {
    const f: ParsedFilters = { insurers: ['AXA France'] }
    const sp = buildParams(f, 1, 'data_completeness', 'desc')
    expect(sp.get('insurer')).toBe('AXA France')
  })

  it('joint plusieurs assureurs par des virgules', () => {
    const f: ParsedFilters = { insurers: ['AXA France', 'Suravenir'] }
    const sp = buildParams(f, 1, 'data_completeness', 'desc')
    expect(sp.get('insurer')).toBe('AXA France,Suravenir')
  })

  it('n\'émet pas "insurer" quand il est absent', () => {
    const sp = buildParams({}, 1, 'data_completeness', 'desc')
    expect(sp.has('insurer')).toBe(false)
  })
})

describe('buildParams — filtre par contrat', () => {
  it('sérialise contracts (clé composite Assureur::Contrat) vers "contracts"', () => {
    const f: ParsedFilters = { contracts: ['Suravenir::Linxea Spirit 2'] }
    const sp = buildParams(f, 1, 'data_completeness', 'desc')
    expect(sp.get('contracts')).toBe('Suravenir::Linxea Spirit 2')
  })

  it('joint plusieurs contrats par des virgules', () => {
    const f: ParsedFilters = { contracts: ['Suravenir::Linxea Spirit 2', 'AXA France::Coralis Sélection'] }
    const sp = buildParams(f, 1, 'data_completeness', 'desc')
    expect(sp.get('contracts')).toBe('Suravenir::Linxea Spirit 2,AXA France::Coralis Sélection')
  })

  it('n\'émet pas "contracts" quand il est absent', () => {
    const sp = buildParams({}, 1, 'data_completeness', 'desc')
    expect(sp.has('contracts')).toBe(false)
  })
})

// Distribution du cabinet appliquée par défaut à la recherche : les assureurs
// partenaires bornent l'univers, sauf intention contraire (référencement d'URL,
// ISIN exact, opt-out « voir tout l'univers »).
describe('defaultDistributionInsurers — filtre distribution par défaut', () => {
  const base = { partnerInsurers: ['AXA France', 'Suravenir'], hasUrlReferencing: false, isIsinSearch: false, optedOut: false }

  it('applique les partenaires quand rien ne s\'y oppose', () => {
    expect(defaultDistributionInsurers(base)).toEqual(['AXA France', 'Suravenir'])
  })

  it('n\'applique rien quand le cabinet n\'a aucun partenaire', () => {
    expect(defaultDistributionInsurers({ ...base, partnerInsurers: [] })).toBeNull()
  })

  it('cède le pas à un référencement déjà transmis par l\'URL', () => {
    expect(defaultDistributionInsurers({ ...base, hasUrlReferencing: true })).toBeNull()
  })

  it('ne s\'applique pas à une recherche d\'ISIN exact', () => {
    expect(defaultDistributionInsurers({ ...base, isIsinSearch: true })).toBeNull()
  })

  it('respecte l\'opt-out « voir tout l\'univers »', () => {
    expect(defaultDistributionInsurers({ ...base, optedOut: true })).toBeNull()
  })
})

describe('matchesCabinetDistribution — étiquetage du bandeau', () => {
  it('reconnaît un filtre assureur identique à la distribution du cabinet (ordre indifférent)', () => {
    expect(matchesCabinetDistribution(['Suravenir', 'AXA France'], [], ['AXA France', 'Suravenir'])).toBe(true)
  })

  it('rejette quand un contrat est ciblé (référencement fin, pas la distribution)', () => {
    expect(matchesCabinetDistribution(['AXA France'], ['AXA France::Coralis'], ['AXA France'])).toBe(false)
  })

  it('rejette quand les assureurs actifs diffèrent de la distribution', () => {
    expect(matchesCabinetDistribution(['AXA France'], [], ['AXA France', 'Suravenir'])).toBe(false)
  })

  it('rejette quand aucun assureur n\'est actif ou que le cabinet est vide', () => {
    expect(matchesCabinetDistribution([], [], ['AXA France'])).toBe(false)
    expect(matchesCabinetDistribution(['AXA France'], [], [])).toBe(false)
  })
})

// Régression feedback #2 : « fonds action monde peu exposé tech/us ». La négation
// doit produire des EXCLUSIONS (jamais un filtre positif sector/region inversé).
describe('buildParams — exclusions (négation NL)', () => {
  it('sérialise exclude_sectors vers "exclude_sector"', () => {
    const f: ParsedFilters = { exclude_sectors: ['Technologie'] }
    const sp = buildParams(f, 1, 'data_completeness', 'desc')
    expect(sp.get('exclude_sector')).toBe('Technologie')
    // Ne doit PAS produire un filtre secteur positif.
    expect(sp.has('sector')).toBe(false)
  })

  it('sérialise exclude_regions vers "exclude_region"', () => {
    const f: ParsedFilters = { exclude_regions: ['usa'] }
    const sp = buildParams(f, 1, 'data_completeness', 'desc')
    expect(sp.get('exclude_region')).toBe('usa')
    expect(sp.has('region')).toBe(false)
  })

  it('combine region positive (world) et exclusions (tech/us)', () => {
    const f: ParsedFilters = {
      asset_class: ['action'], region: ['world'],
      exclude_sectors: ['Technologie'], exclude_regions: ['usa'],
    }
    const sp = buildParams(f, 1, 'data_completeness', 'desc')
    expect(sp.get('region')).toBe('world')
    expect(sp.get('exclude_sector')).toBe('Technologie')
    expect(sp.get('exclude_region')).toBe('usa')
  })

  it('n\'émet pas les exclusions quand elles sont absentes', () => {
    const sp = buildParams({}, 1, 'data_completeness', 'desc')
    expect(sp.has('exclude_sector')).toBe(false)
    expect(sp.has('exclude_region')).toBe(false)
  })
})

describe('buildParams — filtre société de gestion', () => {
  it('sérialise gestionnaires vers "gestionnaire_in"', () => {
    const f: ParsedFilters = { gestionnaires: ['Amundi'] }
    const sp = buildParams(f, 1, 'data_completeness', 'desc')
    expect(sp.get('gestionnaire_in')).toBe('Amundi')
  })

  it('joint plusieurs sociétés de gestion par des virgules', () => {
    const f: ParsedFilters = { gestionnaires: ['Amundi', 'BlackRock'] }
    const sp = buildParams(f, 1, 'data_completeness', 'desc')
    expect(sp.get('gestionnaire_in')).toBe('Amundi,BlackRock')
  })
})

// filtersFromParams est l'inverse de buildParams : il hydrate le screener à
// l'arrivée depuis la page Profil client / un lien partagé. Round-trip garanti.
describe('filtersFromParams — inverse de buildParams', () => {
  it('reconstruit un jeu de filtres complet (round-trip)', () => {
    const f: ParsedFilters = {
      sfdr: [8, 9], sri_max: 5, ter_max: 1.5, drawdown_max: 20,
      no_entry_fee: true, has_kid: true, envelopes: ['PEA', 'PER'],
      asset_class: ['action'], insurers: ['AXA France'],
      contracts: ['Suravenir::Linxea Spirit 2'], gestionnaires: ['Amundi'],
      region: ['world'], exclude_sectors: ['Technologie'], manager_search: 'Carmignac',
      free_text: 'msci world',
    }
    const sp = buildParams(f, 1, 'data_completeness', 'desc')
    expect(filtersFromParams(sp)).toEqual(f)
  })

  it('ignore les paramètres de tri / pagination (objet vide sans filtre)', () => {
    const sp = buildParams({}, 3, 'performance_3y', 'asc')
    expect(filtersFromParams(sp)).toEqual({})
  })

  it('relie le profil client au screener via le round-trip', () => {
    // profileToScreenerFilters → buildParams → filtersFromParams = filtres d'origine.
    const f: ParsedFilters = { sri_max: 3, sfdr: [9], envelopes: ['PEA-PME'] }
    expect(filtersFromParams(buildParams(f, 1, 'data_completeness', 'desc'))).toEqual(f)
  })
})

// sortFromIntent : intention de tri (NLP) → couple (sort_by, sort_dir) sûr.
describe('sortFromIntent', () => {
  it('retourne null sans intention', () => {
    expect(sortFromIntent({})).toBeNull()
    expect(sortFromIntent({ sort_intent: undefined })).toBeNull()
  })

  it('mappe une intention valide', () => {
    // `ter` ressort en `ongoing_charges` : une seule colonne de frais classe,
    // celle que l'écran affiche et sait cocher (cf. la régression plus bas).
    expect(sortFromIntent({ sort_intent: { field: 'ter', dir: 'asc' } }))
      .toEqual({ sort_by: 'ongoing_charges', sort_dir: 'asc' })
    expect(sortFromIntent({ sort_intent: { field: 'aum_eur', dir: 'desc' } }))
      .toEqual({ sort_by: 'aum_eur', sort_dir: 'desc' })
  })

  it('rejette une colonne non triable', () => {
    expect(sortFromIntent({ sort_intent: { field: 'risk_score', dir: 'asc' } })).toBeNull()
    expect(sortFromIntent({ sort_intent: { field: 'bidon', dir: 'asc' } })).toBeNull()
  })

  it('retombe sur desc pour une direction non « asc »', () => {
    // @ts-expect-error — direction invalide testée volontairement
    expect(sortFromIntent({ sort_intent: { field: 'aum_eur', dir: 'x' } }))
      .toEqual({ sort_by: 'aum_eur', sort_dir: 'desc' })
  })
})

// 🛑 Régression : le tri arrivait sur `ter` (sortie de modèle, lien partagé,
// cache de session) alors que l'écran ne propose plus que `ongoing_charges` —
// la liste était bien triée par frais, mais le sélecteur affichait
// « Pertinence ». Le contrôle disait le contraire de ce qu'on voyait.
describe('sortFromIntent — colonne ramenée à celle que l\'écran propose', () => {
  it('normalise la colonne équivalente des frais', () => {
    expect(sortFromIntent({ sort_intent: { field: 'ter', dir: 'asc' } } as ParsedFilters))
      .toEqual({ sort_by: 'ongoing_charges', sort_dir: 'asc' })
  })

  it('laisse les autres colonnes intactes, horizons compris', () => {
    expect(sortFromIntent({ sort_intent: { field: 'performance_5y', dir: 'desc' } } as ParsedFilters))
      .toEqual({ sort_by: 'performance_5y', sort_dir: 'desc' })
    expect(sortFromIntent({ sort_intent: { field: 'sharpe_3y', dir: 'desc' } } as ParsedFilters))
      .toEqual({ sort_by: 'sharpe_3y', sort_dir: 'desc' })
  })
})

// relaxationOrder : filtres relâchables PRÉSENTS, dans l'ordre de drop.
describe('relaxationOrder', () => {
  it('ne retourne que les filtres présents, dans l\'ordre canonique', () => {
    expect(relaxationOrder({ ter_max: true, aum_min: true })).toEqual(['aum_min', 'ter_max'])
    expect(relaxationOrder({})).toEqual([])
    const order = relaxationOrder({ ter_max: true, retrocession_min: true, aum_min: true })
    expect(order).toEqual(['retrocession_min', 'aum_min', 'ter_max'])
  })

  // 🛑 Le critère de classement se lâche EN PREMIER : c'est notre exigence de
  // qualité (« on ne classe pas un fonds sur une valeur qu'on n'a pas »), pas un
  // critère du client. Quand l'ensemble demandé n'a aucune valeur sur ce critère
  // — « les SCPI avec le meilleur alpha » — mieux vaut la liste non classée sous
  // le bandeau qui le dit qu'un écran vide.
  it('lâche le critère de classement avant tout critère du client', () => {
    expect(relaxationOrder({ sort_defined: true, ter_max: true, aum_min: true }))
      .toEqual(['sort_defined', 'aum_min', 'ter_max'])
    // Absent quand aucun tri d'intention n'est actif (clic sur une colonne).
    expect(relaxationOrder({ ter_max: true })).toEqual(['ter_max'])
  })

  it('ignore les clés non relâchables (structurantes)', () => {
    expect(relaxationOrder({ sri_max: true, universe: true } as Record<string, boolean>)).toEqual([])
  })

  it('RELAXABLE_ORDER n\'inclut aucun filtre structurant (hors secteur, dernier recours)', () => {
    for (const k of ['universe', 'asset_class', 'envelopes', 'region', 'sri_max', 'sfdr']) {
      expect(RELAXABLE_ORDER as readonly string[]).not.toContain(k)
    }
  })

  // Secteur : structurant en principe mais relâchable en TOUT DERNIER (filet mis-parse
  // NLP « value »/« high yield » → secteur). Doit être présent ET en dernière position.
  it('secteur est relâchable, mais en dernière position (dernier recours)', () => {
    expect(RELAXABLE_ORDER as readonly string[]).toContain('sector')
    expect(RELAXABLE_ORDER[RELAXABLE_ORDER.length - 1]).toBe('sector')
    // Présent → relâché, mais toujours en queue derrière les filtres de confort.
    const order = relaxationOrder({ ter_max: true, sector: true, aum_min: true })
    expect(order).toEqual(['aum_min', 'ter_max', 'sector'])
    expect(relaxLabel('sector')).toBe('Secteur')
  })
})

describe('relaxLabel', () => {
  it('donne un libellé lisible, identité en repli', () => {
    expect(relaxLabel('ter_max')).toBe('Frais')
    expect(relaxLabel('inconnu')).toBe('inconnu')
  })
})

// Fonds obligataires datés (à échéance) : découvrabilité du sous-univers daté.
// Avant le correctif, aucune notion d'échéance n'existait — « obligataire daté 2028 »
// retombait sur ~4 260 fonds obligataires indifférenciés. buildParams/filtersFromParams
// doivent porter target_maturity + les bornes de millésime en round-trip.
describe('params — fonds à échéance (obligataire daté)', () => {
  it('sérialise target_maturity et les bornes de millésime', () => {
    const f: ParsedFilters = { target_maturity: true, maturity_year_min: 2027, maturity_year_max: 2030 }
    const sp = buildParams(f, 1, 'data_completeness', 'desc')
    expect(sp.get('target_maturity')).toBe('true')
    expect(sp.get('maturity_year_min')).toBe('2027')
    expect(sp.get('maturity_year_max')).toBe('2030')
  })

  it('n\'émet rien quand le filtre échéance est absent', () => {
    const sp = buildParams({}, 1, 'data_completeness', 'desc')
    expect(sp.has('target_maturity')).toBe(false)
    expect(sp.has('maturity_year_min')).toBe(false)
    expect(sp.has('maturity_year_max')).toBe(false)
  })

  it('round-trip URL → filtres', () => {
    const sp = buildParams({ target_maturity: true, maturity_year_min: 2028 }, 1, 'data_completeness', 'desc')
    const f = filtersFromParams(sp)
    expect(f.target_maturity).toBe(true)
    expect(f.maturity_year_min).toBe(2028)
    expect(f.maturity_year_max).toBeUndefined()
  })

})

// Régression : le filtre de référencement (assureur / contrat) hérité de l'onglet
// Assurances vie disparaissait dès qu'on tapait une nouvelle recherche texte — le
// handler ne reconstruisait l'URL/les filtres qu'avec `q=`, écrasant insurers/
// contracts. Ces helpers isolent la préservation, réutilisée au montage et dans
// handleSearch.
// Toute recherche soumise fait table rase : la portée n'est plus REPRISE des
// filtres courants mais RECALCULÉE depuis le cabinet — les deux vivaient dans le
// même champ `insurers`, et les distinguer après coup revenait à deviner.

describe('searchUrlWithReferencing — URL de recherche préservant l\'assureur', () => {
  // Régression possible, pas encore vue : l'onglet Recherche a deux écrans, et
  // /recherche redirige vers /recherche/resultat dès qu'il porte un paramètre.
  // Cette fonction sert à la page de RÉSULTATS pour réécrire sa propre adresse.
  // Si elle repointait vers /recherche, chaque réécriture serait redirigée vers
  // les résultats, qui réécriraient vers /recherche : boucle infinie. Les autres
  // gardes de ce bloc ne lisent que la query et laisseraient passer celle-là.
  it('vise la page de résultats, jamais l\'écran de réglages', () => {
    const url = searchUrlWithReferencing('etf monde', {})
    expect(url.split('?')[0]).toBe('/recherche/resultat')
  })

  it('inclut la requête texte ET l\'assureur', () => {
    const url = searchUrlWithReferencing('fonds actions européennes', { insurers: ['BNP Paribas Cardif'] })
    const sp = new URLSearchParams(url.split('?')[1])
    expect(sp.get('q')).toBe('fonds actions européennes')
    expect(sp.get('insurer')).toBe('BNP Paribas Cardif')
  })

  it('inclut le contrat quand il est le référencement actif', () => {
    const url = searchUrlWithReferencing('etf monde', { contracts: ['BNP::Cardif Elite'] })
    const sp = new URLSearchParams(url.split('?')[1])
    expect(sp.get('q')).toBe('etf monde')
    expect(sp.get('contracts')).toBe('BNP::Cardif Elite')
  })

  it('n\'émet que q= sans référencement (recherche libre normale)', () => {
    const url = searchUrlWithReferencing('amundi', {})
    const sp = new URLSearchParams(url.split('?')[1])
    expect(sp.get('q')).toBe('amundi')
    expect(sp.has('insurer')).toBe(false)
    expect(sp.has('contracts')).toBe(false)
  })

  it('round-trip : l\'URL produite se relit en filtre insurers via filtersFromParams', () => {
    const url = searchUrlWithReferencing('action', { insurers: ['Spirica'] })
    const f = filtersFromParams(new URLSearchParams(url.split('?')[1]))
    expect(f.insurers).toEqual(['Spirica'])
    expect(f.free_text).toBeUndefined() // `q=` n'est pas un filtre dur, il repart en NLP
  })
})

// countActiveFilters : compte les catégories de filtres DURS actives — pour le
// badge « Filtres » de l'accueil, où l'on peut raisonner par filtres.
// Doit ignorer requête texte, intention de tri et préférences douces (qui ne sont
// pas des contraintes de screener).
describe('countActiveFilters — badge accueil', () => {
  it('renvoie 0 pour un objet vide', () => {
    expect(countActiveFilters({})).toBe(0)
  })

  it('compte une catégorie par filtre dur (tableau, scalaire, booléen)', () => {
    const f: ParsedFilters = { sfdr: [8, 9], region: ['usa'], ter_max: 2, no_entry_fee: true }
    expect(countActiveFilters(f)).toBe(4) // sfdr, region, ter_max, no_entry_fee
  })

  it('un tableau vide ne compte pas', () => {
    expect(countActiveFilters({ envelopes: [], sri_max: 4 })).toBe(1)
  })

  it('ignore le texte, le tri d\'intention et les préférences douces', () => {
    const f: ParsedFilters = {
      free_text: 'amundi',
      sort_intent: { field: 'ter', dir: 'asc' },
      prefs: { income: true, novice: true },
    }
    expect(countActiveFilters(f)).toBe(0)
  })

  it('ne compte pas un booléen à false', () => {
    expect(countActiveFilters({ has_kid: false })).toBe(0)
  })

  // Le comptage travaille sur liste BLANCHE : une clé inconnue (un ancien `chips` resté
  // dans un instantané de session, par exemple) ne compte jamais pour un filtre. Sinon le
  // panneau annonce un filtre de plus qu'il n'en montre, et propose « Effacer » sur des
  // réglages invisibles.
  it('ignore une clé parasite, quelle qu\'elle soit', () => {
    const perime = { sri_max: 3, chips: ['Risque faible'], lubie: 42 } as unknown as ParsedFilters
    expect(countActiveFilters(perime)).toBe(1)
  })
})

// L'autre moitié de la liste blanche : elle doit rester COMPLÈTE. Une clé de filtre qu'on
// oublierait d'y ranger serait muette au badge — le symétrique exact du défaut ci-dessus,
// et le seul risque qu'une liste blanche introduit.
//
// La source de vérité est le type lui-même, lu dans `types.ts` : c'est le seul endroit
// qu'on ne peut pas oublier de mettre à jour en ajoutant un filtre.
describe('FILTER_KEYS — la liste blanche couvre tout ParsedFilters', () => {
  it('aucune clé du type ne reste hors des deux listes', () => {
    const src = readFileSync(resolve(__dirname, '../lib/types.ts'), 'utf8')
    const bloc = src.match(/export type ParsedFilters = \{([\s\S]*?)\n\};/)
    expect(bloc).not.toBeNull()
    // Les clés de premier niveau : une accolade imbriquée (`prefs`) est indentée plus
    // profond, donc écartée par l'ancrage sur exactement deux espaces.
    const cles = [...bloc![1].matchAll(/^ {2}([a-z_0-9]+)\??:/gmu)].map((m) => m[1])
    expect(cles.length).toBeGreaterThan(35) // garde-fou : le motif n'a pas cessé de mordre
    const classees = new Set<string>([...FILTER_KEYS, ...NON_FILTER_KEYS])
    expect(cles.filter((k) => !classees.has(k))).toEqual([])
  })

  it('les deux listes ne se recoupent pas', () => {
    const nf = new Set<string>(NON_FILTER_KEYS)
    expect(FILTER_KEYS.filter((k) => nf.has(k))).toEqual([])
  })
})

// 🛑 LE PANNEAU NE DOIT JAMAIS COMPTER UN FILTRE QU'IL NE MONTRE PAS.
//
// Le badge « Filtres » compte, et « Effacer » promet d'ôter, tout ce que porte
// `ParsedFilters`. Un filtre qu'aucune case ne rend visible fait donc annoncer
// « 4 filtres » à un panneau qui n'en montre que deux.
//
// Cas connus : `chips`, un tableau de libellés que le comptage prendrait pour un
// filtre ; `exclude_sectors`, `exclude_regions` et
// `currency` : de vrais filtres, que seule la phrase produit (« peu exposé tech »,
// « hors US », « fonds monétaire euro ») et qu'aucune famille du panneau ne sait régler.
// Ils atteignent l'écran de réglages parce que celui de résultat lui reverse ce qu'il a
// compris.
//
// D'où cette garde, qui ferme la CLASSE plutôt qu'un cas : tout filtre compté est soit
// réglable au panneau, soit déclaré hors panneau (et rendu en puce effaçable au-dessus
// ─── « Marché large » ────────────────────────────────────────────────────────
// Le filtre qui portait la distinction manquante au schéma : `region:['world']`
// dit « titres répartis dans le monde » — vrai de MSCI Water comme de MSCI
// World — là où « ETF monde » chez un CGP veut dire « indice mondial LARGE ».
describe('marché large — aller-retour et relâchement', () => {
  it('sérialise broad_market puis le relit à l\'identique', () => {
    const sp = buildParams({ region: ['world'], broad_market: true }, 1, 'data_completeness', 'desc')
    expect(sp.get('broad_market')).toBe('true')
    expect(filtersFromParams(sp).broad_market).toBe(true)
  })

  it('n\'émet rien quand le filtre est absent ou faux', () => {
    expect(buildParams({}, 1, 'data_completeness', 'desc').has('broad_market')).toBe(false)
    expect(buildParams({ broad_market: false }, 1, 'data_completeness', 'desc').has('broad_market')).toBe(false)
    expect(filtersFromParams(new URLSearchParams()).broad_market).toBeUndefined()
  })

  it('compte comme un filtre actif (sinon le badge mentirait)', () => {
    expect(countActiveFilters({ region: ['world'], broad_market: true })).toBe(2)
  })

  // 🛑 Il se lâche AVANT `sector`, et c'est l'ordre qui compte : le premier
  // écarte les thématiques, le second en impose une. Sur « ETF monde article 9 »
  // à zéro résultat, mieux vaut rendre l'univers complet de la zone que toucher
  // au secteur demandé.
  it('se relâche juste avant le secteur', () => {
    const ordre = relaxationOrder({ broad_market: true, sector: true, ter_max: true })
    expect(ordre.indexOf('broad_market')).toBeLessThan(ordre.indexOf('sector'))
    expect(ordre.indexOf('ter_max')).toBeLessThan(ordre.indexOf('broad_market'))
  })

  it('porte un nom lisible dans le bandeau de relâchement', () => {
    expect(relaxLabel('broad_market')).toBe('Marché large')
  })

  // Sans puce, le CGP verrait 507 lignes au lieu de 751 sans savoir pourquoi.
  it('se dit en puce sur l\'écran de résultat', () => {
    const chips = chipsFromFilters({ region: ['world'], broad_market: true })
    expect(chips.some((c) => (c.keys as string[]).includes('broad_market'))).toBe(true)
  })
})

// des familles). La source de vérité est `FilterFamilies` lui-même.
describe('aucun filtre compté ne reste invisible au panneau', () => {
  it('chaque filtre est réglable au panneau, ou déclaré hors panneau', () => {
    const src = readFileSync(resolve(__dirname, '../components/screener/FilterFamilies.tsx'), 'utf8')
    const reglables = new Set([...src.matchAll(/set\('?"?([a-z_0-9]+)"?'?/gu)].map((m) => m[1]))
    // Garde-fou : si le motif cessait de mordre, tout paraîtrait « hors panneau » et le
    // test resterait vert en ne vérifiant plus rien.
    expect(reglables.size).toBeGreaterThan(25)
    const hors = new Set<string>(CLES_HORS_PANNEAU)
    const invisibles = FILTER_KEYS.filter((k) => !reglables.has(k) && !hors.has(k))
    expect(invisibles).toEqual([])
  })

  it('rien n\'est déclaré hors panneau alors que le panneau sait le régler', () => {
    // Le symétrique : une clé listée à tort ferait afficher une puce en doublon d'une
    // case cochée, juste au-dessus d'elle.
    const src = readFileSync(resolve(__dirname, '../components/screener/FilterFamilies.tsx'), 'utf8')
    const reglables = new Set([...src.matchAll(/set\('?"?([a-z_0-9]+)"?'?/gu)].map((m) => m[1]))
    expect(CLES_HORS_PANNEAU.filter((k) => reglables.has(k))).toEqual([])
  })

  it('les clés hors panneau portent bien une puce, sinon elles resteraient muettes', () => {
    // Une clé hors panneau sans puce serait invisible des DEUX côtés — le pire des cas.
    const parPuce: Record<string, ParsedFilters> = {
      exclude_sectors: { exclude_sectors: ['Technologie'] },
      exclude_regions: { exclude_regions: ['usa'] },
      currency: { currency: ['EUR'] },
    }
    for (const k of CLES_HORS_PANNEAU) {
      const chips = chipsFromFilters(parPuce[k])
      expect(chips.some((c) => (c.keys as string[]).includes(k)), `${k} n'a pas de puce`).toBe(true)
    }
  })
})

// Régression : ISSUE-001 — requête screener par défaut redondante au montage.
// Avant le correctif, /recherche amorçait `filters={}` + `parsing=false`, si bien
// que le tout premier fetch partait à filtres vides → une requête /api/funds par
// défaut (univers complet ~13,8k, tri complétude) qui dépasse le statement timeout
// base (500 transitoire, ~9,7 s), aussitôt supplantée par la requête filtrée.
// computeInitialSearchState amorce désormais l'état de façon synchrone : une requête
// texte non-ISIN gèle le fetch (`parsing=true`) le temps du parse NLP ; ISIN exact
// et filtres d'URL partent directement avec la bonne portée.
describe('computeInitialSearchState — amorçage sans fetch à filtres vides', () => {
  it('gèle le fetch (parsing=true) pour une requête texte NLP', () => {
    const s = computeInitialSearchState('ETF actions monde peu risqué', {}, false)
    expect(s.parsing).toBe(true)
    expect(s.filters).toEqual({})
  })

  it('ISIN exact : recherche ciblée immédiate, sans NLP', () => {
    const s = computeInitialSearchState('FR0010315770', {}, false)
    expect(s.parsing).toBe(false)
    expect(s.filters).toEqual({ free_text: 'FR0010315770' })
  })

  it('filtres d\'URL seuls : part avec la portée exacte, pas de fetch par défaut', () => {
    const url: ParsedFilters = { insurers: ['Suravenir'], universe: ['etf'] }
    const s = computeInitialSearchState('', url, true)
    expect(s.parsing).toBe(false)
    expect(s.filters).toEqual(url)
  })

  it('texte NLP + filtres d\'URL : amorce sur l\'URL, le parse complètera', () => {
    const url: ParsedFilters = { insurers: ['Generali'] }
    const s = computeInitialSearchState('fonds obligataire', url, true)
    expect(s.parsing).toBe(true)
    expect(s.filters).toEqual(url)
  })

  it('ISIN exact + filtres d\'URL : ciblé, superposé aux filtres d\'URL', () => {
    const url: ParsedFilters = { insurers: ['Spirica'] }
    const s = computeInitialSearchState('LU0115773425', url, true)
    expect(s.parsing).toBe(false)
    expect(s.filters).toEqual({ free_text: 'LU0115773425', insurers: ['Spirica'] })
  })

  it('ni requête ni filtre : état vierge, aucun fetch (hasSearched=false en amont)', () => {
    const s = computeInitialSearchState('', {}, false)
    expect(s.parsing).toBe(false)
    expect(s.filters).toEqual({})
  })
})
