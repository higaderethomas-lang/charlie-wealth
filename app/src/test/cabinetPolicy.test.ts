import { describe, it, expect } from "vitest";
import {
  cabinetDeckDoc,
  cabinetExtraDisclaimers,
  describeUniversePolicy,
  effectiveUniverse,
  showsSection,
  tightenUniverse,
  withCabinetDocument,
  type UniverseInputs,
} from "@/lib/cabinetPolicy";
import {
  DEFAULT_DOCUMENTS,
  DEFAULT_NEXT_STEPS,
  EMPTY_CABINET,
  EMPTY_IDENTITY,
  EMPTY_UNIVERSE,
  emptyContract,
  type CabinetSettings,
  type CabinetUniverse,
} from "@/lib/cabinet";

const DOSSIER: UniverseInputs = {
  terMax: null,
  sriMax: null,
  esg: null,
  exclusions: [],
  managementStyles: [],
  excludedIsins: [],
};

const cab = (u: Partial<CabinetUniverse>): CabinetUniverse => ({ ...EMPTY_UNIVERSE, ...u });

describe("tightenUniverse — la politique du cabinet resserre, jamais l'inverse", () => {
  it("applique les bornes du cabinet quand le dossier n'en pose aucune", () => {
    const out = tightenUniverse(DOSSIER, cab({ terMax: 1.5, sriMax: 5 }));
    expect(out.terMax).toBe(1.5);
    expect(out.sriMax).toBe(5);
  });

  it("garde la borne la plus ÉTROITE des deux, dans les deux sens", () => {
    // Le dossier est plus strict : la maison ne desserre pas.
    expect(tightenUniverse({ ...DOSSIER, terMax: 1 }, cab({ terMax: 2 })).terMax).toBe(1);
    // La maison est plus stricte : elle s'applique par-dessus le dossier.
    expect(tightenUniverse({ ...DOSSIER, terMax: 2 }, cab({ terMax: 1 })).terMax).toBe(1);
    expect(tightenUniverse({ ...DOSSIER, sriMax: 6 }, cab({ sriMax: 4 })).sriMax).toBe(4);
    expect(tightenUniverse({ ...DOSSIER, sriMax: 3 }, cab({ sriMax: 4 })).sriMax).toBe(3);
  });

  it("une borne absente des deux côtés reste absente (pas de valeur inventée)", () => {
    const out = tightenUniverse(DOSSIER, EMPTY_UNIVERSE);
    expect(out.terMax).toBeNull();
    expect(out.sriMax).toBeNull();
    expect(out.esg).toBeNull();
  });

  it("durabilité : « indifferent » n'est pas un choix, la maison s'applique", () => {
    // 🛑 Régression : le profil client porte « indifferent » tant que la
    // question n'a pas été posée. Lu comme une exigence, il gagnait contre la
    // politique du cabinet, qui ne filtrait alors jamais.
    expect(tightenUniverse({ ...DOSSIER, esg: "indifferent" }, cab({ esg: "art8" })).esg).toBe("art8");
    expect(tightenUniverse({ ...DOSSIER, esg: "indifferent" }, EMPTY_UNIVERSE).esg).toBeNull();
  });

  it("durabilité : le choix explicite du dossier prime, la maison ne vaut qu'à défaut", () => {
    expect(tightenUniverse({ ...DOSSIER, esg: "art9" }, cab({ esg: "art8" })).esg).toBe("art9");
    expect(tightenUniverse({ ...DOSSIER, esg: "art8" }, cab({ esg: "art9" })).esg).toBe("art8");
    expect(tightenUniverse(DOSSIER, cab({ esg: "art8" })).esg).toBe("art8");
  });

  it("exclusions sectorielles : union des deux, sans doublon", () => {
    const out = tightenUniverse(
      { ...DOSSIER, exclusions: ["tabac", "armes"] },
      cab({ exclusions: ["armes", "fossiles"] }),
    );
    expect(out.exclusions.sort()).toEqual(["armes", "fossiles", "tabac"]);
  });

  it("styles : intersection, sauf quand elle est vide (l'univers ne se vide pas)", () => {
    expect(
      tightenUniverse({ ...DOSSIER, managementStyles: ["actif", "passif"] }, cab({ managementStyles: ["passif"] }))
        .managementStyles,
    ).toEqual(["passif"]);
    // Aucun recoupement : la demande du dossier survit, elle a été formulée pour lui.
    expect(
      tightenUniverse({ ...DOSSIER, managementStyles: ["actif"] }, cab({ managementStyles: ["passif"] }))
        .managementStyles,
    ).toEqual(["actif"]);
    // Dossier muet : la maison s'applique.
    expect(tightenUniverse(DOSSIER, cab({ managementStyles: ["passif"] })).managementStyles).toEqual(["passif"]);
  });

  it("reporte les seuils de qualité du véhicule tels quels", () => {
    const out = tightenUniverse(DOSSIER, cab({ minAum: 200, minTrackRecord: 5 }));
    expect(out.minAum).toBe(200);
    expect(out.minTrackRecord).toBe(5);
  });
});

describe("effectiveUniverse — liste noire", () => {
  it("ajoute les ISIN de la liste noire aux exclusions manuelles, en majuscules et sans doublon", () => {
    const settings: CabinetSettings = {
      ...EMPTY_CABINET,
      universe: cab({ blacklist: ["fr0000000001", "LU0000000002", " FR0000000001 "] }),
    };
    const out = effectiveUniverse({ ...DOSSIER, excludedIsins: ["fr0000000003"] }, settings);
    expect(out.excludedIsins.sort()).toEqual(["FR0000000001", "FR0000000003", "LU0000000002"]);
  });

  it("sans liste noire, les exclusions manuelles passent inchangées", () => {
    const out = effectiveUniverse({ ...DOSSIER, excludedIsins: ["FR0000000003"] }, EMPTY_CABINET);
    expect(out.excludedIsins).toEqual(["FR0000000003"]);
  });
});

describe("describeUniversePolicy", () => {
  it("ne dit rien quand aucune règle n'est posée", () => {
    expect(describeUniversePolicy(EMPTY_UNIVERSE)).toEqual([]);
  });

  it("énumère les règles posées, en français", () => {
    const bits = describeUniversePolicy(
      cab({ scope: "contrats", terMax: 1.5, sriMax: 5, esg: "art8", minAum: 100, blacklist: ["FR0000000001"] }),
    );
    expect(bits).toContain("contrats déclarés");
    expect(bits).toContain("frais ≤ 1,5 %");
    expect(bits).toContain("SRI ≤ 5");
    expect(bits).toContain("article 8 minimum");
    expect(bits).toContain("encours ≥ 100 M€");
    expect(bits).toContain("1 support sur liste noire");
  });
});

describe("cabinetDeckDoc — réglages de document", () => {
  it("rend les valeurs par défaut sur un cabinet vierge", () => {
    const doc = cabinetDeckDoc(EMPTY_CABINET, null);
    expect(doc.confidential).toBe("CONFIDENTIEL");
    expect(doc.footerNote).toBe("Document confidentiel");
    expect(doc.nextSteps).toEqual(DEFAULT_NEXT_STEPS);
    expect(doc.hidden).toEqual([]);
    // Aucune identité saisie : ni coordonnées ni mentions légales à porter.
    expect(doc.contactLines).toEqual([]);
    expect(doc.legalLine).toBeUndefined();
  });

  it("porte les étapes du cabinet, en ignorant les lignes vides", () => {
    const doc = cabinetDeckDoc({
      ...EMPTY_CABINET,
      documents: { ...DEFAULT_DOCUMENTS, nextSteps: ["On se voit", "  ", "On signe"] },
    });
    expect(doc.nextSteps).toEqual(["On se voit", "On signe"]);
  });

  it("compose les coordonnées et la ligne légale à partir de l'identité", () => {
    const doc = cabinetDeckDoc(
      {
        ...EMPTY_CABINET,
        identity: {
          ...EMPTY_IDENTITY,
          advisorName: "Camille Dupont",
          advisorRole: "Conseiller en gestion de patrimoine",
          phone: "01 23 45 67 89",
          email: "camille@cabinet.fr",
          orias: "12345678",
          statuses: ["cif", "coa"],
          association: "CNCGP",
        },
      },
      "Cabinet Dupont",
    );
    expect(doc.contactLines).toEqual([
      "Camille Dupont, Conseiller en gestion de patrimoine",
      "01 23 45 67 89   ·   camille@cabinet.fr",
    ]);
    expect(doc.legalLine).toContain("Cabinet Dupont");
    expect(doc.legalLine).toContain("CIF, COA");
    expect(doc.legalLine).toContain("ORIAS n° 12345678");
    expect(doc.legalLine).toContain("adhérent CNCGP");
  });

  it("les deux bascules de la page de clôture retirent leur bloc", () => {
    const identity = { ...EMPTY_IDENTITY, advisorName: "Camille Dupont", orias: "12345678" };
    const doc = cabinetDeckDoc({
      ...EMPTY_CABINET,
      identity,
      documents: { ...DEFAULT_DOCUMENTS, showContact: false, showLegal: false },
    });
    expect(doc.contactLines).toEqual([]);
    expect(doc.legalLine).toBeUndefined();
  });
});

describe("withCabinetDocument", () => {
  it("ajoute les mentions du cabinet APRÈS les mentions réglementaires, sans les toucher", () => {
    const pres = { disclaimers: ["Mention réglementaire"] };
    const out = withCabinetDocument(pres, {
      ...EMPTY_CABINET,
      documents: { ...DEFAULT_DOCUMENTS, extraDisclaimers: ["Lettre de mission", "  "] },
    });
    expect(out.disclaimers).toEqual(["Mention réglementaire", "Lettre de mission"]);
  });

  it("est idempotente sur la source : réappliquée, elle n'empile pas les mentions", () => {
    const pres = { disclaimers: ["Mention réglementaire"] };
    const settings: CabinetSettings = {
      ...EMPTY_CABINET,
      documents: { ...DEFAULT_DOCUMENTS, extraDisclaimers: ["Lettre de mission"] },
    };
    const une = withCabinetDocument(pres, settings);
    const deux = withCabinetDocument(pres, settings);
    expect(deux.disclaimers).toEqual(une.disclaimers);
    // La présentation d'origine n'est pas modifiée.
    expect(pres.disclaimers).toEqual(["Mention réglementaire"]);
  });

  it("sans mention de cabinet, la liste d'origine est conservée telle quelle", () => {
    const pres = { disclaimers: ["Mention réglementaire"] };
    expect(withCabinetDocument(pres, EMPTY_CABINET).disclaimers).toBe(pres.disclaimers);
  });
});

describe("cabinetExtraDisclaimers / showsSection", () => {
  it("écarte les mentions vides", () => {
    expect(
      cabinetExtraDisclaimers({
        ...EMPTY_CABINET,
        documents: { ...DEFAULT_DOCUMENTS, extraDisclaimers: ["", "  ", "Vraie mention"] },
      }),
    ).toEqual(["Vraie mention"]);
  });

  it("une section est montrée tant qu'elle n'est pas explicitement retirée", () => {
    expect(showsSection(undefined, "correlation")).toBe(true);
    expect(showsSection({ hidden: [] }, "correlation")).toBe(true);
    expect(showsSection({ hidden: ["correlation"] }, "correlation")).toBe(false);
    expect(showsSection({ hidden: ["correlation"] }, "historique")).toBe(true);
  });
});

describe("contrats suspendus et périmètre", () => {
  it("un contrat sans drapeau `active` (stockage d'avant v3) reste distribué", () => {
    expect(emptyContract("A::B").active).toBe(true);
  });
});
