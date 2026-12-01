import { describe, it, expect } from 'vitest'
import { fees as pptxFees } from '../lib/pptx/theme'
import { pct, fmtFees, fmtAum, fmtAumShort, dt, fmtSharpe, fmtYears, productTypeLabel, capitalize, feeFracToPct, annualizeCumul, annualizeForType, perfNetteClient, CONTRACT_FEE_DEFAULTS, groupeName, isPropertyVehicle, ongoingChargeLabel, ongoingChargeShort } from '../lib/format'

// F4 : les frais courants d'une SCPI/OPCI sont des frais de gestion sur loyers, pas
// un TER (% de l'actif/an). Ne pas les étiqueter « TER » (Corum Origin, 13,2 %).
describe('libellé des frais selon le type de produit (F4)', () => {
  it('détecte les véhicules pierre-papier (SCPI/OPCI/SCI)', () => {
    expect(isPropertyVehicle('scpi')).toBe(true)
    expect(isPropertyVehicle('opci')).toBe(true)
    expect(isPropertyVehicle('SCI')).toBe(true)
    expect(isPropertyVehicle('opcvm')).toBe(false)
    expect(isPropertyVehicle('etf')).toBe(false)
    expect(isPropertyVehicle('action')).toBe(false) // REIT = vrai TER
    expect(isPropertyVehicle(null)).toBe(false)
  })
  it('étiquette « Frais de gestion » pour la pierre-papier, « OCF/TER » sinon', () => {
    expect(ongoingChargeLabel('scpi')).toBe('Frais de gestion')
    expect(ongoingChargeLabel('etf')).toBe('Frais courants (OCF/TER)')
  })
  it('libellé court : « Gestion » vs « TER »', () => {
    expect(ongoingChargeShort('scpi')).toBe('Gestion')
    expect(ongoingChargeShort('opcvm')).toBe('TER')
  })
})

describe('groupeName', () => {
  it('retire le préfixe « Groupe » redondant', () => {
    expect(groupeName('Groupe Apicil (mutualiste)')).toBe('Apicil (mutualiste)')
    expect(groupeName('Groupe Foyer')).toBe('Foyer')
  })
  it('laisse intacts les noms sans préfixe', () => {
    expect(groupeName('AXA')).toBe('AXA')
    expect(groupeName('Groupama')).toBe('Groupama') // « Groupama » ≠ « Groupe … »
  })
  it('gère vide/absent', () => {
    expect(groupeName(null)).toBe('')
    expect(groupeName(undefined)).toBe('')
    expect(groupeName('')).toBe('')
  })
})

describe('pct', () => {
  it('returns dash for null', () => expect(pct(null)).toBe('-'))
  it('returns dash for undefined', () => expect(pct(undefined)).toBe('-'))
  it('formats positive without sign by default', () => expect(pct(5.5)).toBe('5,5 %'))
  it('adds + sign when requested and positive', () => expect(pct(5.5, true)).toBe('+5,5 %'))
  it('no + for zero even with sign', () => expect(pct(0, true)).toBe('0,0 %'))
  it('formats negative correctly', () => expect(pct(-3.2)).toBe('-3,2 %'))
  // Garde nommée : les assertions ci-dessus portent le caractère, mais à l'œil
  // rien ne distingue U+202F d'une espace ordinaire. Sans ce test, un « corrigez
  // donc cette espace bizarre » bien intentionné repasserait en U+0020 et la
  // valeur pourrait de nouveau se couper de son unité en fin de ligne.
  it('sépare la valeur de son unité par une espace fine insécable (U+202F)', () => {
    expect(pct(5.5).codePointAt(3)).toBe(0x202f)
    expect(pct(5.5)).not.toContain(' ')
  })
})

// La garde ci-dessus ne tenait QUE `pct`. `fmtAumShort`, ajoutée plus tard, est
// passée à côté et rendait « 62 Md€ » avec une espace ordinaire — sur la colonne
// Encours du screener, le bandeau de réponse calculée et la fiche fonds. Un
// helper d'unité qui n'est pas dans cette liste peut diverger sans que rien ne
// le dise, alors on les tient tous, y compris ceux qu'on ajoutera : le test
// échouera à l'ajout plutôt qu'à la lecture d'un écran.
describe('helpers d\'unité — espace fine insécable partout', () => {
  const cas: Array<[string, string]> = [
    ['pct', pct(5.5)],
    ['fmtAum', fmtAum(2_500_000_000)],
    ['fmtAumShort ≥ 10 Md', fmtAumShort(62_000_000_000)],
    ['fmtAumShort 1–10 Md', fmtAumShort(3_800_000_000)],
    ['fmtAumShort ≥ 100 M', fmtAumShort(528_000_000)],
    ['fmtAumShort 1–100 M', fmtAumShort(12_000_000)],
    ['fmtAumShort < 1 M', fmtAumShort(400_000)],
    ['fmtYears', fmtYears(16.2) ?? ''],
  ]

  // On vise le caractère qui PRÉCÈDE l'unité, pas toute la chaîne : « < 1 M€ »
  // porte une espace ordinaire légitime après le « < », qui ne sépare rien.
  it.each(cas)('%s pose U+202F juste avant son unité', (_nom, rendu) => {
    const m = rendu.match(/(.)(Md€|M€|%|ans?)$/)
    expect(m, `unité introuvable dans « ${rendu} »`).not.toBeNull()
    expect(m![1].codePointAt(0), `« ${rendu} »`).toBe(0x202f)
  })
})

describe('feeFracToPct', () => {
  // Régression : la base stocke les frais en fraction (0.018), l'UI attend des %.
  // Avant correctif, la liste affichait "0,0 %" car la fraction n'était pas convertie.
  it('returns null for null/undefined', () => {
    expect(feeFracToPct(null)).toBe(null)
    expect(feeFracToPct(undefined)).toBe(null)
  })
  it('converts a standard OPCVM TER fraction to percent', () => expect(feeFracToPct(0.018)).toBe(1.8))
  it('converts a cheap ETF fraction', () => expect(feeFracToPct(0.0009)).toBe(0.09))
  it('converts an SCPI fee-on-rent fraction (>=0.1) correctly', () => expect(feeFracToPct(0.18)).toBe(18))
  it('handles zero', () => expect(feeFracToPct(0)).toBe(0))
})

describe('annualizeCumul', () => {
  // La base stocke les perfs 3y/5y en cumulé ; l'UI affiche de l'annualisé (%/an).
  // Doit rester aligné avec la fonction SQL inv_annualize() (vue + RPC).
  it('returns null for null/undefined', () => {
    expect(annualizeCumul(null, 3)).toBe(null)
    expect(annualizeCumul(undefined, 5)).toBe(null)
  })
  it('annualise un cumulé 3 ans positif', () => expect(annualizeCumul(57.5, 3)).toBe(16.35))
  it('annualise un cumulé 5 ans positif', () => expect(annualizeCumul(127, 5)).toBe(17.82))
  it('annualise un cumulé négatif (perte)', () => expect(annualizeCumul(-30, 3)).toBe(-11.21))
  it('cumulé sur 1 an reste inchangé', () => expect(annualizeCumul(12, 1)).toBe(12))
  it('renvoie null si perte >= 100 % (base <= 0)', () => {
    expect(annualizeCumul(-100, 3)).toBe(null)
    expect(annualizeCumul(-150, 3)).toBe(null)
  })
  it('gère zéro', () => expect(annualizeCumul(0, 3)).toBe(0))
})

describe('annualizeForType', () => {
  // SCPI/livret = taux annuels (déjà annualisés) → renvoyés tels quels.
  it('annualise un OPCVM (cumulé)', () => expect(annualizeForType(57.5, 3, 'opcvm')).toBe(16.35))
  it('annualise un ETF (cumulé)', () => expect(annualizeForType(57.5, 3, 'etf')).toBe(16.35))
  it('ne touche PAS une SCPI (taux annuel)', () => expect(annualizeForType(6.06, 3, 'scpi')).toBe(6.06))
  it('ne touche PAS un livret', () => expect(annualizeForType(3, 3, 'livret')).toBe(3))
  // Le 3 ans d'une SCPI à série plate ou coupée est effacé en base (NULL) : il
  // s'affiche absent, jamais « 0,0 % ». Un vrai 0 calculé reste un chiffre.
  it('SCPI sans 3 ans : absent, pas 0', () => expect(pct(annualizeForType(null, 3, 'scpi'), true)).toBe('-'))
  it('SCPI à 0 calculé : affiché', () => {
    expect(annualizeForType(0, 3, 'scpi')).toBe(0)
    expect(pct(annualizeForType(0, 3, 'scpi'), true)).toBe(pct(0, true))
  })
  it('annualise quand product_type inconnu/null', () => expect(annualizeForType(57.5, 3, null)).toBe(16.35))
  it('renvoie null si valeur absente', () => expect(annualizeForType(null, 3, 'scpi')).toBe(null))
})

describe('perfNetteClient', () => {
  // La perf VL est DÉJÀ nette du fonds → on ne déduit QUE le frais de gestion
  // du contrat. Jamais de double comptage du TER ni de la rétrocession.
  it('returns null when perf is null/undefined', () => {
    expect(perfNetteClient(null, 0.8)).toBe(null)
    expect(perfNetteClient(undefined, 0.8)).toBe(null)
  })
  it('déduit les frais de gestion du contrat (AV)', () =>
    expect(perfNetteClient(16.35, 0.8)).toBe(15.55))
  it('PEA/CTO sans frais d\'enveloppe → perf inchangée', () =>
    expect(perfNetteClient(16.35, 0)).toBe(16.35))
  it('traite un frais absent comme 0', () =>
    expect(perfNetteClient(10, null)).toBe(10))
  it('perf négative reste cohérente après déduction', () =>
    expect(perfNetteClient(-5, 0.8)).toBe(-5.8))
  it('barème par défaut : AV-FR 0,8 %, PEA 0 %, PER 0,6 %', () => {
    expect(CONTRACT_FEE_DEFAULTS['AV-FR']).toBe(0.8)
    expect(CONTRACT_FEE_DEFAULTS['PEA']).toBe(0)
    expect(CONTRACT_FEE_DEFAULTS['PER']).toBe(0.6)
  })
})

describe('fmtAum', () => {
  it('returns dash for null', () => expect(fmtAum(null)).toBe('-'))
  it('converts raw euros to M€', () => {
    // 500 000 000 = 500 M€
    expect(fmtAum(500_000_000)).toContain('M€')
  })
  it('rounds large amounts to nearest 100M€', () => {
    // 2 300 000 000 = 2300 M€ → rounds to 2 300 M€
    const result = fmtAum(2_300_000_000)
    expect(result).toContain('M€')
    expect(result).toContain('2')
  })
})

describe('productTypeLabel', () => {
  it('returns null for null input', () => expect(productTypeLabel(null)).toBe(null))
  it('maps opcvm', () => expect(productTypeLabel('opcvm')).toBe('OPCVM'))
  it('maps etf', () => expect(productTypeLabel('etf')).toBe('ETF'))
  it('maps scpi', () => expect(productTypeLabel('scpi')).toBe('SCPI'))
  it('capitalizes unknown types', () => expect(productTypeLabel('unknown-type')).toBe('Unknown-type'))
})

describe('capitalize', () => {
  it('returns null for null', () => expect(capitalize(null)).toBe(null))
  it('capitalizes first letter', () => expect(capitalize('hello')).toBe('Hello'))
  it('preserves already capitalized', () => expect(capitalize('Hello')).toBe('Hello'))
})

describe('fmtYears', () => {
  it('returns null for null', () => expect(fmtYears(null)).toBe(null))
  it('formats years with label', () => expect(fmtYears(5)).toBe('5,0 ans'))
})

describe('fmtSharpe', () => {
  it('returns dash for null', () => expect(fmtSharpe(null)).toBe('-'))
  it('formats to 2 decimals', () => expect(fmtSharpe(1.234)).toContain('1,23'))
})

describe('dt', () => {
  it('returns dash for null/undefined', () => {
    expect(dt(null)).toBe('-')
    expect(dt(undefined)).toBe('-')
  })
  it('formats an ISO date to fr-FR', () => expect(dt('2019-11-07')).toBe('07/11/2019'))
  // Régression DICI : "07/11/2019" (JJ/MM/AAAA) ne doit PAS devenir le 11 juillet
  // (interprétation US MM/JJ de new Date). Jour et mois restent à leur place.
  it('handles a French DD/MM/YYYY string without swapping day/month', () =>
    expect(dt('07/11/2019')).toBe('07/11/2019'))
  it('returns the raw string for an unparseable value', () =>
    expect(dt('pas une date')).toBe('pas une date'))
})

// 🛑 Les frais s'écrivent avec deux décimales sous le point de pourcentage.
// `pct` arrondissait au dixième : tout l'univers low cost s'affichait « 0,0 % »,
// et le bandeau de réponse du screener (« 0,01 % ») semblait contredire la ligne
// du tableau juste en dessous. Au-delà du point, le dixième suffit.
describe("fmtFees", () => {
  it("distingue les frais sous 1 %", () => {
    expect(fmtFees(0.01)).toBe("0,01 %");
    expect(fmtFees(0.05)).toBe("0,05 %");
    expect(fmtFees(0.07)).toBe("0,07 %");
    expect(fmtFees(0.3)).toBe("0,30 %");
  });

  it("s'en tient au dixième au-delà du point", () => {
    expect(fmtFees(1.45)).toBe("1,5 %");
    expect(fmtFees(2)).toBe("2,0 %");
  });

  it("n'invente rien quand la valeur manque", () => {
    expect(fmtFees(null)).toBe("-");
    expect(fmtFees(undefined)).toBe("-");
    // Zéro reste zéro : c'est au bandeau de décider s'il veut le nommer.
    expect(fmtFees(0)).toBe("0,00 %");
  });
});

// Le deck PowerPoint a ses propres formateurs (NC pour l'absence, virgule FR).
// Les frais doivent y suivre la MÊME règle que sur l'écran, sinon le document
// remis au client contredit la fiche qu'on vient de lui montrer.
describe('fees (thème PPTX) — même règle que fmtFees', () => {
  it('donne le même chiffre que le web sur les valeurs présentes', () => {
    for (const v of [0.01, 0.05, 0.09, 0.3, 1.45, 2]) {
      expect(pptxFees(v)).toBe(fmtFees(v))
    }
  })

  it("garde la convention du deck quand la valeur manque", () => {
    // Le web écrit « - », le document « n.c. » : chacun sa convention.
    expect(pptxFees(null)).not.toBe('-')
    expect(pptxFees(null)).toBe(pptxFees(undefined))
  })
})
