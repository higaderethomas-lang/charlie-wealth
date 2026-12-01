import { describe, it, expect } from "vitest";
import { canonicalAssetClass, displayAssetClass, type FundRow } from "@/lib/allocationInput";
import { CLASS_LABEL } from "@/lib/allocationRationale";

// « Analyser un portefeuille » ne doit pas afficher « Autres 30 % » puis « Autres
// 25 % », deux fois le même libellé, pour les lignes d'actions et d'obligations.
//
// La colonne `asset_class_broad` parle au SINGULIER (« action », « obligation ») ;
// `AssetClass` et `CLASS_LABEL` au pluriel. Recopiée telle quelle, les deux classes
// les plus courantes d'un portefeuille tomberaient dans le repli « Autres ».
// /api/portfolio/analyze passe donc par `canonicalAssetClass`, la conversion
// utilisée par l'atelier de construction : un seul juge pour les deux parcours.

/**
 * Vocabulaire réellement présent dans `investissement_funds.asset_class_broad`
 * (par ordre de fréquence). Si une valeur apparaît en base
 * sans figurer ici, c'est ce test qu'il faut mettre à jour — puis vérifier
 * qu'elle se classe.
 */
const VOCABULAIRE_BASE = [
  "diversifie", "action", "action_individuelle", "obligation", "immobilier",
  "alternatif", "monetaire", "fonds_euros", "matieres_premieres", "crypto", "livret",
] as const;

/** Les classes qui composent un portefeuille d'assurance-vie ordinaire. */
const CLASSES_COURANTES = ["action", "obligation", "diversifie", "immobilier", "monetaire"] as const;

/** Une ligne du catalogue réduite à ce que le classement regarde. */
const fonds = (broad: string | null, productType: string | null = null): FundRow => ({
  isin: "FR0000000000", name: "Fonds", asset_class_broad: broad, product_type: productType,
});

describe("classement des supports d'un portefeuille analysé", () => {
  it("le singulier de la base se lit au pluriel du type", () => {
    expect(canonicalAssetClass(fonds("action"))).toBe("actions");
    expect(canonicalAssetClass(fonds("obligation"))).toBe("obligations");
  });

  it("les classes courantes portent toutes un libellé, jamais « Autres »", () => {
    for (const broad of CLASSES_COURANTES) {
      const classe = canonicalAssetClass(fonds(broad));
      expect(classe, `${broad} n'est pas classée`).not.toBeNull();
      expect(CLASS_LABEL[classe!], `${broad} n'a pas de libellé`).toBeTruthy();
    }
  });

  it("deux classes distinctes ne se rangent jamais sous le même libellé", () => {
    // Le symptôme exact : « Autres 30 % » et « Autres 25 % » côte à côte.
    const libelles = CLASSES_COURANTES.map((b) => CLASS_LABEL[canonicalAssetClass(fonds(b))!]);
    expect(new Set(libelles).size).toBe(CLASSES_COURANTES.length);
  });

  it("le pluriel reste accepté : la conversion est idempotente", () => {
    for (const broad of VOCABULAIRE_BASE) {
      const classe = canonicalAssetClass(fonds(broad));
      if (classe) expect(canonicalAssetClass(fonds(classe))).toBe(classe);
    }
  });

  it("le repli par type de produit continue de jouer", () => {
    expect(canonicalAssetClass(fonds(null, "scpi"))).toBe("immobilier");
    expect(canonicalAssetClass(fonds(null, "fcpr"))).toBe("alternatif");
  });
});

// ─── Détenir n'est pas proposer ──────────────────────────────────────────────
// Deuxième temps du même défaut : les actions en direct restaient en « Autres »
// dans un portefeuille analysé. Elles ne peuvent pas entrer dans l'optimiseur
// (qui n'optimise que des fonds), mais un client qui en détient doit les voir
// comptées — d'où deux fonctions, et une différence qui ne tient qu'à ça.

describe("actions en direct : affichées comme actions, jamais optimisables", () => {
  it("l'analyse les compte en actions", () => {
    expect(displayAssetClass(fonds("action_individuelle"))).toBe("actions");
    expect(CLASS_LABEL[displayAssetClass(fonds("action_individuelle"))!]).toBe("Actions");
  });

  it("la construction continue de les écarter", () => {
    // 🛑 Si ce test tombe, l'optimiseur s'est mis à proposer des titres vifs.
    expect(canonicalAssetClass(fonds("action_individuelle"))).toBeNull();
  });

  it("les deux fonctions ne divergent que là", () => {
    for (const broad of VOCABULAIRE_BASE) {
      if (broad === "action_individuelle") continue;
      expect(displayAssetClass(fonds(broad)), broad).toBe(canonicalAssetClass(fonds(broad)));
    }
  });

  it("ce qui n'a pas de classe n'en reçoit pas une fausse", () => {
    // `matieres_premieres` n'a aucun équivalent dans `AssetClass` : la ranger
    // dans « alternatif » serait un rangement faux, pas un repli. « Autres » dit
    // la vérité.
    expect(displayAssetClass(fonds("matieres_premieres"))).toBeNull();
    expect(displayAssetClass(fonds(null))).toBeNull();
    expect(displayAssetClass(fonds(""))).toBeNull();
  });
});
