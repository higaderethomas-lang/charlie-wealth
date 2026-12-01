import { describe, it, expect, vi } from "vitest";
import { SIMULATEURS, SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";
import { defaultValues, withDefaults, type CalcValues, type SimulateurDef } from "@/lib/simulateurs/types";
import { exempleDescription } from "@/lib/simulateurs/exemple";
import { guideForPath } from "@/lib/pageGuide";
import { simulateursMetadata } from "@/lib/pagesSeo";
import * as exemples from "@/lib/promptExamples";
import { routeQuery, matchSimulateurs } from "@/lib/simulateurs/match";
import { horsCatalogue } from "@/lib/simulateurs/horsCatalogue";
import { sanitizeParsedCalc } from "@/lib/simulateurs/parse";
import { SITE_URL } from "@/lib/site";

// Sujets hors périmètre : IFI, droits de donation et de succession, démembrement,
// quasi-usufruit, transmission et sujets voisins. Ne pas implémenter.
// Aucun simulateur ne les traite, et aucun texte ne les nomme.
//
// Cette garde lit tout ce que l'écran peut montrer d'un simulateur : titre,
// description, alias, champs, options, aides, exemples, et le RÉSULTAT
// (indicateurs, constats, graphiques, tableaux, notes, références), calculé sur
// les valeurs types et sur chaque variante d'option.

const SUJETS =
  /\bIFI\b|donation|succession|dutreil|préciput|preciput|matrimonia|mécénat|mecenat|\bDMTG\b|774\s*bis|\b(?:art\.?|articles?)\s*(?:964|968)\b|\b(?:964|968)\s+(?:et suivants\s+)?(?:du\s+)?CGI\b/i;

/** Identifiants de simulateurs hors périmètre : aucun ne doit exister. */
const HORS_PERIMETRE = [
  "assurance-vie-succession", "av-vs-capitalisation", "comparaison-sas-sarl",
  "compare-regimes-matrimoniaux", "dernier-vivant", "differe-paiement",
  "donation-cession", "donation-gfa", "donation-nette", "donation-partage-soulte",
  "dpt-reinco", "droits-cession", "droits-donation-succession", "droits-partage",
  "exo-partage", "graduelle-residuelle", "holding-animatrice-evaluation",
  "ifi-placements-coefficient", "ifi", "masse-successorale", "mecenat",
  "paiement-fractionne", "penalites-succession", "preciput", "rachat-capitalisation",
  "reversion-usufruit", "territorialite-dmtg", "transmission-capitalisation",
  "demembrement", "quasi-usufruit",
];

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => {
      throw new Error("hors ligne");
    },
    rpc: () => Promise.reject(new Error("hors ligne")),
  },
}));

/** Toutes les chaînes d'un objet, à n'importe quelle profondeur. */
function chaines(x: unknown, out: string[] = []): string[] {
  if (typeof x === "string") out.push(x);
  else if (Array.isArray(x)) for (const e of x) chaines(e, out);
  else if (x && typeof x === "object") for (const v of Object.values(x)) chaines(v, out);
  return out;
}

/** Valeurs types, puis chaque option de chaque champ à choix, une à la fois. */
function variantes(def: SimulateurDef): CalcValues[] {
  const base = defaultValues(def);
  const out: CalcValues[] = [base];
  for (const f of def.fields) {
    if (f.type === "enum") for (const o of f.options ?? []) out.push({ ...base, [f.key]: o.value });
    if (f.type === "bool") out.push({ ...base, [f.key]: !base[f.key] });
    if (f.type === "eur" && typeof f.default === "number") out.push({ ...base, [f.key]: f.default * 10 });
  }
  return out;
}

function textesVisibles(): { ou: string; texte: string }[] {
  const out: { ou: string; texte: string }[] = [];
  for (const def of SIMULATEURS) {
    out.push({ ou: `${def.id}:title`, texte: def.title });
    out.push({ ou: `${def.id}:description`, texte: def.description });
    for (const a of def.aliases ?? []) out.push({ ou: `${def.id}:alias`, texte: a });
    for (const f of def.fields) {
      out.push({ ou: `${def.id}:${f.key}`, texte: f.label });
      if (f.help) out.push({ ou: `${def.id}:${f.key}:help`, texte: f.help });
      for (const o of f.options ?? []) out.push({ ou: `${def.id}:${f.key}:${o.value}`, texte: o.label });
    }
    const ex = exempleDescription(def);
    if (ex) out.push({ ou: `${def.id}:exemple`, texte: ex });
    for (const t of chaines(simulateursMetadata(def.id))) out.push({ ou: `${def.id}:seo`, texte: t });
  }
  for (const [nom, liste] of Object.entries(exemples)) {
    for (const t of chaines(liste)) out.push({ ou: `exemples:${nom}`, texte: t });
  }
  for (const chemin of ["/", "/simulateurs", "/simulateurs/analyse-portefeuille", "/portefeuille", "/frais", "/partenaires", "/recherche"]) {
    for (const t of chaines(guideForPath(chemin))) out.push({ ou: `aide:${chemin}`, texte: t });
  }
  for (const t of chaines(simulateursMetadata(undefined))) out.push({ ou: "seo:/simulateurs", texte: t });
  return out;
}

describe("simulateurs : aucun sujet hors périmètre, ni dans la copie ni dans un résultat", () => {
  it("titres, descriptions, alias, champs, options, exemples, aide et métadonnées", () => {
    const fautifs = textesVisibles().filter((t) => SUJETS.test(t.texte));
    expect(fautifs).toEqual([]);
  });

  it("résultats : indicateurs, constats, graphiques, tableaux, notes et références", () => {
    const fautifs: string[] = [];
    for (const def of SIMULATEURS) {
      for (const v of variantes(def)) {
        let textes: string[];
        try {
          textes = chaines(def.compute(withDefaults(def, v)));
        } catch {
          continue; // une variante incalculable n'affiche rien
        }
        for (const t of textes) if (SUJETS.test(t)) fautifs.push(`${def.id} : ${t}`);
      }
    }
    expect([...new Set(fautifs)]).toEqual([]);
  });
});

describe("simulateurs hors périmètre : ni au registre, ni au plan du site", () => {
  it("aucun id hors périmètre au registre, aucune passerelle vers un tel id", () => {
    for (const id of HORS_PERIMETRE) expect(SIMULATEUR_BY_ID[id], id).toBeUndefined();
    for (const def of SIMULATEURS) {
      for (const r of def.related ?? []) expect(HORS_PERIMETRE, `${def.id} → ${r}`).not.toContain(r);
    }
  });

  it("aucune famille « Transmission » au catalogue", () => {
    expect(SIMULATEURS.map((d) => d.category as string)).not.toContain("transmission");
  });

  it("aucun id hors périmètre au plan du site", async () => {
    const { default: sitemap } = await import("@/app/sitemap");
    const urls = (await sitemap()).map((u) => u.url);
    // Les simulateurs ne font plus partie du produit : aucun ne doit figurer au plan.
    expect(urls.filter((u) => u.includes("/simulateurs")).length).toBe(0);
    for (const id of HORS_PERIMETRE) expect(urls).not.toContain(`${SITE_URL}/simulateurs?sim=${id}`);
  });

  it("un lien ?sim=<id hors périmètre> retombe sur le catalogue", () => {
    for (const id of HORS_PERIMETRE) {
      expect(simulateursMetadata(id).alternates?.canonical, id).toBe("/simulateurs");
    }
  });

  it("le modèle ne peut pas ouvrir un id hors périmètre", () => {
    for (const id of HORS_PERIMETRE) {
      expect(sanitizeParsedCalc({ simulateur_id: id, candidates: [id] })).toEqual({
        simulateurId: null, candidates: [], values: {},
      });
    }
  });
});

describe("demandes sur un sujet hors périmètre : aucun simulateur, aucun chiffre", () => {
  const DEMANDES = [
    "IFI d'un patrimoine immobilier de 2,4 M€",
    "Combien d'impôt sur la fortune immobilière pour 3 M€ ?",
    "Droits de donation sur 200 k€ à un enfant",
    "Je donne 100 000 € à ma fille, combien de droits ?",
    "Droits de succession sur 500 k€ transmis à deux enfants",
    "Démembrement d'un appartement de 400 k€, usufruitier de 65 ans",
    "Donner la nue-propriété d'un appartement en gardant l'usufruit",
    "Le quasi-usufruit sur une somme d'argent de 300 k€",
    "Transmettre 400 k€ avec une clause bénéficiaire d'assurance vie",
    "Pacte Dutreil sur une société de 2 M€",
    "Préciput dans un contrat de mariage",
    "Réduction d'impôt pour mécénat",
  ];

  it("sont reconnues comme hors catalogue", () => {
    for (const d of DEMANDES) expect(horsCatalogue(d), d).toBe(true);
  });

  it("n'ouvrent ni ne proposent aucun simulateur", () => {
    for (const d of DEMANDES) {
      expect(routeQuery(d), d).toEqual({ id: null, candidates: [] });
      expect(matchSimulateurs(d), d).toEqual([]);
    }
  });

  it("n'écartent pas les demandes légitimes voisines", () => {
    for (const d of [
      "Acheter en nue-propriété un appartement de 300 k€",
      "Que donne un crédit de 250 000 € sur 20 ans ?",
      "Le PER donne droit à une déduction, combien d'impôt en moins ?",
      "Que faire d'un héritage de 50 k€ : rembourser ou placer ?",
      "Faire le bilan patrimonial de mon client",
      "Un loyer de 669 € par mois en LMNP",
    ]) {
      expect(horsCatalogue(d), d).toBe(false);
    }
  });
});
