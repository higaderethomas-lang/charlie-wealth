import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { useRef, useState } from 'react'

import { useDialogKeyboard } from '../lib/dialogKeyboard'

// Une fenêtre qui s'annonce `aria-modal="true"` ne doit pas laisser la tabulation
// parcourir la page DERRIÈRE elle : pour qui navigue au clavier, elle serait
// inatteignable. Ces tests
// figent les deux comportements attendus et la distinction modal / non modal.

function Fenetre({ trap = true, onClose }: { trap?: boolean; onClose: () => void }) {
  const card = useRef<HTMLDivElement>(null)
  useDialogKeyboard({ open: true, card, onClose, trap })
  return (
    <div>
      <button>dehors-avant</button>
      <div ref={card} tabIndex={-1} data-testid="carte">
        <button>premier</button>
        <button>dernier</button>
      </div>
      <button>dehors-apres</button>
    </div>
  )
}

describe('useDialogKeyboard', () => {
  it('ferme sur Échap', () => {
    const onClose = vi.fn()
    render(<Fenetre onClose={onClose} />)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('donne le focus à la carte à l\'ouverture', () => {
    render(<Fenetre onClose={() => {}} />)
    expect(document.activeElement).toBe(screen.getByTestId('carte'))
  })

  it('ramène la tabulation dans la fenêtre quand le focus est dehors', () => {
    render(<Fenetre onClose={() => {}} />)
    screen.getByText('dehors-avant').focus()
    fireEvent.keyDown(window, { key: 'Tab' })
    expect(document.activeElement).toBe(screen.getByText('premier'))
  })

  it('boucle du dernier au premier', () => {
    render(<Fenetre onClose={() => {}} />)
    screen.getByText('dernier').focus()
    fireEvent.keyDown(window, { key: 'Tab' })
    expect(document.activeElement).toBe(screen.getByText('premier'))
  })

  it('boucle du premier au dernier avec Maj+Tab', () => {
    render(<Fenetre onClose={() => {}} />)
    screen.getByText('premier').focus()
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(screen.getByText('dernier'))
  })

  it('ne piège pas un panneau non modal, mais l\'y ferme quand même', () => {
    const onClose = vi.fn()
    render(<Fenetre trap={false} onClose={onClose} />)
    // Sans piège : ni prise de focus à l'ouverture…
    expect(document.activeElement).not.toBe(screen.getByTestId('carte'))
    screen.getByText('dehors-avant').focus()
    fireEvent.keyDown(window, { key: 'Tab' })
    // …ni capture de la tabulation : le focus reste où le navigateur l'emmène.
    expect(document.activeElement).toBe(screen.getByText('dehors-avant'))
    // Échap reste actif : toute fenêtre doit se fermer au clavier.
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('REPREND le focus quand du code le déplace hors de la fenêtre', () => {
    // Cas du mur de contact, mesuré au clavier.
    //
    // Un piège qui n'écoute que `Tab` retient le focus qui CIRCULE, rien contre un
    // focus DÉPLACÉ par du code. Or les trois écrans qui produisent un résultat signalent
    // le geste — ce qui lève le mur — puis naviguent. Le mur, monté au layout, survit à
    // la navigation ; son effet d'ouverture ne rejoue pas, et le focus posé ensuite par
    // le routeur sur la nouvelle page arrive en dernier, donc gagne.
    //
    // Le focus resterait alors sur le résultat, derrière un voile opaque : muré à l'œil,
    // lisible à l'oreille. Invisible à la souris — sans navigation, le focus entrait bien.
    render(<Fenetre onClose={() => {}} />)
    expect(document.activeElement).toBe(screen.getByTestId('carte'))
    // Ce que fait le routeur après la navigation :
    screen.getByText('dehors-apres').focus()
    expect(document.activeElement).toBe(screen.getByTestId('carte'))
  })

  it('laisse le focus circuler dans la fenêtre sans le ramener sur la carte', () => {
    // Le garde ne doit pas rendre les champs inutilisables : cliquer dans le formulaire
    // déplace le focus DANS la carte, et il doit y rester.
    render(<Fenetre onClose={() => {}} />)
    screen.getByText('premier').focus()
    expect(document.activeElement).toBe(screen.getByText('premier'))
  })

  it('rend le focus à son origine à la fermeture, sans le reprendre', () => {
    // Le garde est retiré AVANT la restauration : sinon fermer la fenêtre laisserait le
    // focus dans une carte démontée.
    function Hote() {
      const [ouvert, setOuvert] = useState(false)
      return (
        <div>
          <button onClick={() => setOuvert((o) => !o)}>bascule</button>
          {ouvert && <Fenetre onClose={() => {}} />}
        </div>
      )
    }
    render(<Hote />)
    const declencheur = screen.getByText('bascule')
    // Le bouton porte le focus au moment où il ouvre la fenêtre : c'est lui l'origine.
    declencheur.focus()
    fireEvent.click(declencheur)
    expect(document.activeElement).toBe(screen.getByTestId('carte'))
    fireEvent.click(declencheur)
    expect(screen.queryByTestId('carte')).toBeNull()
    expect(document.activeElement).toBe(declencheur)
  })

  it('appelle la fermeture COURANTE, pas celle capturée à l\'ouverture', () => {
    // Garde contre la fermeture obsolète : l'écouteur n'est posé qu'une fois,
    // il doit malgré tout voir la dernière version de `onClose`.
    const premier = vi.fn()
    const second = vi.fn()
    function Hote() {
      const [n, setN] = useState(0)
      return (
        <div>
          <button onClick={() => setN(1)}>changer</button>
          <Fenetre onClose={n === 0 ? premier : second} />
        </div>
      )
    }
    render(<Hote />)
    fireEvent.click(screen.getByText('changer'))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(premier).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
  })
})
