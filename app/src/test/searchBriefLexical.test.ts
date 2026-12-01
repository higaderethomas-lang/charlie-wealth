import { describe, it, expect } from "vitest";
import { lexicalSearchFilters, restreindreAuxFondsSiDemande, texteUtile } from "@/lib/searchBriefLexical";
import { ENUMS } from "@/lib/screenerParams";

// Le plancher déterministe de la recherche : ce que le CGP voit filtrer quand
// `/api/parse` ne répond pas (quota IA, garde anti-robot, panne, clé absente).
// Avant lui, la phrase entière partait en recherche PAR NOM et l'écran montrait
// des fonds sans rapport. Une régression ici, c'est ce retour en arrière.

describe("lexicalSearchFilters — ce qui est écrit est filtré", () => {
  it("lit classe d'actif, zone et intention de tri d'une demande ordinaire", () => {
    const f = lexicalSearchFilters(
      "je voudrais trouver un fonds actions européennes performant avec peu de frais",
    );
    expect(f.asset_class).toEqual(["action"]);
    expect(f.region).toEqual(["europe"]);
    // « peu de frais » l'emporte sur « performant » : c'est le critère chiffré.
    expect(f.sort_intent).toEqual({ field: "ongoing_charges", dir: "asc" });
  });

  it("lit le type de produit et l'enveloppe : « un ETF MSCI World éligible PEA »", () => {
    const f = lexicalSearchFilters("un ETF MSCI World éligible PEA");
    expect(f.universe).toEqual(["etf"]);
    expect(f.region).toEqual(["world"]);
    expect(f.envelopes).toEqual(["PEA"]);
  });

  it("lit un plafond de frais chiffré et le secteur", () => {
    const f = lexicalSearchFilters("des ETF technologie américains à moins de 0,3 % de frais");
    expect(f.ter_max).toBe(0.3);
    expect(f.sector).toEqual(["Technologie"]);
    expect(f.region).toEqual(["usa"]);
  });

  it("lit un fonds obligataire daté avec son millésime", () => {
    const f = lexicalSearchFilters("un fonds obligataire daté 2029 en assurance vie");
    expect(f.asset_class).toEqual(["obligation"]);
    expect(f.target_maturity).toBe(true);
    expect(f.maturity_year_min).toBe(2029);
    expect(f.envelopes).toEqual(["AV-FR"]);
  });

  it("lit le SRI seulement quand la phrase le nomme", () => {
    expect(lexicalSearchFilters("fonds diversifié SRI 3 max").sri_max).toBe(3);
    // « 4 fonds » ne dit rien du risque : un nombre nu n'est pas un SRI.
    expect(lexicalSearchFilters("4 fonds actions").sri_max).toBeUndefined();
  });

  it("range le profil d'allocation SEULEMENT sur un diversifié", () => {
    expect(lexicalSearchFilters("fonds diversifié prudent").allocation_profile).toEqual(["prudent"]);
    // Sur une demande d'actions, « prudent » qualifie le CLIENT : en faire un
    // filtre viderait l'écran.
    expect(lexicalSearchFilters("des actions pour un client prudent").allocation_profile).toBeUndefined();
  });
});

describe("lexicalSearchFilters — négations", () => {
  it("exclut un secteur nommé après un marqueur de négation", () => {
    const f = lexicalSearchFilters("un fonds actions US mais sans pétrole");
    expect(f.exclude_sectors).toEqual(["Énergie"]);
    expect(f.sector).toBeUndefined();
  });

  it("exclut une zone : « hors Chine »", () => {
    const f = lexicalSearchFilters("des fonds durables hors Chine");
    expect(f.exclude_regions).toEqual(["china"]);
    expect(f.region).toBeUndefined();
  });
});

describe("lexicalSearchFilters — durabilité", () => {
  it("distingue le LABEL officiel de l'article SFDR", () => {
    expect(lexicalSearchFilters("des fonds labellisés ISR").labels).toEqual(["isr"]);
    // « durable » est déclaratif : c'est l'article SFDR, pas un label vérifié.
    expect(lexicalSearchFilters("des fonds durables").sfdr).toEqual([8, 9]);
    expect(lexicalSearchFilters("des fonds durables").labels).toBeUndefined();
  });

  it("lit l'article cité explicitement", () => {
    expect(lexicalSearchFilters("quels supports article 9").sfdr).toEqual([9]);
    expect(lexicalSearchFilters("des fonds article 8").sfdr).toEqual([8]);
  });
});

describe("le mot « fonds » restreint l'univers quand la demande classe", () => {
  // 🛑 « le fonds le plus performant » rendait SANDISK (+3 613 %) et « le fonds
  // le plus gros » rendait Bitcoin : le superlatif honorait le critère mais pas
  // le NOM du produit, alors qu'il le faisait déjà pour « ETF » et « SCPI ».
  it("écarte les titres vifs et les cryptos d'un classement de fonds", () => {
    const f = lexicalSearchFilters("le fonds le plus performant");
    expect(f.universe).toBeDefined();
    expect(f.universe).not.toContain("action");
    expect(f.universe).not.toContain("crypto");
    expect(f.universe).toContain("opcvm");
    expect(f.universe).toContain("etf");
  });

  it("vaut aussi pour l'encours, d'où sortait Bitcoin", () => {
    expect(lexicalSearchFilters("le fonds le plus gros").universe)
      .not.toContain("crypto");
  });

  it("ne touche pas à un univers déjà nommé", () => {
    // Sinon « les ETF les moins chers » deviendrait « ETF ou SCPI ou OPCVM… ».
    expect(lexicalSearchFilters("les ETF les moins chers").universe).toEqual(["etf"]);
  });

  it("laisse « fonds actions » lire sa classe d'actif", () => {
    const f = lexicalSearchFilters("les fonds actions les plus performants");
    expect(f.asset_class).toEqual(["action"]);
    expect(f.universe).not.toContain("action");
  });
});

describe("lexicalSearchFilters — ce qu'il ne faut PAS extraire", () => {
  it("ne rend rien sur un nom de fonds, qui doit partir en recherche texte", () => {
    expect(lexicalSearchFilters("je cherche Carmignac Patrimoine")).toEqual({});
    // 🛑 Le mot « fonds » ne suffit PAS : cette phrase ne fait que NOMMER, elle
    // ne classe rien. Poser un univers ici la détournerait de la recherche par
    // nom, qui est le bon comportement.
    expect(lexicalSearchFilters("le fonds R-co Valor")).toEqual({});
  });

  it("ne double pas l'univers SCPI d'une classe immobilier", () => {
    const f = lexicalSearchFilters("des SCPI de rendement");
    expect(f.universe).toEqual(["scpi"]);
    expect(f.asset_class).toBeUndefined();
  });

  it("ne lit pas « private equity » comme une demande d'actions cotées", () => {
    const f = lexicalSearchFilters("des fonds de private equity accessibles en PER");
    expect(f.universe).toEqual(["fcpr"]);
    expect(f.asset_class).toBeUndefined();
  });

  it("ne prend pas « assurance vie » pour le secteur Finance", () => {
    const f = lexicalSearchFilters("un fonds en assurance vie");
    expect(f.envelopes).toEqual(["AV-FR"]);
    expect(f.sector).toBeUndefined();
  });

  it("n'émet que des valeurs du vocabulaire fermé du screener", () => {
    const f = lexicalSearchFilters(
      "des ETF actions technologie européennes labellisés ISR en PEA, gestion passive",
    );
    for (const [cle, allowed] of [
      ["universe", ENUMS.universe], ["asset_class", ENUMS.asset_class],
      ["region", ENUMS.region], ["sector", ENUMS.sector],
      ["envelopes", ENUMS.envelopes], ["management_style", ENUMS.management_style],
    ] as const) {
      for (const v of (f as Record<string, string[] | undefined>)[cle] ?? []) {
        expect(allowed as readonly string[]).toContain(v);
      }
    }
  });
});

describe("texteUtile — la formule d'amorce n'est pas un nom de fonds", () => {
  it("retire l'amorce sans manger le mot suivant", () => {
    // La recherche texte exige que TOUS les mots soient sous-chaînes d'un même
    // fonds : « je » et « cherche » n'en sont d'aucun.
    expect(texteUtile("je cherche Carmignac Patrimoine")).toBe("Carmignac Patrimoine");
    expect(texteUtile("montre-moi les fonds Comgest")).toBe("Comgest");
    // « trouve » ne doit pas se servir dans « trouver » et laisser un « r ».
    expect(texteUtile("je voudrais trouver Sextant Grand Large")).toBe("Sextant Grand Large");
  });

  it("garde la phrase quand elle n'est QUE de l'amorce", () => {
    // Une recherche vide ramènerait tout l'univers : pire qu'un écran vide.
    expect(texteUtile("je cherche")).toBe("je cherche");
  });
});

// ─── Question calculée (Lot 2) ────────────────────────────────────────────────
// Le tri d'une demande superlative se lit maintenant par le registre
// (`fundCriteria`) : superlatif × critère × horizon. Quatre formulations étaient
// écrites en dur ici, et tout le reste tombait sur « meilleur » → performance.
describe("lexicalSearchFilters — intention de tri par question calculée", () => {
  it("🛑 « le meilleur Sharpe sur 5 ans » ne trie plus par performance 3 ans", () => {
    // « meilleur » attrapait la phrase et la classait par performance_3y : un
    // critère que personne n'avait nommé, sur un horizon que personne n'avait
    // demandé. Sharpe 5 ans n'existant pas en base, on replie sur 3 ans.
    expect(lexicalSearchFilters("le meilleur Sharpe sur 5 ans").sort_intent)
      .toEqual({ field: "sharpe_3y", dir: "desc" });
  });

  it("suit l'horizon écrit dans la phrase", () => {
    expect(lexicalSearchFilters("les fonds actions les plus performants sur 5 ans").sort_intent)
      .toEqual({ field: "performance_5y", dir: "desc" });
    expect(lexicalSearchFilters("les ETF les plus performants sur 1 an").sort_intent)
      .toEqual({ field: "performance_1y", dir: "desc" });
  });

  it("classe sur les critères que le lexique ignorait", () => {
    expect(lexicalSearchFilters("les fonds les mieux notés").sort_intent)
      .toEqual({ field: "morningstar_rating", dir: "desc" });
    expect(lexicalSearchFilters("les fonds au plus long historique").sort_intent)
      .toEqual({ field: "track_record_years", dir: "desc" });
    expect(lexicalSearchFilters("les fonds avec le meilleur alpha").sort_intent)
      .toEqual({ field: "alpha_3y", dir: "desc" });
    expect(lexicalSearchFilters("les fonds avec la meilleure rétrocession").sort_intent)
      .toEqual({ field: "retrocession_cgp", dir: "desc" });
  });

  it("🛑 la plus faible perte max se trie en DÉCROISSANT (colonne négative)", () => {
    expect(lexicalSearchFilters("les fonds avec la plus faible perte max").sort_intent)
      .toEqual({ field: "max_drawdown_3y", dir: "desc" });
  });

  it("garde les formulations sans superlatif, que le registre ne lit pas", () => {
    // « peu de frais », « performant », « plus stable », « encours important »
    // ne portent ni « plus » ni « moins » : le lecteur générique ne classe rien
    // sans direction, ces tournures restent lues telles quelles.
    expect(lexicalSearchFilters("un fonds actions avec peu de frais").sort_intent)
      .toEqual({ field: "ongoing_charges", dir: "asc" });
    expect(lexicalSearchFilters("un fonds actions européennes performant").sort_intent)
      .toEqual({ field: "performance_3y", dir: "desc" });
    expect(lexicalSearchFilters("un fonds plus stable").sort_intent)
      .toEqual({ field: "volatility_1y", dir: "asc" });
    expect(lexicalSearchFilters("des ETF au plus gros encours").sort_intent)
      .toEqual({ field: "aum_eur", dir: "desc" });
  });

  it("ne trie rien quand la phrase ne classe pas", () => {
    expect(lexicalSearchFilters("un ETF MSCI World éligible PEA").sort_intent).toBeUndefined();
  });

  // Régression : ces listes sont écrites à la main et l'entité
  // décide de l'accord. « le fonds le plus gros » classait par encours, « la
  // SCPI la plus grosse » ne classait RIEN — l'écran rendait Corum Origin
  // (3,8 Md€) en tête alors qu'IMMORENTE en pèse 4,4. Une forme oubliée ne se
  // voit pas : elle ne trie pas, sans rien signaler.
  it("classe pareil au masculin, au féminin et au pluriel", () => {
    const encours = { field: "aum_eur", dir: "desc" };
    for (const q of [
      "le fonds le plus gros",
      "la SCPI la plus grosse",
      "les SCPI les plus grosses",
      "le plus grand fonds",
      "la plus grande SCPI",
      "les plus importantes SCPI",
    ]) {
      expect(lexicalSearchFilters(q).sort_intent, q).toEqual(encours);
    }

    const frais = { field: "ongoing_charges", dir: "asc" };
    for (const q of ["les fonds les moins chers", "la SCPI la moins chere", "les parts les moins cheres"]) {
      expect(lexicalSearchFilters(q).sort_intent, q).toEqual(frais);
    }

    const vol = { field: "volatility_1y", dir: "asc" };
    for (const q of ["un fonds moins volatil", "une SCPI moins volatile", "des parts moins volatiles"]) {
      expect(lexicalSearchFilters(q).sort_intent, q).toEqual(vol);
    }
  });
});

describe("restreindreAuxFondsSiDemande — la règle vaut pour les DEUX chemins", () => {
  // 🛑 Régression. La règle vivait
  // dans `lexicalSearchFilters`, donc uniquement sur le filet de secours. Le
  // chemin nominal est `/api/parse` : pour « le fonds le plus performant » le
  // modèle rend {sort_intent} SANS univers, et l'écran listait D-Wave Quantum,
  // Rigetti et Carvana — des actions. Corriger le lexique ne corrigeait rien de
  // ce que voit l'utilisateur.
  const duModele = { sort_intent: { field: "performance_3y", dir: "desc" as const } };

  it("restreint des filtres venus du modèle, pas seulement du lexique", () => {
    const f = restreindreAuxFondsSiDemande("le fonds le plus performant", duModele);
    expect(f.universe).toBeDefined();
    expect(f.universe).not.toContain("action");
    expect(f.universe).not.toContain("crypto");
    expect(f.sort_intent).toEqual(duModele.sort_intent);   // le tri est préservé
  });

  it("ne touche pas aux filtres du modèle qui nomment déjà un univers", () => {
    const f = restreindreAuxFondsSiDemande("les ETF les plus performants",
      { ...duModele, universe: ["etf"] });
    expect(f.universe).toEqual(["etf"]);
  });

  it("ne restreint pas une phrase qui ne classe pas", () => {
    expect(restreindreAuxFondsSiDemande("le fonds R-co Valor", {}).universe).toBeUndefined();
  });

  it("ne restreint pas une phrase sans le mot", () => {
    expect(restreindreAuxFondsSiDemande("les plus performants", duModele).universe)
      .toBeUndefined();
  });
});
