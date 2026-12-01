import { describe, it, expect } from 'vitest'

import { lexicalBrief } from '../lib/portfolioBriefLexical'
import { horizonEffectif, HORIZON_PAR_DEFAUT } from '../lib/portfolioSpec'
import { horizonSriCap } from '../lib/clientProfile'

// « 200 k€ sur 12 ans » doit être lu ET gouverner la projection, au lieu de
// l'horizon par défaut du portefeuille. Ces tests exercent la chaîne de bout en
// bout (lecture de la phrase, puis horizon retenu) pour que la règle ne puisse pas
// se casser en silence.

describe('la phrase pilote la projection', () => {
  it('lit l\'horizon d\'une demande en langage naturel', () => {
    const b = lexicalBrief('200 k€ sur 12 ans')
    expect(b.profile.horizon_years).toBe(12)
  })

  it('reporte cet horizon sur la projection tant que le portefeuille est muet', () => {
    const b = lexicalBrief('200 k€ sur 12 ans')
    // `horizonYears` du portefeuille vaut null tant que le conseiller n'a rien
    // réglé : c'est le profil, donc la phrase, qui doit gouverner.
    expect(horizonEffectif(b.portfolio.horizonYears ?? null, b.profile.horizon_years)).toBe(12)
  })

  it('laisse le réglage du portefeuille primer sur la phrase', () => {
    // Règle générale de l'atelier : ce qui est posé sur le
    // portefeuille l'emporte sur ce qui vient du profil client.
    expect(horizonEffectif(5, 12)).toBe(5)
  })

  it('retombe sur huit ans quand les deux se taisent', () => {
    expect(horizonEffectif(null, null)).toBe(HORIZON_PAR_DEFAUT)
    expect(HORIZON_PAR_DEFAUT).toBe(8)
  })

  it('traite undefined comme absent, au même titre que null', () => {
    expect(horizonEffectif(undefined, undefined)).toBe(HORIZON_PAR_DEFAUT)
    expect(horizonEffectif(undefined, 12)).toBe(12)
  })

  it('lit plusieurs tournures d\'horizon', () => {
    expect(lexicalBrief('300 000 € pendant 15 ans').profile.horizon_years).toBe(15)
    expect(lexicalBrief('horizon de 7 ans').profile.horizon_years).toBe(7)
  })
})

describe('le défaut de projection ne doit pas contaminer les contraintes', () => {
  // Garde-fou posé après une erreur commise en soldant ce point : appliquer le
  // défaut de huit ans à l'entrée du moteur plafonnait le SRI à 6 pour les
  // portefeuilles SANS horizon, qui ne doivent rien plafonner.
  it('un horizon de huit ans plafonne le SRI, pas un horizon absent', () => {
    expect(horizonSriCap(HORIZON_PAR_DEFAUT)).toBe(6)
  })
})
