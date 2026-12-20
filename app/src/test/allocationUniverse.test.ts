import { describe, it, expect, vi, beforeEach } from "vitest";

// Univers d'investissement : UNE REQUÊTE PAR PÉRIMÈTRE.
//
// Régression d'origine : un seul `overlaps` sur la liste complète faisait
// trier PostgREST sur l'UNION puis couper à 1000 lignes. Sur deux contrats
// réels, 2 083 fonds étaient référencés et 1 000 remontaient — un contrat dont
// les fonds sont globalement moins renseignés pouvait n'avoir AUCUN candidat,
// alors que le conseiller l'avait explicitement retenu.

interface Call {
  column: string;
  scope: string[];
  limit: number;
  free: boolean;
  /** Filtre .in("asset_class_broad", …) posé par les tranches de classe/géo. */
  classIn?: string[];
  /** Filtre .in("region_normalized", …) posé par les tranches géo. */
  regionIn?: string[];
  /** Expression .or(…) des classes à repli product_type (immobilier, alternatif…). */
  or?: string;
}
let calls: Call[] = [];
/** Lignes rendues par périmètre (clé = valeur passée à overlaps). */
let byScope: Record<string, { isin: string; data_completeness: number }[]> = {};
let failScope: string | null = null;

let termes: Record<string, unknown>[] = [];
let tablesLues: string[] = [];

vi.mock("@/lib/db", () => ({
  db: {
    from: (table: string) => {
      tablesLues.push(table);
      if (table === "investissement_av_contract_terms") {
        const t: Record<string, unknown> = {
          select: () => t,
          in: () => Promise.resolve({ data: termes, error: null }),
        };
        return t;
      }
      const call: Call = { column: "", scope: [], limit: 0, free: true };
      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: () => builder,
        order: () => builder,
        gte: () => builder,
        not: () => builder,
        overlaps: (col: string, vals: string[]) => {
          call.column = col;
          call.scope = vals;
          call.free = false;
          return builder;
        },
        in: (col: string, vals: string[]) => {
          if (col === "asset_class_broad") call.classIn = vals;
          if (col === "region_normalized") call.regionIn = vals;
          return builder;
        },
        or: (expr: string) => {
          call.or = expr;
          return builder;
        },
        limit: (n: number) => {
          call.limit = n;
          calls.push(call);
          const key = call.scope[0] ?? "__libre__";
          return Promise.resolve(
            key === failScope
              ? { data: null, error: { message: "boom" } }
              : { data: byScope[key] ?? [], error: null },
          );
        },
      };
      return builder;
    },
  },
}));

const { fetchUniverse } = await import("@/lib/allocationService");

beforeEach(() => {
  termes = [];
  tablesLues = [];
  calls = [];
  byScope = {};
  failScope = null;
});

describe("fetchUniverse — un quota garanti par périmètre", () => {
  it("émet une requête par contrat, chacune sur son seul périmètre", async () => {
    byScope["A::1"] = [{ isin: "FR1", data_completeness: 90 }];
    byScope["B::2"] = [{ isin: "LU2", data_completeness: 80 }];

    const out = await fetchUniverse(["A::1", "B::2"], []);

    expect(calls).toHaveLength(2);
    expect(calls.map((c) => c.scope)).toEqual([["A::1"], ["B::2"]]);
    expect(calls.every((c) => c.column === "contracts")).toBe(true);
    expect("rows" in out && out.rows).toHaveLength(2);
  });

  it("un fonds référencé dans deux contrats ne compte qu'une fois", async () => {
    byScope["A::1"] = [
      { isin: "COMMUN", data_completeness: 90 },
      { isin: "FR1", data_completeness: 70 },
    ];
    byScope["B::2"] = [
      { isin: "COMMUN", data_completeness: 90 },
      { isin: "LU2", data_completeness: 60 },
    ];

    const out = await fetchUniverse(["A::1", "B::2"], []);
    const isins = ("rows" in out ? out.rows : []).map((r) => (r as { isin: string }).isin);
    expect(isins).toEqual(["COMMUN", "FR1", "LU2"]);
  });

  it("retrie par complétude : l'ordre ne dépend pas de la position du contrat", async () => {
    // Le second contrat porte le fonds le mieux renseigné : il doit passer
    // devant, sinon le pool dépendrait de l'ordre de saisie du conseiller.
    byScope["A::1"] = [{ isin: "FAIBLE", data_completeness: 40 }];
    byScope["B::2"] = [{ isin: "FORT", data_completeness: 95 }];

    const out = await fetchUniverse(["A::1", "B::2"], []);
    const isins = ("rows" in out ? out.rows : []).map((r) => (r as { isin: string }).isin);
    expect(isins).toEqual(["FORT", "FAIBLE"]);
  });

  it("un contrat seul garde le quota historique de 600", async () => {
    await fetchUniverse(["A::1"], []);
    expect(calls[0].limit).toBe(600);
  });

  // BORNE MESURÉE, pas une précaution : les requêtes partent en parallèle et se
  // partagent le statement_timeout de 8 s. À 1 000 lignes chacune, deux contrats
  // rendent un 500 « canceling statement due to statement timeout » sur cette
  // vue. 600 est le plafond tenable par périmètre.
  it("ne dépasse jamais 600 par contrat, même quand ils sont peu nombreux", async () => {
    await fetchUniverse(["A::1", "B::2"], []);
    expect(calls.map((c) => c.limit)).toEqual([600, 600]);
  });

  it("le budget parallèle se partage, sans descendre sous le plancher", async () => {
    await fetchUniverse(["A::1", "B::2", "C::3", "D::4"], []);
    expect(calls[0].limit).toBe(300); // 1200 / 4
    calls = [];
    await fetchUniverse(Array.from({ length: 20 }, (_, i) => `X::${i}`), []);
    expect(calls[0].limit).toBe(150); // plancher, pas 1200/20 = 60
  });

  it("un assureur seul garde son quota historique de 1000", async () => {
    await fetchUniverse([], ["Generali"]);
    expect(calls[0].column).toBe("insurers");
    expect(calls[0].limit).toBe(1000);
  });

  it("plusieurs assureurs se partagent le même budget parallèle", async () => {
    await fetchUniverse([], ["Generali", "Spirica", "Suravenir", "APICIL"]);
    expect(calls[0].limit).toBe(300); // 1200 / 4
    expect(calls).toHaveLength(4);
  });

  it("les contrats l'emportent sur les assureurs (plus restrictif)", async () => {
    await fetchUniverse(["A::1"], ["Generali"]);
    expect(calls).toHaveLength(1);
    expect(calls[0].column).toBe("contracts");
  });

  it("sans périmètre : une seule requête, univers libre borné à 800", async () => {
    await fetchUniverse([], []);
    expect(calls).toHaveLength(1);
    expect(calls[0].free).toBe(true);
    expect(calls[0].limit).toBe(800);
  });

  it("un périmètre en erreur fait échouer l'ensemble plutôt que de rendre un univers amputé", async () => {
    byScope["A::1"] = [{ isin: "FR1", data_completeness: 90 }];
    failScope = "B::2";
    const out = await fetchUniverse(["A::1", "B::2"], []);
    expect("error" in out && out.status).toBe(500);
  });
});

// ─── Le quota d'un périmètre suit la DEMANDE (classes cibles, zones) ─────────
// Régression d'origine (Cardif Elite, 4 333 fonds) : le quota de 600 servi en
// complétude pure ne remontait AUCUN fonds immobilier ni aucun ETF émergent,
// et le moteur annonçait « aucun fonds disponible » sur un contrat qui en a.

describe("fetchUniverse — tranches par classe cible et par zone demandée", () => {
  it("une tranche par classe cible, au prorata, total inchangé (600)", async () => {
    await fetchUniverse(["A::1"], [], [], {
      classTargets: { actions: 60, obligations: 40 },
    });
    expect(calls).toHaveLength(2);
    const actions = calls.find((c) => c.classIn?.includes("action"));
    const obligations = calls.find((c) => c.classIn?.includes("obligation"));
    expect(actions).toBeTruthy();
    expect(obligations).toBeTruthy();
    expect(actions!.limit).toBeGreaterThan(obligations!.limit);
    expect(calls.reduce((s, c) => s + c.limit, 0)).toBe(600);
  });

  it("chaque zone demandée reçoit une tranche de fonds actions de la zone", async () => {
    await fetchUniverse(["A::1"], [], [], { geographies: ["emergents"] });
    const geo = calls.find((c) => c.regionIn != null);
    expect(geo).toBeTruthy();
    expect(geo!.classIn).toContain("action");
    expect(geo!.regionIn).toEqual(["emerging", "china", "india", "brazil"]);
    // Le reliquat part en complétude pure ; le total ne bouge pas.
    expect(calls.reduce((s, c) => s + c.limit, 0)).toBe(600);
  });

  it("une classe à repli produit (immobilier) filtre aussi product_type", async () => {
    await fetchUniverse(["A::1"], [], [], { classTargets: { immobilier: 100 } });
    expect(calls).toHaveLength(1);
    expect(calls[0].or).toContain("asset_class_broad.in.(immobilier)");
    expect(calls[0].or).toContain("product_type.in.(scpi,opci)");
    expect(calls[0].limit).toBe(600);
  });

  it("un fonds remonté par deux tranches ne compte qu'une fois", async () => {
    byScope["A::1"] = [{ isin: "COMMUN", data_completeness: 90 }];
    const out = await fetchUniverse(["A::1"], [], [], {
      classTargets: { actions: 50, obligations: 50 },
    });
    expect("rows" in out && out.rows).toHaveLength(1);
  });

  it("sans demande, le comportement historique est inchangé (une requête, 600)", async () => {
    await fetchUniverse(["A::1"], [], [], {});
    expect(calls).toHaveLength(1);
    expect(calls[0].limit).toBe(600);
    expect(calls[0].classIn).toBeUndefined();
  });
});

// ─── L'univers LIBRE suit la demande, lui aussi ──────────────────────────────
// Régression : les tranches par classe n'étaient branchées
// que sur le chemin contrat/assureur. Sans contrat retenu, les 800 lignes de
// l'univers libre étaient TOUTES à 100 de complétude — la coupe se faisait donc
// à l'encours, et sur 1 281 fonds immobiliers référencés 9 seulement entraient
// dans le pool, tous des SCPI hors de tout plafond de frais. Le moteur
// annonçait « aucun fonds disponible pour la classe immobilier ».

describe("fetchUniverse — l'univers libre reçoit les mêmes tranches", () => {
  it("découpe le budget libre par classe demandée, sans jamais le dépasser", async () => {
    await fetchUniverse([], [], [], {
      classTargets: { actions: 52, obligations: 26, immobilier: 10.5, alternatif: 10.5 },
      geographies: ["monde"],
    });
    expect(calls.every((c) => c.free)).toBe(true);
    expect(calls.reduce((s, c) => s + c.limit, 0)).toBe(800);
    const immo = calls.find((c) => c.or?.includes("asset_class_broad.in.(immobilier)"));
    expect(immo).toBeTruthy();
    expect(immo!.or).toContain("product_type.in.(scpi,opci)");
    // La classe demandée obtient une vraie tranche, pas un strapontin.
    expect(immo!.limit).toBeGreaterThanOrEqual(40);
    // Une classe qui pèse le double en reçoit davantage.
    const actions = calls.find((c) => c.classIn?.includes("action") && c.regionIn == null);
    expect(actions!.limit).toBeGreaterThan(immo!.limit);
  });

  it("la zone demandée reçoit sa tranche de fonds actions, univers libre compris", async () => {
    await fetchUniverse([], [], [], { geographies: ["emergents"] });
    const geo = calls.find((c) => c.regionIn != null);
    expect(geo).toBeTruthy();
    expect(geo!.free).toBe(true);
    expect(geo!.regionIn).toEqual(["emerging", "china", "india", "brazil"]);
    expect(calls.reduce((s, c) => s + c.limit, 0)).toBe(800);
  });

  it("sans demande, l'univers libre reste UNE requête de 800", async () => {
    await fetchUniverse([], [], [], {});
    expect(calls).toHaveLength(1);
    expect(calls[0].free).toBe(true);
    expect(calls[0].limit).toBe(800);
  });

  it("dédoublonne les lignes remontées par deux tranches libres", async () => {
    byScope["__libre__"] = [{ isin: "COMMUN", data_completeness: 100 }];
    const out = await fetchUniverse([], [], [], {
      classTargets: { actions: 50, immobilier: 50 },
    });
    expect("rows" in out && out.rows).toHaveLength(1);
  });
});


describe("fetchUniverse : le fonds euros du contrat", () => {
  const TERME = { key: "A::1", fonds_euros_nom: "Euro A", fonds_euros_taux_pct: 2.5, confidence: "curated", as_of: "2026-01-01" };

  it("ajoute le fonds euros d'après les conditions quand l'univers du contrat n'en a pas", async () => {
    byScope["A::1"] = [{ isin: "FR1", data_completeness: 90 }];
    termes = [TERME];
    const r = await fetchUniverse(["A::1"], [], []);
    if ("error" in r) throw new Error("inattendu");
    const euros = (r.rows as { isin: string; product_type?: string }[]).filter((x) => x.product_type === "fonds_euros");
    expect(euros).toHaveLength(1);
    expect(euros[0].isin).toMatch(/^FE_/);
  });

  it("un fonds euros déjà référencé dans le contrat suffit : rien n'est ajouté", async () => {
    byScope["A::1"] = [{ isin: "FR1", data_completeness: 90, product_type: "fonds_euros" } as never];
    termes = [TERME];
    const r = await fetchUniverse(["A::1"], [], []);
    if ("error" in r) throw new Error("inattendu");
    expect((r.rows as { isin: string }[]).map((x) => x.isin)).toEqual(["FR1"]);
  });

  it("univers libre : pas de conditions lues", async () => {
    await fetchUniverse([], [], []);
    expect(tablesLues).not.toContain("investissement_av_contract_terms");
  });
});
