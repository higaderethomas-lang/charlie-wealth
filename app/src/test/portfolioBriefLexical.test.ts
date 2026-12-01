import { describe, it, expect } from "vitest";
import { lexicalBrief, mergeBriefs } from "@/lib/portfolioBriefLexical";

// Le plancher déterministe de l'atelier Portefeuille. Ce qui est testé ici est
// exactement ce que le CGP voit remplir quand le modèle est absent : une
// régression dans ce fichier, c'est un formulaire qui redevient vide.

describe("lexicalBrief — profil client", () => {
  it("lit montant, âge, profil de risque et horizon d'une demande complète", () => {
    const { profile } = lexicalBrief(
      "300 000 € à placer pour un couple de 52 ans, profil équilibré, horizon 10 ans",
    );
    expect(profile.amount_eur).toBe(300000);
    expect(profile.age).toBe(52);
    expect(profile.risk_profile).toBe("equilibre");
    expect(profile.horizon_years).toBe(10);
  });

  it("distingue l'âge de l'horizon, qui s'écrivent tous deux « N ans »", () => {
    const { profile } = lexicalBrief("cliente de 58 ans, sur 15 ans");
    expect(profile.age).toBe(58);
    expect(profile.horizon_years).toBe(15);
  });

  it("lit l'âge amené par un relatif : « mon client qui a 50 ans »", () => {
    // Le « a » nu était un marqueur d'horizon : la phrase la plus naturelle du
    // métier donnait un client de 50 ans avec un horizon de placement de 50 ans.
    const { profile } = lexicalBrief(
      "un portefeuille pour mon client qui a 50 ans, qui a 100 000 € à placer",
    );
    expect(profile.age).toBe(50);
    expect(profile.amount_eur).toBe(100000);
    expect(profile.horizon_years).toBeUndefined();
  });

  it("lit encore l'horizon sur les tournures qui en portent un", () => {
    expect(lexicalBrief("300 k€ sur 10 ans").profile.horizon_years).toBe(10);
    expect(lexicalBrief("horizon de 12 ans").profile.horizon_years).toBe(12);
    expect(lexicalBrief("horizon à 8 ans").profile.horizon_years).toBe(8);
    expect(lexicalBrief("placer sur 15 ans").profile.horizon_years).toBe(15);
    expect(lexicalBrief("dans 5 ans").profile.horizon_years).toBe(5);
  });

  it("comprend les abréviations de montant", () => {
    expect(lexicalBrief("150 k€ à investir").profile.amount_eur).toBe(150000);
    expect(lexicalBrief("1,2 M€ à placer").profile.amount_eur).toBe(1200000);
  });

  it("range un montant périodique en versements, jamais en capital", () => {
    const { profile } = lexicalBrief("300 k€ et 500 € par mois");
    expect(profile.amount_eur).toBe(300000);
    expect(profile.versements).toBe("mensuel");
    // Le MONTANT mensuel est gardé (il alimente la projection), pas seulement
    // la fréquence — le parseur le détectait puis le jetait.
    expect(profile.monthly_eur).toBe(500);
  });

  it("lit l'étalement du versement initial (investissement progressif)", () => {
    const { profile } = lexicalBrief("100 k€ étalés sur 10 mois puis 500 € par mois");
    expect(profile.amount_eur).toBe(100000);
    expect(profile.spread_months).toBe(10);
    expect(profile.monthly_eur).toBe(500);
    // Sans mention d'étalement : pas d'invention.
    expect(lexicalBrief("100 k€ à investir").profile.spread_months).toBeUndefined();
  });

  it("lit l'expérience et la réaction à la baisse", () => {
    const { profile } = lexicalBrief("client novice qui vend en cas de baisse");
    expect(profile.experience).toBe("novice");
    expect(profile.reaction_baisse).toBe("vendre");
  });

  it("ne retient une perte maximale que sur un palier du barème", () => {
    expect(lexicalBrief("ne veut pas perdre plus de 20 %").profile.perte_max).toBe("20");
    // 15 % n'est pas un palier : arrondir au voisin trahirait le client.
    expect(lexicalBrief("ne veut pas perdre plus de 15 %").profile.perte_max).toBeUndefined();
  });

  it("lit l'objectif et les enveloppes citées", () => {
    const { profile } = lexicalBrief("préparer la retraite, sur un PER et un PEA");
    expect(profile.objectif).toBe("retraite");
    expect(profile.envelopes).toEqual(expect.arrayContaining(["PER", "PEA"]));
  });

  it("ne retient une TMI que sur une tranche réelle", () => {
    expect(lexicalBrief("TMI 41 %").profile.tmi).toBe("41");
    expect(lexicalBrief("TMI 37 %").profile.tmi).toBeUndefined();
  });

  // Le rapport au risque s'écrit en clair bien plus souvent qu'avec l'étiquette
  // MIF. N'attraper que « prudent » laissait le profil vide sur la formulation
  // la plus naturelle, et le moteur retombait alors sur « équilibré » — c'est-à-
  // dire l'inverse de ce que le conseiller venait d'écrire.
  it("lit le rapport au risque écrit en clair, pas seulement l'étiquette MIF", () => {
    for (const phrase of [
      "client qui est averse au risque",
      "il a une aversion au risque",
      "le client ne veut pas prendre de risque",
      "placer sans prendre de risque",
      "un client frileux",
      "objectif : préserver son capital",
    ]) {
      expect(lexicalBrief(phrase).profile.risk_profile, phrase).toBe("prudent");
    }
  });

  it("lit aussi l'appétence pour le risque écrite en clair", () => {
    expect(lexicalBrief("client prêt à prendre des risques").profile.risk_profile).toBe("dynamique");
    expect(lexicalBrief("il accepte le risque").profile.risk_profile).toBe("dynamique");
  });

  it("« ne veut pas prendre de risque » n'est pas lu comme une appétence", () => {
    // Piège de la négation : « prendre des risques » et « ne veut pas prendre de
    // risque » partagent leurs mots pour dire l'inverse.
    expect(lexicalBrief("le client ne veut pas prendre de risques").profile.risk_profile).toBe(
      "prudent",
    );
  });

  it("un profil de risque seul ne renseigne RIEN d'autre", () => {
    // Ni tolérance aux pertes, ni réaction à une baisse, ni classes, ni zones :
    // ce sont des réponses du client, pas des conséquences de son profil.
    const { profile } = lexicalBrief("client de 50 ans, 100 000 € à placer, averse au risque");
    expect(profile.age).toBe(50);
    expect(profile.amount_eur).toBe(100000);
    expect(profile.risk_profile).toBe("prudent");
    expect(profile.perte_max).toBeUndefined();
    expect(profile.reaction_baisse).toBeUndefined();
    expect(profile.asset_classes).toBeUndefined();
    expect(profile.geographies).toBeUndefined();
  });
});

describe("lexicalBrief — réglages du portefeuille", () => {
  it("lit une répartition cible dans les deux ordres d'écriture", () => {
    expect(lexicalBrief("60 % actions et 40 % d'obligations").portfolio.classTargets).toEqual({
      actions: 60,
      obligations: 40,
    });
    expect(lexicalBrief("actions : 70 %, obligations : 30 %").portfolio.classTargets).toEqual({
      actions: 70,
      obligations: 30,
    });
  });

  it("lit une borne comme bande, pas comme cible", () => {
    const { portfolio } = lexicalBrief("au moins 20 % d'obligations, pas plus de 10 % d'immobilier");
    expect(portfolio.classBands).toEqual({
      obligations: { min: 20 },
      immobilier: { max: 10 },
    });
    expect(portfolio.classTargets).toBeUndefined();
  });

  it("lit le nombre de lignes sous ses trois formes", () => {
    expect(lexicalBrief("pas plus de 6 lignes").portfolio.maxAssets).toBe(6);
    const entre = lexicalBrief("entre 5 et 8 supports").portfolio;
    expect(entre.minAssets).toBe(5);
    expect(entre.maxAssets).toBe(8);
    expect(lexicalBrief("un portefeuille de 6 lignes").portfolio.maxAssets).toBe(6);
  });

  it("distingue un plafond par ligne d'un nombre de lignes", () => {
    const { portfolio } = lexicalBrief("pas plus de 20 % par fonds, pas plus de 6 lignes");
    expect(portfolio.maxPerFund).toBe(20);
    expect(portfolio.maxAssets).toBe(6);
  });

  it("lit le SRI, les frais et le style de gestion", () => {
    const { portfolio } = lexicalBrief("SRI 4 max, frais sous 1 %, que des ETF");
    expect(portfolio.sriMax).toBe(4);
    expect(portfolio.terMax).toBe(1);
    expect(portfolio.managementStyles).toEqual(["passif"]);
  });

  it("lit la durabilité par ordre de précision", () => {
    expect(lexicalBrief("un portefeuille ISR").portfolio.esg).toBe("art8");
    expect(lexicalBrief("des fonds article 9").portfolio.esg).toBe("art9");
    expect(lexicalBrief("uniquement des fonds labellisés").portfolio.esg).toBe("labelise");
  });

  it("« durable » ou « responsable » seuls ne posent PAS de contrainte SFDR", () => {
    // « un patrimoine durable » ou « un investisseur responsable » dans un brief ne
    // doit pas poser Art. 8 en silence et filtrer tout l'univers (contrainte
    // fantôme). Seuls les signaux explicites comptent.
    expect(lexicalBrief("construire un patrimoine durable sur 10 ans").portfolio.esg).toBeUndefined();
    expect(lexicalBrief("un investisseur responsable de famille").portfolio.esg).toBeUndefined();
    expect(lexicalBrief("une allocation verte et durable").portfolio.esg).toBeUndefined();
    // Les signaux explicites, eux, posent toujours la contrainte.
    expect(lexicalBrief("des fonds ESG").portfolio.esg).toBe("art8");
    expect(lexicalBrief("classification SFDR exigée").portfolio.esg).toBe("art8");
  });

  it("lit les zones citées comme marchés", () => {
    expect(lexicalBrief("exposé Europe et émergents").portfolio.geoTargets).toEqual(
      expect.arrayContaining(["europe", "emergents"]),
    );
  });

  it("propose le nom d'assureur cité, nu et complet", () => {
    const { portfolio } = lexicalBrief("500 k€ chez Generali, profil équilibré");
    expect(portfolio.insurers).toContain("generali");
  });

  it("lit la méthode et la couverture de change", () => {
    const { portfolio } = lexicalBrief("en HRP, parts couvertes en euro");
    expect(portfolio.method).toBe("hrp");
    expect(portfolio.preferHedged).toBe(true);
  });
});

describe("lexicalBrief — ne rien extraire vaut mieux qu'extraire faux", () => {
  it("rend un brief vide sur une phrase sans grandeur", () => {
    const b = lexicalBrief("je voudrais un portefeuille pour mon client");
    expect(b.profile).toEqual({});
    expect(b.portfolio).toEqual({});
  });

  it("rend un brief vide sur une chaîne vide", () => {
    const b = lexicalBrief("");
    expect(b.profile).toEqual({});
    expect(b.portfolio).toEqual({});
  });

  it("ne prend pas un taux d'intérêt pour une poche obligataire", () => {
    const { portfolio } = lexicalBrief("un taux à 3 %");
    expect(portfolio.classTargets).toBeUndefined();
  });

  it("ne prend pas la nationalité du client pour une exposition géographique", () => {
    expect(lexicalBrief("un client français de 50 ans").portfolio.geoTargets).toBeUndefined();
  });

  it("n'exclut un secteur que s'il est explicitement écarté", () => {
    expect(lexicalBrief("sans fossiles ni tabac").portfolio.exclusions).toEqual(
      expect.arrayContaining(["fossiles", "tabac"]),
    );
    // Le même secteur, cité pour y investir : l'inverse exact.
    expect(lexicalBrief("investir dans le pétrole").portfolio.exclusions).toBeUndefined();
  });

  it("n'invente pas un capital à partir d'un nombre sans unité", () => {
    expect(lexicalBrief("un portefeuille de 300 000").profile.amount_eur).toBeUndefined();
  });

  it("écarte une valeur hors bornes plutôt que de la ramener dans l'intervalle", () => {
    // 14 lignes dépasse le maximum admis (12) : le champ reste vide.
    expect(lexicalBrief("pas plus de 14 lignes").portfolio.maxAssets).toBeUndefined();
  });
});

describe("mergeBriefs", () => {
  const plancher = lexicalBrief("300 k€ à placer, profil prudent, pas plus de 6 lignes");

  it("laisse le modèle écraser les champs qu'il a réellement lus", () => {
    const fusion = mergeBriefs(plancher, {
      profile: { risk_profile: "dynamique" },
      portfolio: { sriMax: 5 },
    });
    expect(fusion.profile.risk_profile).toBe("dynamique");
    expect(fusion.portfolio.sriMax).toBe(5);
  });

  it("conserve la lecture déterministe sur les champs muets du modèle", () => {
    const fusion = mergeBriefs(plancher, { profile: {}, portfolio: {} });
    expect(fusion.profile.amount_eur).toBe(300000);
    expect(fusion.profile.risk_profile).toBe("prudent");
    expect(fusion.portfolio.maxAssets).toBe(6);
  });
});

// ─── « avec N fonds » : la demande la plus ordinaire de la landing ───────────
// Elle ne remplissait rien — pire, « avec 4 fonds » repartait en NOM D'ASSUREUR
// et bornait l'univers du moteur à un partenaire qui n'existe pas.

describe("lexicalBrief — taille du portefeuille demandée", () => {
  it("lit « avec 4 fonds » comme un plafond de lignes", () => {
    const { portfolio } = lexicalBrief("je voudrais construire un portefeuille avec 4 fonds assez diversifiés");
    expect(portfolio.maxAssets).toBe(4);
    expect(portfolio.insurers).toBeUndefined();
  });

  it("lit la taille écrite en toutes lettres", () => {
    expect(lexicalBrief("un portefeuille avec quatre fonds").portfolio.maxAssets).toBe(4);
  });

  it("lit le qualificatif placé APRÈS : « 5 supports maximum »", () => {
    expect(lexicalBrief("un portefeuille diversifié avec 5 supports maximum").portfolio.maxAssets).toBe(5);
  });
});

describe("lexicalBrief — un nombre n'est jamais un assureur", () => {
  it("ne prend pas « avec 200 000 € » pour un partenaire nommé", () => {
    const b = lexicalBrief("allocation équilibrée pour un client de 45 ans avec 200 000 € à placer");
    expect(b.portfolio.insurers).toBeUndefined();
    expect(b.profile.amount_eur).toBe(200000);
  });

  it("ne prend pas le vocabulaire du métier pour un partenaire nommé", () => {
    expect(lexicalBrief("un portefeuille avec des ETF actions").portfolio.insurers).toBeUndefined();
  });

  it("reconnaît toujours un assureur réellement cité", () => {
    expect(lexicalBrief("un portefeuille équilibré chez Generali").portfolio.insurers).toEqual(["generali"]);
    expect(lexicalBrief("300 k€ avec Suravenir").portfolio.insurers).toEqual(["suravenir"]);
  });
});
