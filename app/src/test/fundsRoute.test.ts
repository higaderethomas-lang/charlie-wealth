import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock chaînable et « thenable » du client de base. Chaque méthode de filtre/tri
// renvoie le builder lui-même ; `await query` résout selon le scénario configuré.
// On distingue la requête de données (avec .range) de la requête count-only
// (select avec { head: true }) déclenchée dans le chemin d'erreur 416.
let dataResult: any;
let countResult: any;
// File de résultats pour les requêtes de données successives (principale, puis
// prepend pertinence / fuzzy). Si vide, on retombe sur dataResult (cas simple).
let dataQueue: any[];
// Résultat de db.rpc(...) (RPC fuzzy inv_search_funds_fuzzy).
let rpcResult: any;
// Capture des appels rpc(name, args).
let rpcCalls: Array<[string, any]>;
// Capture les bornes du dernier .range(from, to) de la requête de données (pas de la
// requête count-only head), pour vérifier le calcul d'offset de la pagination.
let lastRange: { from: number; to: number } | null;
// Capture les .eq(col, val) par type de requête (données vs count-only head), pour
// vérifier que la dédup is_primary_share_class est appliquée des deux côtés.
let eqData: Array<[string, any]>;
let eqHead: Array<[string, any]>;
// Capture des bornes (col, val) et des clauses .or() de la requête de données,
// pour vérifier les filtres numériques (gte/lte) et composés (or).
let gteData: Array<[string, any]>;
let lteData: Array<[string, any]>;
let orData: string[];
// Capture des .in(col, vals) et .not(col, op, vals) de la requête de données, pour
// vérifier l'univers produit (navigation neutre = AUCUNE exclusion de product_type).
let inData: Array<[string, any]>;
let notData: Array<[string, string, any]>;
// Capture des .ilike(col, motif) de la requête de données (filtre manager_search).
let ilikeData: Array<[string, any]>;
// Capture des signaux d'aspiration transmis à dataRateLimit ({ page }).
// Capture des .order(col, opts) de la requête de données, DANS L'ORDRE d'appel :
// une pagination `.range()` n'est déterministe que si le DERNIER tri porte sur une
// colonne unique et NON NULL (cf. régression « doublons entre pages »).
let orderData: Array<[string, any]>;

// Le builder est chaînable ET thenable. Il sert à la fois pour db.from(...)
// et pour db.rpc("inv_funds_search", ...) (recherche classée par pertinence,
// chaînée avec .select/.eq/.order/.range). La RPC fuzzy (inv_search_funds_fuzzy)
// est, elle, awaited directement → un builder "fuzzy" qui résout rpcResult.
function makeBuilder({ head = false, fuzzy = false }: { head?: boolean; fuzzy?: boolean } = {}) {
  let isHead = head;
  const builder: any = {
    select: (_cols: string, opts?: { head?: boolean }) => {
      if (opts?.head) isHead = true;
      return builder;
    },
    then: (resolve: (v: any) => any) =>
      Promise.resolve(
        fuzzy ? rpcResult
          : isHead ? countResult
          : (dataQueue.length ? dataQueue.shift() : dataResult),
      ).then(resolve),
  };
  // Méthodes de filtre/tri sans capture (renvoient le builder).
  for (const m of ["overlaps", "limit", "filter"]) {
    builder[m] = () => builder;
  }
  // order : on enregistre (col, opts) dans l'ordre d'appel (requête de données
  // uniquement) — le DERNIER tri est le départage de la pagination.
  builder.order = (col: string, opts?: any) => { if (!isHead) orderData.push([col, opts]); return builder; };
  // ilike : on enregistre (col, motif) — requête de données uniquement — pour vérifier
  // le filtre manager_search (et sa neutralisation quand redondant avec la recherche texte).
  builder.ilike = (col: string, pat: any) => { if (!isHead) ilikeData.push([col, pat]); return builder; };
  // in / not : on enregistre les arguments (requête de données uniquement).
  builder.in = (col: string, vals: any) => { if (!isHead) inData.push([col, vals]); return builder; };
  builder.not = (col: string, op: string, vals: any) => { if (!isHead) notData.push([col, op, vals]); return builder; };
  // gte / lte / or : on enregistre les arguments (requête de données uniquement).
  builder.gte = (col: string, val: any) => { if (!isHead) gteData.push([col, val]); return builder; };
  builder.lte = (col: string, val: any) => { if (!isHead) lteData.push([col, val]); return builder; };
  builder.or = (clause: string) => { if (!isHead) orData.push(clause); return builder; };
  // eq : on enregistre (col, val) selon le type de requête.
  builder.eq = (col: string, val: any) => {
    (isHead ? eqHead : eqData).push([col, val]);
    return builder;
  };
  // range : on enregistre les bornes (uniquement pour la requête de données).
  builder.range = (from: number, to: number) => {
    if (!isHead) lastRange = { from, to };
    return builder;
  };
  return builder;
}

vi.mock("@/lib/db", () => ({
  db: {
    from: () => makeBuilder(),
    rpc: (name: string, args: any, opts?: { head?: boolean }) => {
      rpcCalls.push([name, args]);
      // inv_search_funds_fuzzy est awaited directement (résout rpcResult).
      // inv_funds_search est chaînée comme une requête de données classée.
      if (name === "inv_search_funds_fuzzy") return makeBuilder({ fuzzy: true });
      return makeBuilder({ head: !!opts?.head });
    },
  },
}));


import { GET, dedup } from "@/app/api/funds/route";
import { NextRequest } from "next/server";

function req(qs: string) {
  // UA de navigateur : un client réel en envoie toujours un (sinon botGuard 403).
  return new NextRequest(`https://test.local/api/funds${qs}`, {
    headers: { "user-agent": "Mozilla/5.0 (Macintosh) Chrome/124.0 Safari/537.36" },
  });
}

describe("GET /api/funds — robustesse pagination", () => {
  beforeEach(() => {
    dataResult = { data: null, error: null, count: null };
    countResult = { data: null, error: null, count: null };
    lastRange = null;
    eqData = [];
    eqHead = [];
    gteData = [];
    lteData = [];
    orData = [];
    inData = [];
    notData = [];
    ilikeData = [];
    dataQueue = [];
    rpcResult = { data: null, error: null };
    rpcCalls = [];
    orderData = [];
  });

  // 🛑 DOUBLONS ENTRE PAGES, EN SILENCE.
  // `.order(safeSort).range(offset, …)` sans clé de départage : le tri par défaut
  // est `data_completeness`, un entier 0-100, donc des MILLIERS d'ex æquo que
  // Postgres découpe dans un ordre arbitraire, différent d'un OFFSET à l'autre.
  // Sur la vue par défaut du screener, 10 pages de 20 rendraient alors 200 lignes
  // pour 110 ISIN distincts : 45 % de doublons, et autant de fonds jamais montrés,
  // sans erreur ni signal. D'où un `.order("isin")` FINAL : `isin` est la clé
  // primaire, unique et NON NULL. Ce test vérifie le DERNIER tri sur tous les
  // couloirs de pagination.
  // ⚠️ Ne jamais trier une pagination sur une colonne majoritairement NULL : c'est
  // le même bug par une autre porte.
  it("toute pagination se départage par isin (clé unique) en dernier tri", async () => {
    dataResult = { data: [], error: null, count: 0 };

    const couloirs: Array<[string, string]> = [
      ["navigation neutre (tri par défaut data_completeness)", ""],
      ["tri explicite par colonne", "?sort_by=ter"],
      ["tri explicite ascendant", "?sort_by=ter&sort_dir=asc"],
      ["recherche texte (RPC classée par pertinence)", "?search=monde"],
      ["préférence douce (couloir adéquation)", "?pref_novice=true"],
      ["page profonde", "?page=7&per_page=20"],
    ];

    for (const [nom, qs] of couloirs) {
      orderData = [];
      const res = await GET(req(qs));
      expect(res.status, nom).toBe(200);
      expect(orderData.length, `${nom} : aucun tri capturé`).toBeGreaterThan(0);
      // Le départage est le DERNIER tri posé : un tri ajouté après lui le
      // neutraliserait (Postgres n'ordonne les ex æquo que par le tri suivant).
      expect(orderData.at(-1)?.[0], `${nom} : dernier tri`).toBe("isin");
    }
  });



  // Univers complet par défaut : la navigation neutre expose
  // TOUS les types de produit, sans aucune exclusion product_type (action, crypto,
  // fps, structuré, private equity compris). Régression garde le comptage honnête :
  // « on est à combien de fonds ? » = tout le catalogue.
  it("navigation neutre : aucune exclusion de product_type", async () => {
    dataResult = { data: [], error: null, count: 0 };
    const res = await GET(req(""));
    expect(res.status).toBe(200);
    expect(notData.filter(([col]) => col === "product_type")).toHaveLength(0);
    expect(inData.filter(([col]) => col === "product_type")).toHaveLength(0);
  });

  // Le filtre univers reste opérant : universe=action,crypto → .in("product_type", …).
  it("filtre universe : restreint bien product_type aux types demandés", async () => {
    dataResult = { data: [], error: null, count: 0 };
    const res = await GET(req("?universe=action,crypto,structuré"));
    expect(res.status).toBe(200);
    const inPt = inData.filter(([col]) => col === "product_type");
    expect(inPt).toHaveLength(1);
    expect(inPt[0][1]).toEqual(["action", "crypto", "structuré"]);
    expect(notData.filter(([col]) => col === "product_type")).toHaveLength(0);
  });

  // Garde anti-scraping : la pagination PROFONDE (énumération de l'univers) est
  // court-circuitée — page vide cohérente SANS interroger la base (lastRange reste
  // null). page=300, per_page=20 → offset 5980 ≥ MAX_OFFSET (5000) → bloqué.
  it("plafond de pagination : page profonde → page vide sans requête DB", async () => {
    dataResult = {
      data: [{ isin: "FR0000000001", aum_eur: 1000, share_class_group_id: "g1", ter: 0.01, ongoing_charges: 0.012 }],
      error: null,
      count: 9999,
    };

    const res = await GET(req("?page=300&per_page=20"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toEqual([]);
    expect(body.total).toBe(0);
    expect(body.total_pages).toBe(0);
    expect(body.page).toBe(300);
    // Court-circuit AVANT toute requête de données : aucun .range() émis.
    expect(lastRange).toBeNull();
  });

  // Une page normale (offset sous le plafond) n'est PAS affectée par la garde.
  it("plafond de pagination : page normale interroge bien la base", async () => {
    dataResult = { data: [], error: null, count: 0 };
    await GET(req("?page=2&per_page=20"));
    expect(lastRange).toEqual({ from: 20, to: 39 });
  });

  // Anti-scraping : la taille de page est PLAFONNÉE à 20. Sans ce plafond, il
  // suffirait de demander `per_page=100` pour récupérer cinq fois plus de lignes.
  it("per_page est plafonné à 20 même si le client en demande plus", async () => {
    dataResult = { data: [], error: null, count: 0 };

    await GET(req("?page=1&per_page=100"));
    expect(lastRange).toEqual({ from: 0, to: 19 });

    await GET(req("?page=2&per_page=1000"));
    expect(lastRange).toEqual({ from: 20, to: 39 });
  });

  // Le plafond ne doit pas écraser les appels internes légitimes, tous SOUS 20 :
  // per_page=1 (résolution d'un ISIN dans Frais / Analyser) et per_page=6
  // (autocomplétion du sélecteur de fonds du portefeuille).
  it("les petites tailles de page internes ne sont pas modifiées", async () => {
    dataResult = { data: [], error: null, count: 0 };

    await GET(req("?page=1&per_page=1"));
    expect(lastRange).toEqual({ from: 0, to: 0 });

    await GET(req("?page=1&per_page=6"));
    expect(lastRange).toEqual({ from: 0, to: 5 });
  });

  // Régression : un crawler paginant au-delà des résultats (?page=500) provoquait
  // un 416 PostgREST (PGRST103) → 500. On doit renvoyer une page vide cohérente.
  it("renvoie 200 + page vide quand l'offset dépasse les lignes (416 PGRST103)", async () => {
    dataResult = {
      data: null,
      error: { code: "PGRST103", message: "Requested range not satisfiable" },
      count: null,
    };
    countResult = { data: null, error: null, count: 137 };

    const res = await GET(req("?page=50&per_page=20"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toEqual([]);
    expect(body.total).toBe(137);
    expect(body.page).toBe(50);
    expect(body.total_pages).toBe(Math.ceil(137 / 20));
  });

  // Sur le runtime Vercel, le body du 416 peut arriver tronqué, donc JSON.parse échoue
  // dans postgrest-js → l'objet error n'a PAS de `code` PGRST103 (message = corps brut
  // illisible). Seul le status HTTP 416 reste fiable : un test sur le seul error.code
  // laisserait passer ce cas en 500.
  it("renvoie 200 + page vide sur un 416 dont le body est illisible (status seul)", async () => {
    dataResult = {
      data: null,
      error: { message: '{"' }, // body tronqué, pas de code
      count: null,
      status: 416,
    };
    countResult = { data: null, error: null, count: 137 };

    const res = await GET(req("?page=50&per_page=20"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toEqual([]);
    expect(body.total).toBe(137);
  });

  it("renvoie toujours 500 pour une erreur Supabase non liée au range, sans fuiter le détail", async () => {
    // Le message PostgREST nomme colonnes, vues et fonctions : il part dans les
    // journaux serveur, jamais dans la réponse (cf. lib/apiError).
    dataResult = {
      data: null,
      error: { code: "PGRST500", message: "boom" },
      count: null,
    };

    const res = await GET(req("?page=1"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("db_failed");
    expect(JSON.stringify(body)).not.toContain("boom");
  });

  it("renvoie 200 + données pour une page valide", async () => {
    dataResult = {
      data: [
        { isin: "FR0000000001", aum_eur: 1000, share_class_group_id: "g1", ter: 0.01, ongoing_charges: 0.012 },
      ],
      error: null,
      count: 1,
    };

    const res = await GET(req("?page=1&per_page=20"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].isin).toBe("FR0000000001");
    // Frontière API : frais fraction (DB) → % (×100).
    expect(body.data[0].ter).toBeCloseTo(1);
  });

  // Régression : l'offset doit avancer de perPage par page, PAS de perPage×5.
  // L'ancien overfetch ×5 (offset = (page-1)·perPage·5) sautait 5× trop loin →
  // ~80 % des pages annoncées renvoyaient une liste vide et ~76 % des fonds
  // étaient inatteignables. page=3, per_page=20 → range(40, 59).
  it("l'offset suit perPage et non perPage×5", async () => {
    dataResult = { data: [], error: null, count: 0 };

    await GET(req("?page=3&per_page=20"));
    expect(lastRange).toEqual({ from: 40, to: 59 });
  });

  // Régression : total = count exact (count: "exact"), pas une estimation par ratio
  // de dédup ; total_pages couvre toutes les pages. La dédup share-class reste
  // appliquée à l'intérieur de la page (g1 dédupliqué → garde le plus gros encours).
  it("total = count exact et dédup share-class intra-page", async () => {
    dataResult = {
      data: [
        { isin: "FR0000000001", aum_eur: 2000, share_class_group_id: "g1", ter: 0.01, ongoing_charges: 0.012 },
        { isin: "FR0000000002", aum_eur: 1000, share_class_group_id: "g1", ter: 0.02, ongoing_charges: 0.022 },
        { isin: "FR0000000003", aum_eur: 5000, share_class_group_id: "g2", ter: 0.03, ongoing_charges: 0.032 },
      ],
      error: null,
      count: 137,
    };

    const res = await GET(req("?page=1&per_page=20"));
    expect(res.status).toBe(200);
    const body = await res.json();
    // g1 fusionné (garde l'encours 2000 = FR0000000001), g2 conservé.
    expect(body.data).toHaveLength(2);
    expect(body.data.map((f: any) => f.isin)).toEqual(["FR0000000001", "FR0000000003"]);
    // total = count brut exact, indépendant de la dédup intra-page.
    expect(body.total).toBe(137);
    expect(body.total_pages).toBe(Math.ceil(137 / 20));
  });

  // Dédup share-class portée par la DB : la requête de données doit filtrer
  // is_primary_share_class = true (un seul représentant par groupe) → OFFSET/LIMIT
  // exacts sur les fonds uniques.
  it("filtre is_primary_share_class sur la requête de données", async () => {
    dataResult = { data: [], error: null, count: 0 };

    await GET(req("?page=1&per_page=20"));
    expect(eqData).toContainEqual(["is_primary_share_class", true]);
  });

  // Le même filtre doit s'appliquer à la requête count-only du chemin 416, sinon le
  // `total` d'une page hors-limites compterait les share-classes (≠ fonds uniques).
  it("filtre is_primary_share_class aussi sur la requête count-only (416)", async () => {
    dataResult = {
      data: null,
      error: { code: "PGRST103", message: "Requested range not satisfiable" },
      count: null,
    };
    countResult = { data: null, error: null, count: 137 };

    const res = await GET(req("?page=50&per_page=20"));
    expect(res.status).toBe(200);
    expect(eqHead).toContainEqual(["is_primary_share_class", true]);
  });

  // Une recherche TEXTE doit faire remonter les share-classes de
  // PRIVATE EQUITY même non primaires (EPVE3 = Eurazeo PVE3). baseFilters admet alors
  // « is_primary OU product_type non coté » au lieu du filtre dur is_primary.
  it("recherche texte : admet les share-classes de PE (or is_primary/product_type)", async () => {
    dataResult = { data: [], error: null, count: 0 };
    await GET(req("?search=eurazeo"));
    expect(orData).toContainEqual("is_primary_share_class.eq.true,product_type.in.(fcpr,fcpi,fip,fpci)");
    // Chemin texte : plus de filtre DUR is_primary (remplacé par le or ci-dessus).
    expect(eqData).not.toContainEqual(["is_primary_share_class", true]);
  });

  // Symétrique : la navigation NEUTRE (sans texte) garde le filtre dur is_primary —
  // l'admission PE est cantonnée au chemin texte (invariant carte==total intact).
  it("navigation neutre : garde le filtre dur is_primary (pas d'admission PE)", async () => {
    dataResult = { data: [], error: null, count: 0 };
    await GET(req("?page=1"));
    expect(eqData).toContainEqual(["is_primary_share_class", true]);
    expect(orData).not.toContainEqual("is_primary_share_class.eq.true,product_type.in.(fcpr,fcpi,fip,fpci)");
  });

  // Régression « la recherche par ISIN ne fonctionne jamais » : un ISIN exact doit
  // déclencher une recherche ciblée par eq("isin", …) qui IGNORE les garde-fous de
  // l'univers curé — sinon une part secondaire ou peu renseignée reste introuvable.
  it("recherche par ISIN exact : eq(isin) sans garde-fou is_primary_share_class", async () => {
    dataResult = {
      data: [{ isin: "FR0010315770", aum_eur: 500, ter: 0.015, ongoing_charges: 0.017 }],
      error: null,
      count: null,
    };

    const res = await GET(req("?search=FR0010315770"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].isin).toBe("FR0010315770");
    expect(body.total).toBe(1);
    expect(body.total_pages).toBe(1);
    // Frontière API : frais fraction (DB) → % (×100).
    expect(body.data[0].ter).toBeCloseTo(1.5);
    // Correspondance exacte sur l'ISIN, et AUCUN garde-fou d'univers curé.
    expect(eqData).toContainEqual(["isin", "FR0010315770"]);
    expect(eqData).not.toContainEqual(["is_primary_share_class", true]);
  });

  // L'ISIN est normalisé (minuscules + espaces) avant la correspondance exacte.
  it("recherche par ISIN : normalise casse et espaces", async () => {
    dataResult = { data: [{ isin: "LU0496786574", ter: 0, ongoing_charges: 0 }], error: null, count: null };

    await GET(req(`?search=${encodeURIComponent("  lu0496786574 ")}`));
    expect(eqData).toContainEqual(["isin", "LU0496786574"]);
  });

  // ISIN exact introuvable : page vide cohérente (total 0), pas d'erreur.
  it("recherche par ISIN sans correspondance : page vide", async () => {
    dataResult = { data: [], error: null, count: null };

    const res = await GET(req("?search=FR0000000000"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toEqual([]);
    expect(body.total).toBe(0);
    expect(body.total_pages).toBe(0);
  });

  // ─── Filtres Sprint 2 (pertinence) ──────────────────────────────────────────

  // Perte max : la colonne max_drawdown_3y est un % négatif. drawdown_max=20
  // (magnitude) → on garde les fonds dont le drawdown est >= -20.
  // Un filtre seul + tri par défaut = couloir ADÉQUATION → PROXIMITÉ DOUCE active :
  // les seuils de confort sont élargis de SOFT_TOLERANCE (drawdown +5, perf -3, vol +3,
  // sharpe -0.2) ; le score de fit pénalise ensuite le dépassement. La colonne ciblée
  // reste la bonne (c'est ce que vérifient ces tests). Le mode STRICT (tri explicite)
  // est couvert juste après.
  it("drawdown_max borne max_drawdown_3y (magnitude négative, élargie de 5)", async () => {
    dataResult = { data: [], error: null, count: 0 };
    await GET(req("?drawdown_max=20"));
    expect(gteData).toContainEqual(["max_drawdown_3y", -25]);
  });

  // Magnitude toujours négative même si l'appelant envoie un nombre négatif.
  it("drawdown_max normalise un signe négatif (abs, élargie de 5)", async () => {
    dataResult = { data: [], error: null, count: 0 };
    await GET(req("?drawdown_max=-30"));
    expect(gteData).toContainEqual(["max_drawdown_3y", -35]);
  });

  it("perf_5y_min filtre performance_5y (seuil élargi de 3 en proximité douce)", async () => {
    dataResult = { data: [], error: null, count: 0 };
    await GET(req("?perf_5y_min=8"));
    expect(gteData).toContainEqual(["performance_5y", 5]);
  });

  it("vol_3y_max filtre volatility_3y et sharpe_3y_min filtre sharpe_3y (élargis)", async () => {
    dataResult = { data: [], error: null, count: 0 };
    await GET(req("?vol_3y_max=12&sharpe_3y_min=0.5"));
    expect(lteData).toContainEqual(["volatility_3y", 15]);
    expect(gteData).toContainEqual(["sharpe_3y", 0.3]);
  });

  // Mode STRICT : un tri EXPLICITE (clic colonne / intention « le moins cher ») sort du
  // couloir adéquation → la proximité douce est désactivée, les seuils restent exacts.
  it("tri explicite désactive la proximité douce (seuils stricts)", async () => {
    dataResult = { data: [], error: null, count: 0 };
    await GET(req("?perf_5y_min=8&drawdown_max=20&sort_by=performance_3y"));
    expect(gteData).toContainEqual(["performance_5y", 8]);
    expect(gteData).toContainEqual(["max_drawdown_3y", -20]);
  });

  // Couloir ADÉQUATION : un filtre + tri par défaut → vivier des plus complets
  // re-classé par fit. La complétude domine (B 90 passe devant A 60), le total vient
  // du count exact du vivier.
  it("re-classe le vivier par adéquation (complétude dominante)", async () => {
    const min = (isin: string, dc: number) => ({
      isin, data_completeness: dc, aum_eur: 1_000_000, ter: null,
      share_class_group_id: null,
    });
    dataQueue = [
      { data: [{ isin: "A" }, { isin: "B" }], error: null, count: 2 }, // vivier (ISIN)
      { data: [min("A", 60), min("B", 90)], error: null, count: null }, // enrichissement
    ];
    const res = await GET(req("?asset_class=action"));
    const body = await res.json();
    expect(body.data.map((f: { isin: string }) => f.isin)).toEqual(["B", "A"]);
    expect(body.total).toBe(2);
  });

  // « Sans frais d'entrée » : clause OR null-safe (null inconnu OU <= 0), pour
  // exclure les fonds explicitement chargés sans écarter les no-load non renseignés.
  it("no_entry_fee applique une clause OR null-safe sur entry_fee_max", async () => {
    dataResult = { data: [], error: null, count: 0 };
    await GET(req("?no_entry_fee=true"));
    expect(orData).toContainEqual("entry_fee_max.is.null,entry_fee_max.lte.0");
  });

  // Sans le paramètre, aucun filtre frais d'entrée ne doit être posé.
  it("pas de clause entry_fee_max sans no_entry_fee", async () => {
    dataResult = { data: [], error: null, count: 0 };
    await GET(req("?page=1"));
    expect(orData).not.toContainEqual("entry_fee_max.is.null,entry_fee_max.lte.0");
  });

  // ─── « Marché large » : écarter les fonds thématiques ───────────────────────
  //
  // 🛑 Ce que ce filtre corrige : `region_normalized='world'` veut dire
  // « titres répartis dans le monde », ce qui est VRAI de MSCI Water comme de
  // MSCI World. « ETF monde » chez un CGP veut dire « indice mondial LARGE ».
  // Sans lui, la requête rend des centaines de fonds sectoriels (VanEck Defense, VanEck Semiconductor, Automation & Robotics,
  // quatre ETC sur l'or…). Le filtre les écarte.
  it("broad_market applique une clause OR null-safe sur sector", async () => {
    dataResult = { data: [], error: null, count: 0 };
    await GET(req("?broad_market=true"));
    expect(orData).toContainEqual("sector.is.null,sector.eq.Multisecteur");
  });

  // 🛑 La forme null-safe n'est pas cosmétique. `sector` est NULL sur les fonds
  // OBLIGATAIRES et MONÉTAIRES — la notion de secteur d'activité n'y a pas de
  // sens. Un `eq("sector","Multisecteur")` sec les effacerait tous : « ETF
  // obligataire monde » rendrait zéro résultat. On n'écarte QUE ce qui est
  // positivement reconnu comme thématique.
  it("broad_market n'écarte jamais les fonds sans secteur (obligataires)", async () => {
    dataResult = { data: [], error: null, count: 0 };
    await GET(req("?broad_market=true"));
    expect(eqData).not.toContainEqual(["sector", "Multisecteur"]);
    const clause = orData.find((c) => c.startsWith("sector."));
    expect(clause).toContain("sector.is.null");
  });

  it("pas de clause sector sans broad_market", async () => {
    dataResult = { data: [], error: null, count: 0 };
    await GET(req("?page=1"));
    expect(orData).not.toContainEqual("sector.is.null,sector.eq.Multisecteur");
  });

  // ─── Relâchement gracieux (0 résultat → on desserre les filtres) ────────────

  // 0 résultat + plusieurs filtres relâchables → on sonde les états cumulés EN
  // PARALLÈLE et on s'arrête au PREMIER qui redonne des résultats (findIndex). Ici
  // toutes les sondes count renvoient > 0 : on ne relâche donc QUE le premier filtre
  // (relaxed.length === 1, pas les deux), et la page est rechargée pour cet état.
  it("relâchement gracieux : s'arrête au premier filtre qui redonne des résultats", async () => {
    // 1er chargement = 0 résultat (déclenche le relâchement) ; les requêtes suivantes
    // (phase 1 + enrichissement du rechargement) retombent sur dataResult (count 7).
    dataQueue = [{ data: [], error: null, count: 0 }];
    dataResult = {
      data: [{ isin: "FR0000000009", aum_eur: 10, share_class_group_id: "s", ter: 0, ongoing_charges: 0 }],
      error: null,
      count: 7,
    };
    countResult = { data: null, error: null, count: 7 }; // toute sonde count est > 0
    const res = await GET(req("?drawdown_max=20&ter_max=1&sort_by=performance_3y"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.total).toBe(7);
    expect(body.data.map((f: any) => f.isin)).toEqual(["FR0000000009"]);
    // Un SEUL filtre relâché (le premier dans l'ordre de priorité), pas les deux.
    expect(body.relaxed).toHaveLength(1);
  });

  // Aucun filtre relâchable ne redonne de résultat → aucune donnée, aucun drapeau
  // `relaxed`, page vide cohérente (les sondes parallèles renvoient toutes 0).
  it("relâchement gracieux : toutes les sondes à 0 → page vide sans drapeau relaxed", async () => {
    dataResult = { data: [], error: null, count: 0 };
    countResult = { data: null, error: null, count: 0 };
    const res = await GET(req("?drawdown_max=20&ter_max=1&sort_by=performance_3y"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.total).toBe(0);
    expect(body.data).toEqual([]);
    expect(body.relaxed).toBeUndefined();
  });

  // ─── Ranking de pertinence (toutes les pages) ───────────────────────────────

  // Une recherche texte passe par la RPC classée inv_funds_search (et non la vue
  // brute), avec un tri par `relevance` : l'ordre renvoyé est préservé tel quel sur
  // toutes les pages (le classement est fait côté SQL, ici mocké).
  it("recherche texte : interroge la RPC classée et préserve l'ordre de pertinence", async () => {
    dataResult = {
      data: [
        { isin: "FR0000000002", aum_eur: 999, share_class_group_id: "b", ter: 0, ongoing_charges: 0 },
        { isin: "FR0000000001", aum_eur: 100, share_class_group_id: "a", ter: 0, ongoing_charges: 0 },
      ],
      error: null,
      count: 2,
    };
    const res = await GET(req("?search=amundi%20world"));
    const body = await res.json();
    expect(body.data.map((f: any) => f.isin)).toEqual(["FR0000000002", "FR0000000001"]);
    expect(body.total).toBe(2);
    expect(body.fuzzy).toBeUndefined();
    expect(rpcCalls).toContainEqual(["inv_funds_search", { q: "amundi world" }]);
    expect(rpcCalls.map((c) => c[0])).not.toContain("inv_search_funds_fuzzy"); // résultats présents
  });

  // Tri non-défaut (ex. perf) : on respecte le choix utilisateur, sans tri pertinence
  // prioritaire — mais la source reste la RPC classée (la pertinence reste calculée).
  it("recherche texte : utilise la RPC classée même avec un tri explicite", async () => {
    dataResult = { data: [], error: null, count: 0 };
    rpcResult = { data: [], error: null };
    await GET(req("?search=amundi&sort_by=performance_3y"));
    expect(rpcCalls).toContainEqual(["inv_funds_search", { q: "amundi" }]);
  });

  // Pas de recherche texte → on N'utilise PAS la RPC classée (vue brute + tri normal).
  it("sans recherche texte : pas d'appel à la RPC classée", async () => {
    dataResult = { data: [], error: null, count: 0 };
    await GET(req("?universe=etf"));
    expect(rpcCalls.map((c) => c[0])).not.toContain("inv_funds_search");
  });

  // Fallback fuzzy : 0 résultat exact sur une recherche texte → appel RPC trigramme,
  // résultats approchants réintégrés avec le drapeau fuzzy=true.
  it("fallback fuzzy : 0 résultat exact → RPC trigramme + fuzzy:true", async () => {
    dataQueue = [
      { data: [], error: null, count: 0 },                       // principale : vide
      { data: [{ isin: "FR0010251660", aum_eur: 50, share_class_group_id: "z", ter: 0, ongoing_charges: 0 }], error: null, count: null }, // .in(isins) fuzzy
    ];
    rpcResult = { data: [{ isin: "FR0010251660" }], error: null };
    const res = await GET(req("?search=Amundee"));
    const body = await res.json();
    expect(rpcCalls).toContainEqual(["inv_search_funds_fuzzy", { q: "Amundee", lim: 20 }]);
    expect(body.fuzzy).toBe(true);
    expect(body.data.map((f: any) => f.isin)).toEqual(["FR0010251660"]);
    expect(body.total).toBe(1);
  });

  // Pas de fallback fuzzy quand la RPC ne renvoie rien (typo sans voisin proche).
  it("fallback fuzzy vide : pas de drapeau, page vide cohérente", async () => {
    dataResult = { data: [], error: null, count: 0 };
    rpcResult = { data: [], error: null };
    const res = await GET(req("?search=zzzznotafund"));
    const body = await res.json();
    // RPC classée (0 résultat) puis RPC fuzzy (0 voisin) → toujours vide, sans drapeau.
    expect(rpcCalls.map((c) => c[0])).toEqual(["inv_funds_search", "inv_search_funds_fuzzy"]);
    expect(body.fuzzy).toBeUndefined();
    expect(body.data).toEqual([]);
    expect(body.total).toBe(0);
  });

  // ── Recalibrage visibilité référencement (chantier Partie 1) ────────────────
  // Navigation NEUTRE / filtres hors assureur : le plancher de complétude reste
  // DUR (gte 50). On ne relâche pas l'univers général.
  it("hors filtre assureur : plancher dur data_completeness >= 50 (gte, pas de or relâché)", async () => {
    dataResult = { data: [], error: null, count: 0 };
    await GET(req("?universe=etf"));
    expect(gteData).toContainEqual(["data_completeness", 50]);
    expect(orData).not.toContain("data_completeness.gte.50,performance_1y.not.is.null");
  });

  // Sous filtre ASSUREUR : chaque ligne est déjà référencée → on relâche le SEUL
  // plancher de complétude (un fonds référencé AYANT une perf devient visible).
  // Le gate bascule de gte(data_completeness) vers un or(perf présente).
  it("sous filtre assureur : gate relâché (référencé + perf), plus de gte dur sur la complétude", async () => {
    dataResult = { data: [], error: null, count: 0 };
    await GET(req("?insurer=AXA%20France"));
    expect(orData).toContain("data_completeness.gte.50,performance_1y.not.is.null");
    expect(gteData).not.toContainEqual(["data_completeness", 50]);
  });

  // Idem pour un filtre CONTRAT précis (clé composite Assureur::Contrat).
  it("sous filtre contrat : gate relâché (référencé + perf)", async () => {
    dataResult = { data: [], error: null, count: 0 };
    await GET(req("?contracts=AXA%20France::Contrat%20X"));
    expect(orData).toContain("data_completeness.gte.50,performance_1y.not.is.null");
    expect(gteData).not.toContainEqual(["data_completeness", 50]);
  });

  // ── manager_search redondant avec la recherche texte ────────────────────────
  // Le NLP émet parfois free_text (nom de fonds) ET manager_search (société) pour la
  // même requête (« Carmignac Patrimoine »). Le ilike gestionnaire est alors redondant
  // et sur-contraint (exclut les parts au gestionnaire NULL) → on l'ignore.
  it("manager_search redondant avec la recherche texte : ilike gestionnaire NON appliqué", async () => {
    dataResult = {
      data: [{ isin: "FR0010135103", aum_eur: 6787489886, share_class_group_id: "cp", ter: 0, ongoing_charges: 0 }],
      error: null, count: 1,
    };
    await GET(req("?search=carmignac%20patrimoine&manager_search=Carmignac"));
    expect(ilikeData.some(([col]) => col === "gestionnaire")).toBe(false);
  });

  // Hors recherche texte, manager_search reste un vrai filtre (ilike gestionnaire).
  it("manager_search seul (sans texte) : ilike gestionnaire appliqué", async () => {
    dataResult = { data: [], error: null, count: 0 };
    await GET(req("?manager_search=Amundi"));
    expect(ilikeData).toContainEqual(["gestionnaire", "%Amundi%"]);
  });

  // manager_search NON contenu dans la requête texte (recherche par thème + société
  // distincte) : le filtre reste appliqué (pas de redondance).
  it("manager_search non contenu dans le texte : ilike gestionnaire appliqué", async () => {
    dataResult = {
      data: [{ isin: "FR0000000009", aum_eur: 10, share_class_group_id: "s", ter: 0, ongoing_charges: 0 }],
      error: null, count: 1,
    };
    await GET(req("?search=patrimoine&manager_search=Carmignac"));
    expect(ilikeData).toContainEqual(["gestionnaire", "%Carmignac%"]);
  });

  // ── Filet mis-parse : secteur relâché en tout dernier recours ────────────────
  // 0 résultat sur un filtre secteur (souvent une hallucination NLP « value »/« high
  // yield » → secteur) → le relâchement gracieux lâche le secteur en DERNIER, avec le
  // bandeau « Secteur », plutôt qu'un écran vide.
  it("secteur : relâché en dernier recours quand 0 résultat", async () => {
    dataQueue = [{ data: [], error: null, count: 0 }]; // 1er chargement vide → relâchement
    dataResult = {
      data: [{ isin: "FR0000000009", aum_eur: 10, share_class_group_id: "s", ter: 0, ongoing_charges: 0 }],
      error: null, count: 7,
    };
    countResult = { data: null, error: null, count: 7 };
    const res = await GET(req("?sector=Finance&sort_by=performance_3y"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.total).toBe(7);
    expect(body.relaxed).toEqual(["Secteur"]);
    // Le 1er chargement a bien appliqué le filtre secteur (avant de le relâcher).
    expect(inData).toContainEqual(["sector", ["Finance"]]);
  });
});

// dedup() est le filet applicatif de dédup des share-classes. Pour le NON COTÉ
// (fcpr/fcpi/fip/fpci), chaque part est un produit distinct → jamais collapsée
// (clé = ISIN). Sinon, un seul représentant par groupe (le plus gros encours).
describe("dedup — non coté (PE) vs OPCVM/ETF", () => {
  const f = (o: Record<string, unknown>) => o as any; // eslint-disable-line @typescript-eslint/no-explicit-any

  it("collapse les share-classes OPCVM d'un même groupe → représentant au plus gros encours", () => {
    const out = dedup([
      f({ isin: "A", product_type: "opcvm", share_class_group_id: "G1", aum_eur: 100 }),
      f({ isin: "B", product_type: "opcvm", share_class_group_id: "G1", aum_eur: 300 }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].isin).toBe("B");
  });

  it("garde CHAQUE part d'un fonds de PE (fcpr/fcpi/fip/fpci) d'un même groupe", () => {
    for (const pt of ["fcpr", "fcpi", "fip", "fpci"]) {
      const out = dedup([
        f({ isin: "P1", product_type: pt, share_class_group_id: "G", aum_eur: 10 }),
        f({ isin: "P2", product_type: pt, share_class_group_id: "G", aum_eur: 20 }),
      ]);
      expect(out.map((r) => r.isin).sort()).toEqual(["P1", "P2"]);
    }
  });

  it("cas EPVE3 : la part non primaire et la part « A » (même groupe) coexistent", () => {
    const out = dedup([
      f({ isin: "FR0013301546", product_type: "fcpr", share_class_group_id: "FR0013301546", aum_eur: 500 }),
      f({ isin: "FR00140107M9", product_type: "fcpr", share_class_group_id: "FR0013301546", aum_eur: 50 }),
    ]);
    expect(out.map((r) => r.isin).sort()).toEqual(["FR0013301546", "FR00140107M9"]);
  });

  it("fps/structuré ne sont PAS du non coté au sens dédup → restent collapsés", () => {
    expect(
      dedup([
        f({ isin: "X", product_type: "fps", share_class_group_id: "G", aum_eur: 1 }),
        f({ isin: "Y", product_type: "fps", share_class_group_id: "G", aum_eur: 2 }),
      ]),
    ).toHaveLength(1);
  });
});
