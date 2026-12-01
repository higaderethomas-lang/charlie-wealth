import { describe, it, expect } from "vitest";
import { EMPTY_SPEC, isSpecActive, sanitizePortfolioSpec } from "@/lib/portfolioSpec";
import { EMPTY_PROFILE, isProfileActive, RISK_PROFILE_DEFAUT, type RichClientProfile } from "@/lib/clientProfile";
import { profileToConstraints } from "@/lib/profileToConstraints";
import { SIMULATEURS, SIMULATEUR_BY_ID } from "@/lib/simulateurs/registry";
import { defaultValues, missingFields } from "@/lib/simulateurs/types";

// Règle : un écran vierge ne porte AUCUNE réponse.
//
// Un atelier qui afficherait « 4 supports au minimum, 7 au maximum, 25 % par
// support » avant qu'on ait écrit un mot présenterait comme des saisies du
// conseiller des valeurs que personne n'a données : elles partiraient au moteur
// et produiraient des chiffres à l'euro près sur un dossier qui n'existe pas.
//
// EXCEPTION pour le seul onglet Frais (cf. fraisDossierTypeParDefaut) : un
// simulateur de frais n'a pas de demi-résultat à montrer, il ne rendrait donc
// RIEN tant qu'un dossier n'est pas saisi. Il part d'un dossier type, qui
// n'allume aucune pastille et s'efface devant la moindre saisie. Le portefeuille
// et les simulateurs, eux, montrent quelque chose sans supposer : la règle
// ci-dessous continue de valoir pour eux.
//
// Un champ vide dit la vérité : on ne sait pas. Le moteur applique alors ses
// propres valeurs (`DEFAULT_CONSTRAINTS`), ce qui est un choix technique
// assumé — pas une réponse attribuée à quelqu'un.
//
// Distinction qui tranche les cas limites : un champ n'est « rempli par défaut »
// que s'il AFFIRME quelque chose. Un zéro neutre (« pas de versement annuel »),
// une case décochée, ou une hypothèse de marché documentée (taux servi moyen)
// n'affirment rien sur le client.

describe("un atelier vierge ne porte aucune réponse", () => {
  it("la structure du portefeuille est vide, pas pré-réglée", () => {
    expect(EMPTY_SPEC.minAssets).toBeNull();
    expect(EMPTY_SPEC.maxAssets).toBeNull();
    expect(EMPTY_SPEC.maxPerFund).toBeNull();
  });

  it("aucun réglage du portefeuille n'est posé", () => {
    expect(EMPTY_SPEC.sriMax).toBeNull();
    expect(EMPTY_SPEC.horizonYears).toBeNull();
    expect(EMPTY_SPEC.terMax).toBeNull();
    expect(EMPTY_SPEC.esg).toBeNull();
    expect(EMPTY_SPEC.insurers).toEqual([]);
    expect(EMPTY_SPEC.contracts).toEqual([]);
    expect(EMPTY_SPEC.classTargets).toEqual({});
    expect(EMPTY_SPEC.classBands).toEqual({});
    expect(EMPTY_SPEC.geoTargets).toEqual([]);
    expect(EMPTY_SPEC.exclusions).toEqual([]);
    expect(EMPTY_SPEC.managementStyles).toEqual([]);
  });

  it("aucune réponse du client n'est posée", () => {
    expect(EMPTY_PROFILE.age).toBeNull();
    expect(EMPTY_PROFILE.amount_eur).toBeNull();
    expect(EMPTY_PROFILE.horizon_years).toBeNull();
    expect(EMPTY_PROFILE.risk_profile).toBeNull();
    expect(EMPTY_PROFILE.perte_max).toBeNull();
    expect(EMPTY_PROFILE.reaction_baisse).toBeNull();
    expect(EMPTY_PROFILE.experience).toBeNull();
    expect(EMPTY_PROFILE.objectif).toBeNull();
    expect(EMPTY_PROFILE.asset_classes).toEqual([]);
    expect(EMPTY_PROFILE.geographies).toEqual([]);
    expect(EMPTY_PROFILE.envelopes).toEqual([]);
    expect(EMPTY_PROFILE.exclusions).toEqual([]);
    expect(EMPTY_PROFILE.goals).toEqual([]);
  });

  it("un atelier vierge ne se dit pas actif", () => {
    // C'est ce booléen qui décide d'afficher « Réinitialiser » : sur un écran
    // vierge, il n'y a rien à réinitialiser.
    expect(isSpecActive(EMPTY_SPEC)).toBe(false);
    expect(isProfileActive(EMPTY_PROFILE)).toBe(false);
  });

  it("une structure saisie, elle, rend l'atelier actif", () => {
    expect(isSpecActive({ ...EMPTY_SPEC, maxAssets: 6 })).toBe(true);
    expect(isSpecActive({ ...EMPTY_SPEC, minAssets: 3 })).toBe(true);
    expect(isSpecActive({ ...EMPTY_SPEC, maxPerFund: 20 })).toBe(true);
  });

  it("ce que la demande dit est retenu tel quel", () => {
    // La table rase ne doit pas empêcher une phrase de renseigner la structure.
    const lu = sanitizePortfolioSpec({ minAssets: 3, maxAssets: 6, maxPerFund: 20 });
    expect(lu.minAssets).toBe(3);
    expect(lu.maxAssets).toBe(6);
    expect(lu.maxPerFund).toBe(20);
  });

  it("une demande muette sur la structure ne la renseigne pas", () => {
    const lu = sanitizePortfolioSpec({ sriMax: 4 });
    expect(lu.minAssets).toBeUndefined();
    expect(lu.maxAssets).toBeUndefined();
    expect(lu.maxPerFund).toBeUndefined();
  });
});

// ─── Le niveau de risque : un défaut MONTRÉ, plus un refus ──────────────────
//
// Un profil client entamé sans niveau de risque ne doit pas refuser de
// construire. Le moteur retombe sur « équilibré » : c'est le fait de ne RIEN
// DIRE qui poserait problème, pas le niveau médian lui-même. Le formulaire le montre donc sélectionné, le moteur
// l'applique, et l'atelier construit toujours. `risk_profile` reste `null` dans
// l'état — le recueil d'adéquation n'a pas été rempli, et cela reste vrai.

describe("le niveau de risque par défaut est celui qui est montré", () => {
  it("aucun profil de risque : le moteur applique le niveau médian", () => {
    const entame: RichClientProfile = { ...EMPTY_PROFILE, age: 50, amount_eur: 100_000 };
    expect(entame.risk_profile).toBeNull();
    expect(profileToConstraints(entame).maxWeightedSri)
      .toBe(profileToConstraints({ ...entame, risk_profile: RISK_PROFILE_DEFAUT }).maxWeightedSri);
  });

  it("un profil de risque choisi prime sur le défaut", () => {
    const prudent: RichClientProfile = { ...EMPTY_PROFILE, age: 50, risk_profile: "prudent" };
    expect(profileToConstraints(prudent).maxWeightedSri)
      .toBeLessThan(profileToConstraints({ ...prudent, risk_profile: RISK_PROFILE_DEFAUT }).maxWeightedSri!);
  });

  it("le défaut ne rend pas le profil « actif » : il n'a été choisi par personne", () => {
    // C'est ce booléen qui décide d'afficher « Réinitialiser » et de considérer
    // qu'un dossier client est ouvert.
    expect(isProfileActive(EMPTY_PROFILE)).toBe(false);
    expect(EMPTY_PROFILE.risk_profile).toBeNull();
  });
});

// ─── Chaque simulateur : un dossier type, pas un écran vide ─────────────────
//
// Des champs vides (montants, durées, âges, TMI) empêcheraient tout simulateur
// de calculer à l'ouverture : un conseiller qui veut simplement voir ce que fait
// « LMNP : micro-BIC ou réel » devrait d'abord saisir un dossier complet.
//
// Chaque champ requis porte donc une valeur TYPE, cohérente
// avec les autres champs de son simulateur (une valeur de contrat supérieure
// aux primes, un prix de vente supérieur au prix d'achat). Elles se voient à
// l'écran, se remplacent d'une frappe, et le report d'un simulateur à l'autre
// (handoff) continue de primer sur elles.
//
// Ce que ce fichier tient : que TOUS calculent, et qu'aucun ne rende
// un résultat vide ou aberrant sur ces valeurs.

describe("chaque simulateur calcule dès son ouverture", () => {
  it("aucun champ ne reste requis sans valeur", () => {
    const bloquants = SIMULATEURS.flatMap((def) =>
      missingFields(def, defaultValues(def)).map((f) => `${def.id}/${f.key}`),
    );
    expect(bloquants, "un champ requis sans défaut bloque tout l'écran").toEqual([]);
  });

  it("aucun blocage d'ensemble ne se déclenche sur les valeurs types", () => {
    // `incomplet` reste en place — il couvre le cas « tout remis à zéro à la
    // main » — mais il ne doit jamais parler à l'ouverture.
    const bloques = SIMULATEURS
      .filter((def) => def.incomplet?.(defaultValues(def)))
      .map((def) => def.id);
    expect(bloques).toEqual([]);
  });

  it("tous rendent un résultat chiffré, sans NaN ni Infinity", () => {
    const fautifs: string[] = [];
    for (const def of SIMULATEURS) {
      const r = def.compute(defaultValues(def));
      if (!r.kpis.length) { fautifs.push(`${def.id} : aucun indicateur`); continue; }
      // Les valeurs sont déjà formatées par le calcul : un NaN s'y lirait tel
      // quel à l'écran (« NaN € »), et c'est exactement ce qu'on traque.
      const casses = r.kpis.filter((k) => /NaN|Infinity|undefined/.test(k.value));
      if (casses.length) fautifs.push(`${def.id} : ${casses.map((k) => `${k.label} = ${k.value}`).join(", ")}`);
    }
    expect(fautifs).toEqual([]);
  });

  it("les hypothèses de marché et les barèmes n'ont pas bougé", () => {
    const garde = (id: string, key: string) =>
      SIMULATEUR_BY_ID[id]?.fields.find((f) => f.key === key)?.default;
    expect(garde("epargne-capitalisation", "rendement")).toBe(4);
    expect(garde("epargne-capitalisation", "inflation")).toBe(2);
    // Taux du livret A : révisé les 1ᵉʳ février et août. 1,70 % depuis le
    // 01/08/2026 ; un défaut périmé à 2,4 % (février 2024) donnerait au livret A
    // une avance de 0,7 pt dans le comparateur — sur l'enveloppe
    // que ce simulateur sert justement à écarter d'un placement long.
    expect(garde("comparateur-enveloppes", "taux_livret")).toBe(1.7);
    expect(garde("credit-immobilier", "taux")).toBe(3.5);
  });

  it("les zéros neutres restent des zéros : « pas d'apport », « pas de travaux »", () => {
    const garde = (id: string, key: string) =>
      SIMULATEUR_BY_ID[id]?.fields.find((f) => f.key === key)?.default;
    expect(garde("credit-immobilier", "apport")).toBe(0);
    expect(garde("epargne-capitalisation", "versement_mensuel")).toBe(0);
    expect(garde("lmnp", "charges")).toBe(0);
  });

  it("un blocage d'ensemble parle encore quand on efface tout", () => {
    // La garde n'a pas disparu : un bilan dont chaque poste a été remis à zéro
    // à la main n'affiche pas « Patrimoine net : 0 € » comme un résultat.
    const bilan = SIMULATEUR_BY_ID["bilan-patrimonial"];
    const vide = Object.fromEntries(bilan.fields.map((f) => [f.key, 0]));
    expect(bilan.incomplet!(vide)).toBe("Renseignez au moins un poste du patrimoine.");
  });
});
