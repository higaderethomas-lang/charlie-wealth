import { describe, it, expect } from 'vitest'
import { weightedExposure, topSlices, findOverlaps, holdingKey, canonicalSector, frGeoLabel } from '../lib/lookthrough'

describe('topSlices (troncature camembert : top n + « Autres »)', () => {
  const expo = [
    { label: 'États-Unis', weight: 40 },
    { label: 'France', weight: 25 },
    { label: 'Japon', weight: 15 },
    { label: 'Allemagne', weight: 10 },
    { label: 'Suisse', weight: 6 },
    { label: 'Italie', weight: 3 },
    { label: 'Espagne', weight: 1 },
  ]
  it('regroupe le reliquat au-delà de n en « Autres »', () => {
    const out = topSlices(expo, 5)
    expect(out).toHaveLength(6)
    expect(out[5]).toEqual({ label: 'Autres', weight: 4 })
    expect(out.slice(0, 5).map((e) => e.label)).toEqual(['États-Unis', 'France', 'Japon', 'Allemagne', 'Suisse'])
  })
  it("rend l'exposition telle quelle quand elle tient déjà dans n parts", () => {
    expect(topSlices(expo.slice(0, 3), 5)).toEqual(expo.slice(0, 3))
    expect(topSlices([], 5)).toEqual([])
  })
  it("n'ajoute pas d'« Autres » à zéro (reliquat nul après arrondi)", () => {
    const flat = [...expo.slice(0, 5), { label: 'Poussière', weight: 0.01 }]
    expect(topSlices(flat, 5)).toHaveLength(5)
  })
})

describe('canonicalSector', () => {
  it('rabat les 3 taxonomies du même secteur sur un libellé FR', () => {
    expect(canonicalSector('Technology')).toBe('Technologie')
    expect(canonicalSector('Information Technology')).toBe('Technologie')
    expect(canonicalSector('Technologie')).toBe('Technologie')
  })
  it('est insensible à la casse et aux espaces', () => {
    expect(canonicalSector('  HEALTH CARE ')).toBe('Santé')
    expect(canonicalSector('Healthcare')).toBe('Santé')
  })
  it('écarte le junk (ISIN collé en secteur, artefacts) → null', () => {
    expect(canonicalSector('IT0005588881')).toBeNull()
    expect(canonicalSector('Volatilité sur 1 an (en EUR)')).toBeNull()
    expect(canonicalSector('Unknown')).toBeNull()
    expect(canonicalSector('')).toBeNull()
    expect(canonicalSector(null)).toBeNull()
  })
  it('laisse passer la longue traîne GICS fine telle quelle', () => {
    expect(canonicalSector('Aerospace & Defense')).toBe('Aerospace & Defense')
    expect(canonicalSector('Treasury')).toBe('Treasury')
  })
  it('fait fusionner les variantes dans l\'exposition agrégée (un seul secteur)', () => {
    // 2 fonds : A « Technology » 100 %, B « Technologie » 100 % → 1 ligne à 100
    const rows = [
      { isin: 'A', label: canonicalSector('Technology')!, weight: 1.0 },
      { isin: 'B', label: canonicalSector('Technologie')!, weight: 1.0 },
    ]
    expect(weightedExposure(rows, { A: 0.5, B: 0.5 })).toEqual([{ label: 'Technologie', weight: 100 }])
  })
})

describe('frGeoLabel', () => {
  it('traduit les super-régions Morningstar', () => {
    expect(frGeoLabel('Greater Europe')).toBe('Europe')
    expect(frGeoLabel('Americas')).toBe('Amériques')
    expect(frGeoLabel('Greater Asia')).toBe('Asie')
  })
  it('traduit les variantes développé/émergent dans les DEUX ordres de mots', () => {
    // Régression : Morningstar émet « Europe Developed » MAIS « Developed Asia ».
    // Sans clé inverse, « Developed Asia » resterait en anglais.
    expect(frGeoLabel('Developed Asia')).toBe('Asie développée')
    expect(frGeoLabel('Asia Developed')).toBe('Asie développée')
    expect(frGeoLabel('Emerging Asia')).toBe('Asie émergente')
    expect(frGeoLabel('Europe Developed')).toBe('Europe développée')
    expect(frGeoLabel('Developed Europe')).toBe('Europe développée')
    expect(frGeoLabel('Emerging Europe')).toBe('Europe émergente')
  })
  it('traduit les pays', () => {
    expect(frGeoLabel('Italy')).toBe('Italie')
    expect(frGeoLabel('United States')).toBe('États-Unis')
    expect(frGeoLabel('Japan')).toBe('Japon')
  })
  it('rend « Australasia » compréhensible : Océanie, pas Australasie', () => {
    // Régression : « Australasie » (Australie + Nouvelle-Zélande chez
    // Morningstar) est exact mais illisible sur un document client.
    expect(frGeoLabel('Australasia')).toBe('Océanie')
  })
  it('est insensible à la casse et aux espaces', () => {
    expect(frGeoLabel('  ITALY ')).toBe('Italie')
  })
  it('laisse passer un libellé inconnu tel quel', () => {
    expect(frGeoLabel('Wakanda')).toBe('Wakanda')
  })

  // 🛑 LE REPLI CI-DESSUS EST CE QUI REND CE TEST NÉCESSAIRE. Un libellé non mappé
  // ressort en ANGLAIS, en clair, dans une ventilation française — sans erreur, sans
  // trace, sans rien qui le signale. C'est le contraire d'un plantage : ça se voit
  // seulement à l'œil, sur une fiche, par quelqu'un qui la lit.
  //
  // La liste ci-dessous n'est pas une liste d'envies : ce sont les libellés RÉELLEMENT
  // présents dans `investissement_fund_geos` (les valeurs distinctes au-dessus de 10
  // lignes), dont « Europe - ex Euro », très fréquent, et « Cash », qui n'est même pas
  // une zone.
  it('traduit TOUT ce que la base contient réellement', () => {
    const enBase = [
      'United Kingdom', 'Europe Developed', 'North America', 'Developed Asia',
      'Latin America', 'Greater Asia', 'Americas', 'Greater Europe', 'Emerging Asia',
      'Japan', 'Emerging Europe', 'Middle East', 'United States', 'Australasia',
      'Canada', 'Eurozone', 'Europe - ex Euro', 'France', 'Germany', 'Netherlands',
      'Ireland', 'Italy', 'Belgium', 'Finland', 'Spain', 'Switzerland', 'Sweden',
      'Austria', 'Portugal', 'Denmark', 'Norway', 'Australia', 'Hong Kong', 'China',
      'Singapore', 'Cash', 'Luxembourg', 'Israel', 'World ex-Europe', 'World', 'Greece',
      'New Zealand', 'Poland', 'Brazil', 'Mexico', 'South Africa', 'Chile', 'Taiwan',
      'Czech Republic', 'Hungary', 'Malaysia', 'Indonesia', 'Korea (South)', 'India',
      'Emerging Markets', 'Peru', 'Thailand', 'Philippines', 'Saudi Arabia', 'Colombia',
      'Turkey', 'United Arab Emirates', 'Qatar', 'Kuwait', 'Egypt', 'South Korea',
      'Pakistan',
    ]
    // Un libellé traduit est un libellé qui a CHANGÉ, sauf les quelques noms identiques
    // dans les deux langues — qu'on énumère, pour qu'un oubli ne puisse pas s'y cacher.
    const memeMot = new Set([
      'France', 'Hong Kong', 'Luxembourg', 'Portugal', 'Singapore', 'Israel',
      'Qatar', 'Kuwait', 'Pakistan', 'Chile', 'Colombia', 'Canada', 'Philippines',
    ])
    const anglais = enBase.filter((l) => frGeoLabel(l) === l && !memeMot.has(l))
    expect(anglais).toEqual([])
  })
  it('rabat le vide / reliquat sur « Autres »', () => {
    expect(frGeoLabel(null)).toBe('Autres')
    expect(frGeoLabel('Other')).toBe('Autres')
  })
})

describe('holdingKey', () => {
  it('préfère le ticker (en majuscules)', () => expect(holdingKey('Apple Inc', 'aapl')).toBe('AAPL'))
  it('normalise le nom sans ticker', () => expect(holdingKey('Apple,  Inc.', null)).toBe('apple inc'))
})

describe('findOverlaps', () => {
  it('détecte une ligne détenue par ≥ 2 fonds (par ticker)', () => {
    const out = findOverlaps([
      { isin: 'A', position_name: 'Apple Inc', ticker: 'AAPL', weight: 0.05 },
      { isin: 'B', position_name: 'APPLE INC', ticker: 'AAPL', weight: 0.07 },
      { isin: 'A', position_name: 'Microsoft', ticker: 'MSFT', weight: 0.04 },
    ])
    expect(out.length).toBe(1)
    expect(out[0].ticker).toBe('AAPL')
    expect(out[0].count).toBe(2)
    expect(out[0].max_weight).toBe(7)
  })
  it('exclut les lignes génériques (Autre/Cash…)', () => {
    const out = findOverlaps([
      { isin: 'A', position_name: 'Autre', ticker: null, weight: 0.8 },
      { isin: 'B', position_name: 'autre', ticker: null, weight: 0.7 },
      { isin: 'A', position_name: 'Cash', ticker: null, weight: 0.1 },
      { isin: 'B', position_name: 'Cash', ticker: null, weight: 0.1 },
    ])
    expect(out).toEqual([])
  })
  it('une ligne dans un seul fonds n\'est pas un doublon', () => {
    const out = findOverlaps([
      { isin: 'A', position_name: 'Apple', ticker: 'AAPL', weight: 0.05 },
    ])
    expect(out).toEqual([])
  })
  it('matche par nom normalisé quand pas de ticker', () => {
    const out = findOverlaps([
      { isin: 'A', position_name: 'Nestlé S.A.', ticker: null, weight: 0.03 },
      { isin: 'B', position_name: 'nestlé sa', ticker: null, weight: 0.02 },
    ])
    expect(out.length).toBe(1)
    expect(out[0].count).toBe(2)
  })
})

describe('weightedExposure', () => {
  it('pondère par les poids du portefeuille (contribution = poids fonds × poids ligne)', () => {
    // A pèse 75 % (100 % USA), B pèse 25 % (100 % Europe) → USA 75, Europe 25.
    const rows = [
      { isin: 'A', label: 'USA', weight: 1.0 },
      { isin: 'B', label: 'Europe', weight: 1.0 },
    ]
    const out = weightedExposure(rows, { A: 0.75, B: 0.25 })
    expect(out).toEqual([{ label: 'USA', weight: 75 }, { label: 'Europe', weight: 25 }])
  })
  it('normalise sur les seuls fonds porteurs de la ventilation', () => {
    // A (60 %) porte la donnée, B (40 %) non → on renormalise sur A → 100 %.
    const out = weightedExposure([{ isin: 'A', label: 'USA', weight: 1.0 }], { A: 0.6, B: 0.4 })
    expect(out).toEqual([{ label: 'USA', weight: 100 }])
  })
  it('fusionne par clé (un même pays sous deux libellés)', () => {
    const rows = [
      { isin: 'A', key: 'DE', label: 'Germany', weight: 1.0 },
      { isin: 'B', key: 'DE', label: 'Allemagne', weight: 1.0 },
    ]
    const out = weightedExposure(rows, { A: 0.5, B: 0.5 })
    expect(out.length).toBe(1)
    expect(out[0].weight).toBe(100)
  })
  it('renvoie [] si aucun fonds porteur n\'a de poids', () => {
    expect(weightedExposure([{ isin: 'A', label: 'USA', weight: 1 }], { B: 1 })).toEqual([])
    expect(weightedExposure([], {})).toEqual([])
  })
})
