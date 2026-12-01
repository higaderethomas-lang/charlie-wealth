import { describe, it, expect } from "vitest";
import {
  CRITERES_FONDS,
  colonnesClassables,
  critereFondsParCle,
  critereFondsParColonne,
  demandeDeFonds,
  documentationTri,
  libelleQuestionFonds,
  nommeUnFonds,
  readFundQuestion,
  readHorizon,
  resoudreHorizon,
  sensDeTri,
  sensDepuisTri,
  triDeQuestion,
} from "@/lib/fundCriteria";
import { SORTABLE_COLUMNS } from "@/lib/screenerParams";

describe("readFundQuestion — le superlatif dit le sens, le critère dit sur quoi", () => {
  it("lit les deux moitiés d'une question calculée", () => {
    const q = readFundQuestion("le fonds le moins cher de sa catégorie");
    expect(q?.critere.cle).toBe("frais");
    expect(q?.sens).toBe("min");
    expect(q?.colonne).toBe("ongoing_charges");
  });

  it("laisse « meilleur » prendre le sens du critère nommé", () => {
    expect(readFundQuestion("le meilleur ratio de Sharpe")?.sens).toBe("max");
    expect(readFundQuestion("les fonds avec les meilleurs frais")?.sens).toBe("min");
  });

  it("inverse sur « le pire »", () => {
    expect(readFundQuestion("le pire fonds en performance")?.sens).toBe("min");
    expect(readFundQuestion("les pires frais du catalogue")?.sens).toBe("max");
  });

  it("ne classe rien sans superlatif ni sans critère", () => {
    expect(readFundQuestion("des ETF monde éligibles PEA")).toBeNull();
    expect(readFundQuestion("le plus")).toBeNull();
    // Une borne n'est pas un classement (cf. askSuperlatif).
    expect(readFundQuestion("des fonds à plus de 500 M€ d'encours")).toBeNull();
  });

  it("le motif le plus long gagne : « frais d'entrée » n'est pas « frais »", () => {
    expect(readFundQuestion("les fonds avec les frais d'entrée les plus bas")?.colonne).toBe("entry_fee_max");
    expect(readFundQuestion("les fonds avec les frais les plus bas")?.colonne).toBe("ongoing_charges");
  });

  // 🛑 Régression : une entité de partenaire nommée l'emporte toujours. Ses mots
  // (« cher », « performant ») répondent pourtant à ce registre, et lire « le
  // contrat le moins cher » comme une demande de fonds enverrait une recherche
  // de supports là où le conseiller attend un contrat.
  it("se tait quand la phrase nomme un contrat ou un assureur", () => {
    expect(readFundQuestion("le contrat le moins cher")).toBeNull();
    expect(readFundQuestion("l'assureur avec le plus de supports")).toBeNull();
    expect(readFundQuestion("le meilleur PER en frais")).toBeNull();
  });
});

describe("horizon", () => {
  it("lit l'horizon en chiffres comme en lettres", () => {
    expect(readHorizon("les fonds les plus performants sur 5 ans")).toBe(5);
    expect(readHorizon("la meilleure perf sur un an")).toBe(1);
    expect(readHorizon("les fonds les moins chers")).toBeNull();
  });

  it("choisit la colonne de l'horizon demandé", () => {
    expect(readFundQuestion("les fonds les plus performants sur 5 ans")?.colonne).toBe("performance_5y");
    expect(readFundQuestion("la meilleure performance sur 1 an")?.colonne).toBe("performance_1y");
    expect(readFundQuestion("les fonds les plus performants")?.colonne).toBe("performance_3y");
  });

  // 🛑 Le Sharpe 5 ans n'existe pas en base. On replie sur 3 ans ET le libellé
  // dit 3 ans : annoncer « sur 5 ans » un classement fait sur 3 serait un
  // chiffre faux énoncé avec aplomb.
  it("replie un horizon absent sur le plus proche en deçà, et le dit", () => {
    const q = readFundQuestion("le meilleur Sharpe sur 5 ans");
    expect(q?.colonne).toBe("sharpe_3y");
    expect(q?.horizon).toBe(3);
    expect(libelleQuestionFonds(q!)).toBe("le meilleur ratio de Sharpe sur 3 ans");
  });

  it("replie vers le plus court quand rien n'existe en deçà", () => {
    const sharpe = critereFondsParCle("sharpe")!;
    expect(resoudreHorizon(sharpe, 1)).toEqual({ colonne: "sharpe_1y", horizon: 1 });
    // Aucun horizon disponible sous 6 mois : on prend le plus court connu.
    const volatilite = critereFondsParCle("volatilite")!;
    expect(resoudreHorizon(volatilite, 3)).toEqual({ colonne: "volatility_1y", horizon: 1 });
  });

  it("laisse les critères sans horizon intacts", () => {
    const frais = critereFondsParCle("frais")!;
    expect(resoudreHorizon(frais, 5)).toEqual({ colonne: "ongoing_charges", horizon: null });
    expect(libelleQuestionFonds({ critere: frais, sens: "min" })).toBe("les frais les plus bas");
  });
});

// 🛑 max_drawdown_3y est stocké NÉGATIF (−99,6 à 0). « La plus faible perte »
// est donc la valeur la plus HAUTE : le sens humain s'inverse avant le tri.
// Sans cette bascule, la demande sortait les fonds qui ont perdu 99 %.
describe("perte maximale — la colonne est négative", () => {
  it("classe la plus faible perte en décroissant", () => {
    const q = readFundQuestion("le fonds avec la plus faible perte maximale");
    expect(q?.critere.cle).toBe("perte_max");
    expect(q?.sens).toBe("min");
    expect(triDeQuestion(q!)).toEqual({ field: "max_drawdown_3y", dir: "desc" });
  });

  it("et la plus forte perte en croissant", () => {
    const q = readFundQuestion("les fonds avec la plus grosse perte");
    expect(q?.sens).toBe("max");
    expect(triDeQuestion(q!)).toEqual({ field: "max_drawdown_3y", dir: "asc" });
  });

  // 🛑 Régression : « grosse » est un adjectif d'ORIENTATION avant d'être un nom
  // de critère. Tant qu'il figurait dans les motifs de l'encours, il gagnait sur
  // « perte » (motif plus long) et « la plus grosse perte » classait les fonds
  // par taille — un mot qui sert deux fois.
  it("l'adjectif qui oriente ne nomme pas le critère", () => {
    expect(readFundQuestion("les fonds avec la plus grosse perte")?.critere.cle).toBe("perte_max");
    expect(readFundQuestion("le fonds avec le plus gros encours")?.critere.cle).toBe("encours");
    expect(readFundQuestion("le fonds avec le plus gros encours")?.sens).toBe("max");
  });

  it("fait l'aller-retour entre sens humain et sens de tri", () => {
    const perte = critereFondsParCle("perte_max")!;
    expect(sensDeTri(perte, "min")).toBe("desc");
    expect(sensDepuisTri(perte, "desc")).toBe("min");
    const frais = critereFondsParCle("frais")!;
    expect(sensDeTri(frais, "min")).toBe("asc");
    expect(sensDepuisTri(frais, "asc")).toBe("min");
  });
});

describe("critereFondsParColonne — le chemin de retour du bandeau", () => {
  it("retrouve critère et horizon depuis la colonne triée", () => {
    expect(critereFondsParColonne("performance_5y")).toEqual({
      critere: critereFondsParCle("performance"),
      horizon: 5,
    });
    expect(critereFondsParColonne("ongoing_charges")?.horizon).toBeNull();
    expect(critereFondsParColonne("sharpe_1y")?.critere.cle).toBe("sharpe");
  });

  // 🛑 Les deux colonnes de frais sont triables, une seule classe. Sans cette
  // équivalence, un tri arrivé par un lien partagé ou un clic sur l'en-tête
  // (`ter`) n'aurait ni bandeau ni garde des zéros, en silence.
  it("reconnaît les colonnes équivalentes d'un même critère", () => {
    expect(critereFondsParColonne("ter")?.critere.cle).toBe("frais");
    expect(critereFondsParColonne("ongoing_charges")?.critere.cle).toBe("frais");
    // Une seule colonne est PROPOSÉE au classement : celle que l'écran affiche.
    expect(colonnesClassables()).toContain("ongoing_charges");
    expect(colonnesClassables()).not.toContain("ter");
  });

  it("ignore une colonne hors registre (tri par défaut, valeur d'URL inventée)", () => {
    expect(critereFondsParColonne("data_completeness")).toBeNull();
    expect(critereFondsParColonne("n_importe_quoi")).toBeNull();
    expect(critereFondsParColonne(null)).toBeNull();
  });

  it("boucle sur toutes les colonnes du registre", () => {
    for (const colonne of colonnesClassables()) {
      expect(critereFondsParColonne(colonne)).not.toBeNull();
    }
  });
});

// 🛑 Garde structurelle : une colonne que la route refuse retomberait en silence
// sur `data_completeness`, et le bandeau annoncerait un classement qui n'a pas
// eu lieu.
describe("le registre ne vise que des colonnes que la route sait trier", () => {
  it("toutes les colonnes appartiennent à SORTABLE_COLUMNS", () => {
    for (const colonne of colonnesClassables()) {
      expect(SORTABLE_COLUMNS as readonly string[]).toContain(colonne);
    }
    // Les équivalentes aussi : elles arrivent par un tri réel (en-tête, URL).
    for (const critere of CRITERES_FONDS) {
      for (const colonne of critere.colonnesEquivalentes ?? []) {
        expect(SORTABLE_COLUMNS as readonly string[]).toContain(colonne);
      }
    }
  });

  it("aucune clé ni colonne en double", () => {
    const cles = CRITERES_FONDS.map((c) => c.cle);
    expect(new Set(cles).size).toBe(cles.length);
  });

  it("chaque critère écrit son classement dans les deux sens", () => {
    for (const c of CRITERES_FONDS) {
      expect(c.superlatifs.min.length).toBeGreaterThan(0);
      expect(c.superlatifs.max.length).toBeGreaterThan(0);
      expect(c.motifs.length).toBeGreaterThan(0);
    }
  });
});

describe("demandeDeFonds — la règle de préséance du routage", () => {
  it("suffit dès que le critère ne peut désigner qu'un support", () => {
    expect(demandeDeFonds("le meilleur Sharpe sur 5 ans")).toBe(true);
    expect(demandeDeFonds("la plus faible perte maximale")).toBe(true);
    expect(demandeDeFonds("les mieux notés chez Morningstar")).toBe(true);
  });

  it("exige la matière quand le critère se dit aussi d'un contrat", () => {
    expect(demandeDeFonds("le fonds le moins cher")).toBe(true);
    expect(demandeDeFonds("les ETF les moins chers")).toBe(true);
    // Rien n'y dit s'il s'agit d'un fonds ou d'un contrat : deviner enverrait
    // une demande sur deux au mauvais écran.
    expect(demandeDeFonds("le moins cher")).toBe(false);
  });

  it("ne répond jamais sur une question de partenaire", () => {
    expect(demandeDeFonds("le contrat le moins cher")).toBe(false);
    expect(demandeDeFonds("le meilleur contrat pour avoir des ETF")).toBe(false);
  });

  it("nommeUnFonds reconnaît la matière du screener", () => {
    expect(nommeUnFonds("des ETF monde")).toBe(true);
    expect(nommeUnFonds("un support obligataire")).toBe(true);
    expect(nommeUnFonds("un contrat d'assurance vie")).toBe(false);
  });
});

describe("documentationTri — le prompt lit le même registre", () => {
  it("décrit chaque critère avec sa colonne et le sens du meilleur", () => {
    const doc = documentationTri();
    for (const colonne of colonnesClassables()) {
      expect(doc).toContain(`"${colonne}"`);
    }
    // Le sens du meilleur, calculé et non recopié : une perte faible se trie en
    // décroissant, des frais bas en croissant.
    expect(doc).toContain('« la plus faible perte maximale » → dir:"desc"');
    expect(doc).toContain('« les frais les plus bas » → dir:"asc"');
  });
});
