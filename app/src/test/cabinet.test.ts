import { describe, it, expect, beforeEach } from "vitest";
import {
  EMPTY_CABINET,
  emptyContract,
  loadStoredCabinet,
  saveStoredCabinet,
  searchInsurerContracts,
  normalizeContract,
  cabinetContract,
  hasAnyConvention,
  resolveUcRetroShare,
  resolveFundRetrocession,
  DEFAULT_DOCUMENTS,
  EMPTY_IDENTITY,
  EMPTY_UNIVERSE,
  cabinetContactLines,
  cabinetLegalLine,
  cabinetScope,
  hasDocumentPolicy,
  hasIdentity,
  hasUniversePolicy,
  type CabinetSettings,
} from "../lib/cabinet";

function cab(): CabinetSettings {
  return {
    ...EMPTY_CABINET,
    insurers: ["Cardif Lux Vie"],
    contracts: [
      normalizeContract({
        key: "Cardif Lux Vie::Cardif Elite Lux",
        contractFeeShare: 0.005,
        ucRetroShare: 0.5,
        fundOverrides: [{ isin: "LU0000000001", share: 0.6 }],
      }),
      emptyContract("Cardif Lux Vie::Cardif Essentiel"),
    ],
  };
}

describe("searchInsurerContracts (ajout des contrats à la recherche)", () => {
  const REF = [
    { company: "Cardif Lux Vie", key: "Cardif Lux Vie::Cardif Elite Lux" },
    { company: "Cardif Lux Vie", key: "Cardif Lux Vie::Cardif Essentiel" },
    { company: "Axa", key: "Axa::Coralis Sélection" },
  ];
  const none = new Set<string>();

  it("recherche vide → tous les contrats de l'assureur, jamais ceux des autres", () => {
    const out = searchInsurerContracts(REF, "Cardif Lux Vie", none, "");
    expect(out.map((o) => o.key)).toEqual([
      "Cardif Lux Vie::Cardif Elite Lux",
      "Cardif Lux Vie::Cardif Essentiel",
    ]);
  });

  it("filtre par la recherche, casse et accents ignorés", () => {
    expect(searchInsurerContracts(REF, "Cardif Lux Vie", none, "ÉLITE").map((o) => o.key))
      .toEqual(["Cardif Lux Vie::Cardif Elite Lux"]);
    expect(searchInsurerContracts(REF, "Cardif Lux Vie", none, "zzz")).toEqual([]);
  });

  it("exclut les contrats déjà ajoutés et respecte la limite", () => {
    const out = searchInsurerContracts(
      REF, "Cardif Lux Vie", new Set(["Cardif Lux Vie::Cardif Elite Lux"]), "",
    );
    expect(out.map((o) => o.key)).toEqual(["Cardif Lux Vie::Cardif Essentiel"]);
    expect(searchInsurerContracts(REF, "Cardif Lux Vie", none, "", 1)).toHaveLength(1);
  });
});

describe("loadStoredCabinet (migration v2 : fin du rattachement d'office)", () => {
  beforeEach(() => localStorage.clear());

  it("un cabinet d'avant v2 perd ses conventions vierges auto-rattachées, garde les renseignées", () => {
    localStorage.setItem(
      "charlie_cabinet_settings",
      JSON.stringify({
        cabinetName: "Cab",
        insurers: ["Cardif Lux Vie"],
        contracts: [
          { key: "Cardif Lux Vie::Cardif Elite Lux", ucRetroShare: 0.5, fundOverrides: [] },
          { key: "Cardif Lux Vie::Cardif Essentiel", ucRetroShare: null, fundOverrides: [] },
        ],
      }),
    );
    const out = loadStoredCabinet();
    expect(out.contracts.map((c) => c.key)).toEqual(["Cardif Lux Vie::Cardif Elite Lux"]);
    expect(out.contracts[0].ucRetroShare).toBe(0.5);
    expect(out.insurers).toEqual(["Cardif Lux Vie"]);
  });

  it("à partir de v2, un contrat ajouté volontairement mais encore vierge survit au rechargement", () => {
    saveStoredCabinet({
      ...EMPTY_CABINET,
      insurers: ["Cardif Lux Vie"],
      contracts: [emptyContract("Cardif Lux Vie::Cardif Essentiel")],
    });
    const out = loadStoredCabinet();
    expect(out.contracts.map((c) => c.key)).toEqual(["Cardif Lux Vie::Cardif Essentiel"]);
    // Le marqueur de version ne fuit pas dans l'objet chargé.
    expect("v" in out).toBe(false);
  });
});

describe("normalizeContract (compatibilité localStorage ancien format)", () => {
  it("complète les champs de rétrocession absents des contrats déjà stockés", () => {
    const legacy = {
      key: "Axa::Coralis",
      contractFeeShare: 0.004,
      ucRetroShare: 0.5,
      fundOverrides: [{ isin: "FR0000000001", share: 0.6 }],
    };
    const n = normalizeContract(legacy);
    expect(n.entryFeeShare).toBeNull();
    expect(n.arbitrageFeeShare).toBeNull();
    expect(n.eurosRetroShare).toBeNull();
    expect(n.customFees).toEqual([]);
    // Les valeurs existantes sont conservées telles quelles.
    expect(n.contractFeeShare).toBe(0.004);
    expect(n.fundOverrides).toHaveLength(1);
  });

  it("conserve les nouveaux champs quand ils sont présents", () => {
    const n = normalizeContract({
      ...emptyContract("Axa::Coralis"),
      entryFeeShare: 0.01,
      customFees: [{ label: "Commission SCPI", rate: 0.005 }],
    });
    expect(n.entryFeeShare).toBe(0.01);
    expect(n.customFees).toEqual([{ label: "Commission SCPI", rate: 0.005 }]);
  });
});

describe("hasAnyConvention", () => {
  it("faux sans convention ou sur un contrat vierge", () => {
    expect(hasAnyConvention(null)).toBe(false);
    expect(hasAnyConvention(emptyContract("Axa::Coralis"))).toBe(false);
  });
  it("vrai dès qu'un taux est renseigné, quel que soit le type", () => {
    expect(hasAnyConvention({ ...emptyContract("k"), ucRetroShare: 0.5 })).toBe(true);
    expect(hasAnyConvention({ ...emptyContract("k"), entryFeeShare: 0.01 })).toBe(true);
    expect(hasAnyConvention({ ...emptyContract("k"), arbitrageFeeShare: 0.002 })).toBe(true);
    expect(hasAnyConvention({ ...emptyContract("k"), eurosRetroShare: 0.003 })).toBe(true);
    expect(hasAnyConvention({ ...emptyContract("k"), customFees: [{ label: "SCPI", rate: 0.005 }] })).toBe(true);
    expect(hasAnyConvention({ ...emptyContract("k"), fundOverrides: [{ isin: "X", share: 0.6 }] })).toBe(true);
  });
  it("une rétrocession libre sans taux ne suffit pas", () => {
    expect(hasAnyConvention({ ...emptyContract("k"), customFees: [{ label: "SCPI", rate: null }] })).toBe(false);
  });
});

describe("cabinetContract", () => {
  it("retrouve la convention par clé, null sinon", () => {
    expect(cabinetContract(cab(), "Cardif Lux Vie::Cardif Elite Lux")?.ucRetroShare).toBe(0.5);
    expect(cabinetContract(cab(), "Axa::Inconnu")).toBeNull();
  });
});

describe("resolveUcRetroShare (cascade)", () => {
  const contract = cab().contracts[0];
  it("l'exception par fonds prime sur le taux du contrat", () => {
    expect(resolveUcRetroShare(contract, "LU0000000001")).toBe(0.6);
    expect(resolveUcRetroShare(contract, "lu0000000001")).toBe(0.6); // insensible à la casse
  });
  it("retombe sur le taux UC du contrat", () => {
    expect(resolveUcRetroShare(contract, "FR0000000009")).toBe(0.5);
  });
  it("null sans convention ou sans taux renseigné", () => {
    expect(resolveUcRetroShare(null, "FR0000000009")).toBeNull();
    expect(resolveUcRetroShare(cab().contracts[1], "FR0000000009")).toBeNull();
  });
});

describe("resolveFundRetrocession", () => {
  const contract = cab().contracts[0];
  it("applique part × frais courants du fonds", () => {
    // 50 % × 1,8 % de frais → 0,9 % d'encours/an
    expect(resolveFundRetrocession(contract, "FR0000000009", 0.018, 0.004)).toBeCloseTo(0.009, 9);
    // exception 60 % × 1,0 % → 0,6 %
    expect(resolveFundRetrocession(contract, "LU0000000001", 0.01, 0.004)).toBeCloseTo(0.006, 9);
  });
  it("retombe sur l'estimation quand la convention ou les frais manquent", () => {
    expect(resolveFundRetrocession(null, "X", 0.018, 0.004)).toBe(0.004);
    expect(resolveFundRetrocession(contract, "X", null, 0.004)).toBe(0.004);
    expect(resolveFundRetrocession(cab().contracts[1], "X", 0.018, null)).toBeNull();
  });
});

// ─── v3 : identité, univers, documents ───────────────────────────────────────

describe("loadStoredCabinet (migration v3 : trois volets ajoutés)", () => {
  beforeEach(() => localStorage.clear());

  it("un cabinet v2 récupère les volets manquants à leur valeur par défaut", () => {
    localStorage.setItem(
      "charlie_cabinet_settings",
      JSON.stringify({
        v: 2,
        insurers: ["Generali"],
        contracts: [{ key: "Generali::Himalia", ucRetroShare: 0.4, fundOverrides: [] }],
      }),
    );
    const c = loadStoredCabinet();
    // 🛑 Les trois volets doivent EXISTER : un `documents` resté `undefined`
    // ferait planter le premier lecteur du réglage.
    expect(c.identity).toEqual(EMPTY_IDENTITY);
    expect(c.universe).toEqual(EMPTY_UNIVERSE);
    expect(c.documents).toEqual(DEFAULT_DOCUMENTS);
    // Et le contrat d'avant v3 reste DISTRIBUÉ (absence de drapeau ≠ suspendu).
    expect(c.contracts[0].active).toBe(true);
    expect(c.contracts[0].preferred).toBe(false);
    expect(c.contracts[0].ucRetroShare).toBe(0.4);
  });

  it("un volet partiellement stocké est complété champ à champ", () => {
    localStorage.setItem(
      "charlie_cabinet_settings",
      JSON.stringify({ v: 3, insurers: [], contracts: [], universe: { terMax: 1.2 } }),
    );
    const c = loadStoredCabinet();
    expect(c.universe.terMax).toBe(1.2);
    expect(c.universe.scope).toBe("libre");
    expect(c.universe.blacklist).toEqual([]);
  });

  it("aller-retour d'un cabinet complet par le stockage", () => {
    const source: CabinetSettings = {
      ...cab(),
      identity: { ...EMPTY_IDENTITY, orias: "12345678", statuses: ["cif"] },
      universe: { ...EMPTY_UNIVERSE, scope: "contrats", terMax: 1.5, blacklist: ["FR0000000001"] },
      documents: { ...DEFAULT_DOCUMENTS, footerNote: "", hiddenSections: ["correlation"] },
    };
    saveStoredCabinet(source);
    const relu = loadStoredCabinet();
    expect(relu.identity.orias).toBe("12345678");
    expect(relu.universe.scope).toBe("contrats");
    expect(relu.universe.blacklist).toEqual(["FR0000000001"]);
    // Mention de pied VIDE : c'est un réglage, pas une absence à remplacer par
    // le défaut. Le fusionner avec `??` aurait rendu la mention supprimable
    // dans l'écran mais jamais dans le document.
    expect(relu.documents.footerNote).toBe("");
    expect(relu.documents.hiddenSections).toEqual(["correlation"]);
  });
});

describe("cabinetScope (périmètre par défaut)", () => {
  it("libre : aucun périmètre imposé", () => {
    expect(cabinetScope({ ...cab(), universe: { ...EMPTY_UNIVERSE, scope: "libre" } })).toEqual({
      insurers: [],
      contracts: [],
    });
  });

  it("partenaires : les assureurs déclarés", () => {
    const s = cabinetScope({ ...cab(), universe: { ...EMPTY_UNIVERSE, scope: "partenaires" } });
    expect(s.insurers).toEqual(["Cardif Lux Vie"]);
    expect(s.contracts).toEqual([]);
  });

  it("contrats : les contrats déclarés, les suspendus exclus", () => {
    const base = cab();
    const c: CabinetSettings = {
      ...base,
      universe: { ...EMPTY_UNIVERSE, scope: "contrats" },
      contracts: [{ ...base.contracts[0], active: false }, base.contracts[1]],
    };
    expect(cabinetScope(c).contracts).toEqual(["Cardif Lux Vie::Cardif Essentiel"]);
  });

  it("contrats sans aucun contrat actif : repli sur les assureurs, jamais un univers vide", () => {
    const base = cab();
    const c: CabinetSettings = {
      ...base,
      universe: { ...EMPTY_UNIVERSE, scope: "contrats" },
      contracts: base.contracts.map((x) => ({ ...x, active: false })),
    };
    expect(cabinetScope(c)).toEqual({ insurers: ["Cardif Lux Vie"], contracts: [] });
  });

  it("partenaires sans aucun partenaire : repli sur l'univers libre", () => {
    const c: CabinetSettings = {
      ...EMPTY_CABINET,
      universe: { ...EMPTY_UNIVERSE, scope: "partenaires" },
    };
    expect(cabinetScope(c)).toEqual({ insurers: [], contracts: [] });
  });
});

describe("cabinetLegalLine / cabinetContactLines", () => {
  it("null quand rien n'est renseigné : le document n'a pas de ligne vide à porter", () => {
    expect(cabinetLegalLine(EMPTY_IDENTITY, "")).toBeNull();
    expect(cabinetContactLines(EMPTY_IDENTITY)).toEqual([]);
  });

  it("n'assemble que les segments renseignés, dans l'ordre", () => {
    expect(cabinetLegalLine({ ...EMPTY_IDENTITY, orias: "12345678" }, "Cabinet X")).toBe(
      "Cabinet X · ORIAS n° 12345678",
    );
  });

  it("les coordonnées se réduisent aux champs saisis", () => {
    expect(cabinetContactLines({ ...EMPTY_IDENTITY, email: "a@b.fr" })).toEqual(["a@b.fr"]);
  });
});

describe("pastilles des rubriques", () => {
  it("hasIdentity / hasUniversePolicy / hasDocumentPolicy sont fausses sur un cabinet vierge", () => {
    expect(hasIdentity(EMPTY_IDENTITY)).toBe(false);
    expect(hasUniversePolicy(EMPTY_UNIVERSE)).toBe(false);
    expect(hasDocumentPolicy(DEFAULT_DOCUMENTS)).toBe(false);
  });

  it("un seul réglage posé suffit à les allumer", () => {
    expect(hasIdentity({ ...EMPTY_IDENTITY, orias: "1" })).toBe(true);
    expect(hasIdentity({ ...EMPTY_IDENTITY, statuses: ["cif"] })).toBe(true);
    expect(hasUniversePolicy({ ...EMPTY_UNIVERSE, terMax: 1 })).toBe(true);
    expect(hasUniversePolicy({ ...EMPTY_UNIVERSE, scope: "partenaires" })).toBe(true);
    expect(hasDocumentPolicy({ ...DEFAULT_DOCUMENTS, hiddenSections: ["risque"] })).toBe(true);
    expect(hasDocumentPolicy({ ...DEFAULT_DOCUMENTS, showContact: false })).toBe(true);
  });
});
