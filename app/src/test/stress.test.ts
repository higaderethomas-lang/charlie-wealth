import { describe, it, expect } from 'vitest'
import {
  SCENARIOS,
  R2_MIN,
  RESIDUAL_VOL_MAX,
  COVERAGE_MIN,
  isPublishable,
  aggregateBetas,
  scenarioImpact,
  impactEur,
  type FundBetas,
} from '../lib/stress'

/** Fonds estimé, sain : bien décrit par les facteurs. */
const fonds = (isin: string, o: Partial<FundBetas> = {}): FundBetas => ({
  isin,
  beta_eq: 1,
  beta_govt: 0,
  beta_hy: 0,
  r2: 0.95,
  volatility: 0.14,
  residual_vol: 0.03,
  n_points: 700,
  basis: 'estime',
  ...o,
})

describe('isPublishable', () => {
  it('accepte un fonds bien décrit par les facteurs', () => {
    expect(isPublishable(fonds('A'))).toBe(true)
  })

  it('accepte un monétaire : r2 nul mais rien à expliquer', () => {
    // Le cas que le r2 seul rejetterait à tort. « Insensible » est ici la bonne
    // réponse, pas un aveu d'échec.
    expect(isPublishable(fonds('B', { r2: 0.01, volatility: 0.005, residual_vol: 0.005 }))).toBe(true)
  })

  it('rejette une série cassée : bouge beaucoup, expliquée par rien', () => {
    // Cas réel rencontré en base : un ETF MSCI World dont la VL n'a baissé que
    // de 6,7 % pendant que l'indice perdait 19,8 %.
    expect(isPublishable(fonds('C', { r2: 0.22, volatility: 0.13, residual_vol: 0.12 }))).toBe(false)
  })

  it('accepte un fonds euros sans jamais regarder son r2', () => {
    const fe = fonds('FE_X', { r2: null, volatility: 0, residual_vol: 0, beta_eq: 0, basis: 'garanti' })
    expect(isPublishable(fe)).toBe(true)
  })

  it('tranche exactement aux deux seuils', () => {
    expect(isPublishable(fonds('D', { r2: R2_MIN, residual_vol: 0.9 }))).toBe(true)
    expect(isPublishable(fonds('E', { r2: R2_MIN - 0.001, residual_vol: RESIDUAL_VOL_MAX }))).toBe(true)
    expect(isPublishable(fonds('F', { r2: R2_MIN - 0.001, residual_vol: RESIDUAL_VOL_MAX + 0.001 }))).toBe(false)
  })
})

describe('aggregateBetas', () => {
  it('pondère les bêtas par les poids', () => {
    const agg = aggregateBetas(
      [{ isin: 'A', weight: 60 }, { isin: 'B', weight: 40 }],
      [fonds('A', { beta_eq: 1 }), fonds('B', { beta_eq: 0.5 })],
    )
    expect(agg.eq).toBeCloseTo(0.8, 10)
    expect(agg.coverage).toBeCloseTo(1, 10)
    expect(agg.uncovered).toEqual([])
  })

  it('normalise des poids qui ne somment pas à 100', () => {
    const agg = aggregateBetas(
      [{ isin: 'A', weight: 3 }, { isin: 'B', weight: 1 }],
      [fonds('A', { beta_eq: 1 }), fonds('B', { beta_eq: 0 })],
    )
    expect(agg.eq).toBeCloseTo(0.75, 10)
  })

  it("ne renormalise PAS sur les seules lignes couvertes", () => {
    // Le piège central : renormaliser ferait disparaître le trou, et un
    // portefeuille à moitié illisible afficherait l'impact de sa moitié lisible
    // comme s'il valait pour le tout.
    const agg = aggregateBetas(
      [{ isin: 'A', weight: 50 }, { isin: 'CASSE', weight: 50 }],
      [fonds('A', { beta_eq: 1 }), fonds('CASSE', { r2: 0.1, residual_vol: 0.2 })],
    )
    expect(agg.eq).toBeCloseTo(0.5, 10)
    expect(agg.coverage).toBeCloseTo(0.5, 10)
    expect(agg.uncovered).toEqual(['CASSE'])
  })

  it('compte un fonds absent de la réponse comme non couvert', () => {
    const agg = aggregateBetas(
      [{ isin: 'A', weight: 50 }, { isin: 'INCONNU', weight: 50 }],
      [fonds('A')],
    )
    expect(agg.coverage).toBeCloseTo(0.5, 10)
    expect(agg.uncovered).toEqual(['INCONNU'])
  })

  it('compte le capital garanti comme couvert, à bêta nul', () => {
    const agg = aggregateBetas(
      [{ isin: 'A', weight: 50 }, { isin: 'FE_X', weight: 50 }],
      [
        fonds('A', { beta_eq: 1 }),
        fonds('FE_X', { beta_eq: 0, r2: null, volatility: 0, residual_vol: 0, basis: 'garanti' }),
      ],
    )
    expect(agg.eq).toBeCloseTo(0.5, 10)
    expect(agg.coverage).toBeCloseTo(1, 10)
    expect(agg.guaranteedWeight).toBeCloseTo(0.5, 10)
  })

  it('rend une agrégation nulle sur un portefeuille vide ou à poids nuls', () => {
    expect(aggregateBetas([], [fonds('A')]).coverage).toBe(0)
    expect(aggregateBetas([{ isin: 'A', weight: 0 }], [fonds('A')]).coverage).toBe(0)
  })

  it('ignore un poids négatif au lieu de le soustraire', () => {
    const agg = aggregateBetas(
      [{ isin: 'A', weight: 100 }, { isin: 'B', weight: -50 }],
      [fonds('A', { beta_eq: 1 }), fonds('B', { beta_eq: 1 })],
    )
    expect(agg.eq).toBeCloseTo(1, 10)
  })
})

describe('scenarioImpact', () => {
  const agg = { eq: 0.5, govt: 0.2, hy: 0.1, coverage: 1, uncovered: [], guaranteedWeight: 0 }

  it('somme les trois contributions', () => {
    const s = { key: 'k', label: 'l', eq: -0.2, govt: -0.1, hy: -0.05, calibration: '', observed: true }
    // 0,5×(−0,20) + 0,2×(−0,10) + 0,1×(−0,05) = −0,125
    expect(scenarioImpact(agg, s)).toBeCloseTo(-0.125, 10)
  })

  it('rend une perte sur chacun des trois scénarios livrés, pour un portefeuille actions', () => {
    const actions = { eq: 1, govt: 0, hy: 0, coverage: 1, uncovered: [], guaranteedWeight: 0 }
    for (const s of SCENARIOS) expect(scenarioImpact(actions, s)).toBeLessThan(0)
  })

  it('laisse un capital garanti intact dans tous les scénarios', () => {
    const garanti = { eq: 0, govt: 0, hy: 0, coverage: 1, uncovered: [], guaranteedWeight: 1 }
    for (const s of SCENARIOS) expect(scenarioImpact(garanti, s)).toBe(0)
  })

  it('fait perdre le portefeuille obligataire sur le scénario de taux, pas sur le choc actions', () => {
    // Un portefeuille souverain : c'est 2022 qui le blesse, pas avril 2025.
    const oblig = { eq: 0.05, govt: 1, hy: 0, coverage: 1, uncovered: [], guaranteedWeight: 0 }
    const taux = SCENARIOS.find((s) => s.key === 'taux')!
    const actions = SCENARIOS.find((s) => s.key === 'actions')!
    expect(scenarioImpact(oblig, taux)).toBeLessThan(scenarioImpact(oblig, actions))
  })
})

describe('SCENARIOS', () => {
  it('porte une calibration sur chaque scénario', () => {
    for (const s of SCENARIOS) expect(s.calibration.length).toBeGreaterThan(20)
  })

  it("marque comme non observé le seul scénario que nos séries ne couvrent pas", () => {
    // 2008 et le Covid sont hors de portée (nos VL commencent en 2021) : un
    // scénario qui n'a pas été mesuré ne doit jamais se présenter comme relevé.
    expect(SCENARIOS.filter((s) => !s.observed).map((s) => s.key)).toEqual(['krach'])
  })

  it('ne glisse aucun cadratin dans un texte affiché', () => {
    for (const s of SCENARIOS) {
      expect(s.label).not.toMatch(/—/)
      expect(s.calibration).not.toMatch(/—/)
    }
  })
})

describe('impactEur', () => {
  it('convertit en euros quand le montant est connu', () => {
    expect(impactEur(-0.1, 500_000)).toBeCloseTo(-50_000, 6)
  })

  it('rend null sans montant', () => {
    expect(impactEur(-0.1, null)).toBeNull()
    expect(impactEur(-0.1, Number.NaN)).toBeNull()
  })
})

describe('seuil de couverture', () => {
  it('reste un seuil strictement compris entre zéro et un', () => {
    expect(COVERAGE_MIN).toBeGreaterThan(0)
    expect(COVERAGE_MIN).toBeLessThan(1)
  })
})
