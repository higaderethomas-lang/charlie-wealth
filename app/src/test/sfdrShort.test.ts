import { describe, it, expect } from 'vitest'
import { sfdrShort } from '../lib/sustainability'
import { sfdrText } from '../lib/pptx/theme'

// Une seule fonction sert le deck portefeuille, le deck fonds et le rapport
// d'allocation à l'écran, et aucune ne rend « Art. 6 » sur une valeur absente. « Article 6 » n'est pas l'absence de
// classification : c'est la classification d'un produit qui DÉCLARE ne
// poursuivre aucun objectif de durabilité. L'écrire à la place d'un trou, sur un
// document remis au client, affirme ce que l'émetteur n'a jamais dit.
//
// La purge des articles non sourcés du même jour a porté la population sans
// article de 9 226 à ~15 600 fonds : le raccourci passait de gênant à massif.
describe('sfdrShort', () => {
  it('rend la forme courte des trois articles', () => {
    expect(sfdrShort(6)).toBe('Art. 6')
    expect(sfdrShort(8)).toBe('Art. 8')
    expect(sfdrShort(9)).toBe('Art. 9')
  })

  it('ne transforme JAMAIS une absence en Article 6', () => {
    expect(sfdrShort(null)).toBe('n.c.')
    expect(sfdrShort(undefined)).toBe('n.c.')
  })

  it('refuse une valeur hors nomenclature plutôt que de l\'afficher', () => {
    expect(sfdrShort(7)).toBe('n.c.')
    expect(sfdrShort(0)).toBe('n.c.')
  })

  it('sfdrText des decks délègue à la source unique', () => {
    for (const v of [6, 8, 9, null, undefined, 7]) {
      expect(sfdrText(v as number | null | undefined)).toBe(sfdrShort(v as number | null | undefined))
    }
  })

  it('« n.c. » est bien la convention d\'absence de la charte des decks', () => {
    // theme.ts : « valeurs absentes = "n.c." ». sfdrText la violait seul.
    expect(sfdrText(null)).toBe('n.c.')
  })
})
