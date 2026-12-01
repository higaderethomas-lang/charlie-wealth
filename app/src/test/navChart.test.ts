import { describe, it, expect } from 'vitest'
import { PERIODS, seriesSpanYears, periodEnabled, navLineColor, echantillonner, ticksAnnuels } from '../components/fund/NavChart'
import type { NavPointHF } from '../lib/types'

// Période plus longue que l'ancienneté du fonds.
//
// Un fonds de ~4 ans ne doit pas proposer un bouton « 5A » actif affichant ~4 ans de
// perf étiquetés 5 ans (doublon de « Max »). periodEnabled doit désactiver toute
// période non couverte par l'amplitude réelle de la série (même garde que
// KpiStrip.hasPeriod).

const DAY = 24 * 60 * 60 * 1000

// Série mensuelle synthétique couvrant `years` années jusqu'à aujourd'hui.
function seriesSpanning(years: number): NavPointHF[] {
  const now = Date.now()
  const start = now - years * 365.25 * DAY
  const points = Math.max(2, Math.round(years * 12))
  const out: NavPointHF[] = []
  for (let i = 0; i < points; i++) {
    const t = start + ((now - start) * i) / (points - 1)
    out.push({ date: new Date(t).toISOString().slice(0, 10), nav: 100 + i })
  }
  return out
}

const get = (label: string) => PERIODS.find((p) => p.label === label)!

describe('seriesSpanYears', () => {
  it('mesure l’amplitude du plus ancien au plus récent point', () => {
    expect(seriesSpanYears(seriesSpanning(4))).toBeGreaterThan(3.7)
    expect(seriesSpanYears(seriesSpanning(4))).toBeLessThan(4.3)
  })
  it('vaut 0 pour une série vide ou à un seul point', () => {
    expect(seriesSpanYears([])).toBe(0)
    expect(seriesSpanYears([{ date: '2024-01-01', nav: 100 }])).toBe(0)
  })
})

describe('periodEnabled — garde-fou des périodes vs ancienneté', () => {
  it('fonds de ~4 ans : 5A désactivé, 3A/1A/Max actifs (période non couverte)', () => {
    const data = seriesSpanning(4)
    expect(periodEnabled(data, get('5A'))).toBe(false)
    expect(periodEnabled(data, get('3A'))).toBe(true)
    expect(periodEnabled(data, get('1A'))).toBe(true)
    expect(periodEnabled(data, get('Max'))).toBe(true)
  })

  it('fonds de ~6 ans : toutes les périodes actives', () => {
    const data = seriesSpanning(6)
    for (const p of PERIODS) expect(periodEnabled(data, p)).toBe(true)
  })

  it('fonds de ~2 ans : 3A et 5A désactivés, 1A et Max actifs', () => {
    const data = seriesSpanning(2)
    expect(periodEnabled(data, get('3A'))).toBe(false)
    expect(periodEnabled(data, get('5A'))).toBe(false)
    expect(periodEnabled(data, get('1A'))).toBe(true)
    expect(periodEnabled(data, get('Max'))).toBe(true)
  })

  it('tolérance 0,25 an : un fonds à 4,8 ans garde 5A actif', () => {
    expect(periodEnabled(seriesSpanning(4.8), get('5A'))).toBe(true)
  })

  it('Max reste actif dès 2 points même sur un historique très court', () => {
    const data = seriesSpanning(0.5)
    expect(periodEnabled(data, get('Max'))).toBe(true)
    expect(periodEnabled(data, get('1A'))).toBe(false)
  })

  it('série à un seul point : aucune période active, pas même Max', () => {
    const data: NavPointHF[] = [{ date: '2024-01-01', nav: 100 }]
    for (const p of PERIODS) expect(periodEnabled(data, p)).toBe(false)
  })
})

// Une perte se trace en `danger`, pas en `warn`.
//
// Sur la fiche d'un fonds en perte, le pourcentage (« -1,5 % ») est rouge dans les
// tuiles, au-dessus du graphe et dans le tableau du screener : la COURBE qui dessine ce
// même chiffre doit l'être aussi. design.md §2 : `danger` = perte, `warn` =
// avertissement de risque moyen.
describe('navLineColor — le sens du token de statut', () => {
  it('trace une perte en danger, comme le chiffre qu’elle porte', () => {
    expect(navLineColor(false)).toBe('var(--color-danger)')
    expect(navLineColor(false)).not.toContain('warn')
  })

  it('trace un gain en ok', () => {
    expect(navLineColor(true)).toBe('var(--color-ok)')
  })
})

// L'axe X est temporel, pas une suite de points (catégoriel) : une série au pas
// hebdomadaire puis quotidien tasserait sinon ses premières années dans une fraction de
// la largeur. Et l'échantillonnage garde la dernière VL.
describe('echantillonner — la dernière VL reste sur la courbe', () => {
  it('garde le dernier point quand la longueur n’est pas un multiple du pas', () => {
    const pts = Array.from({ length: 779 }, (_, i) => i)
    const out = echantillonner(pts)
    expect(out[out.length - 1]).toBe(778)
    expect(out[0]).toBe(0)
    expect(out.length).toBeLessThanOrEqual(262)
  })

  it('rend une série courte telle quelle', () => {
    expect(echantillonner([1, 2, 3])).toEqual([1, 2, 3])
  })

  it('ne duplique pas le dernier point quand il tombe déjà sur le pas', () => {
    const out = echantillonner(Array.from({ length: 401 }, (_, i) => i))
    expect(out.filter((v) => v === 400)).toHaveLength(1)
  })
})

describe('ticksAnnuels — un libellé au 1er janvier de chaque année', () => {
  it('pose les 1er janvier compris dans la période', () => {
    const ticks = ticksAnnuels(new Date(2023, 9, 14).getTime(), new Date(2026, 9, 7).getTime())
    expect(ticks.map((t) => new Date(t).getFullYear())).toEqual([2024, 2025, 2026])
    expect(ticks.every((t) => new Date(t).getMonth() === 0 && new Date(t).getDate() === 1)).toBe(true)
  })

  it('aucune graduation pour une période vide ou inversée', () => {
    expect(ticksAnnuels(NaN, NaN)).toEqual([])
    expect(ticksAnnuels(10, 5)).toEqual([])
  })
})
