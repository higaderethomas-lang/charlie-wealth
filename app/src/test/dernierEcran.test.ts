import { describe, it, expect, beforeEach } from "vitest";
import {
  DERNIER_ECRAN_KEY,
  apresVisite,
  estEcranResultat,
  lireDerniersEcrans,
  noterEcran,
  ongletDe,
  parseDerniersEcrans,
} from "@/lib/dernierEcran";

// La mémoire de navigation : où l'on en était, onglet par onglet.
//
// Ce qu'elle évite : construire un portefeuille, passer à la Recherche, revenir par le
// rail, et retomber sur le formulaire VIDE de l'atelier alors que le portefeuille
// est toujours en cache, sans que rien à l'écran ne dise qu'il existe encore un
// résultat quelque part.

describe("ongletDe", () => {
  it("rattache une route à son onglet, racine comprise", () => {
    expect(ongletDe("/portefeuille")).toBe("/portefeuille");
    expect(ongletDe("/portefeuille/resultat")).toBe("/portefeuille");
  });

  it("ne rattache rien à un onglet sans écran de résultat, ni hors onglet", () => {
    expect(ongletDe("/partenaires")).toBeNull();
    expect(ongletDe("/cabinet")).toBeNull();
    expect(ongletDe("/fonds/LU1866903203")).toBeNull();
  });

  // Le préfixe se compare sur un SEGMENT entier : sans le « / », un futur
  // « /recherches » serait rangé dans l'onglet Recherche.
  it("ne confond pas un onglet avec une route qui commence pareil", () => {
    expect(ongletDe("/rechercheXYZ")).toBeNull();
  });
});

describe("estEcranResultat", () => {
  it("reconnaît l'écran de résultat de chaque onglet", () => {
    expect(estEcranResultat("/recherche/resultat")).toBe(true);
    expect(estEcranResultat("/portefeuille/resultat")).toBe(true);
  });

  it("écarte les réglages", () => {
    expect(estEcranResultat("/recherche")).toBe(false);
    expect(estEcranResultat("/portefeuille")).toBe(false);
  });

  /**
   * 🛑 Le point qui coûte cher : l'onglet Portefeuille porte DEUX routes qui
   * finissent par « /resultat » et qui ne sont que des redirections gardées pour
   * les vieux liens. Mémoriser l'une d'elles enverrait l'onglet Portefeuille
   * dans les Simulateurs au clic suivant.
   */
  it("écarte les redirections héritées qui finissent par /resultat", () => {
    expect(estEcranResultat("/portefeuille/analyser/resultat")).toBe(false);
    expect(estEcranResultat("/portefeuille/construire/resultat")).toBe(false);
  });
});

describe("apresVisite", () => {
  it("retient l'écran de résultat visité", () => {
    expect(apresVisite({}, "/portefeuille/resultat")).toEqual({
      "/portefeuille": "/portefeuille/resultat",
    });
  });

  it("oublie l'onglet dès qu'on revient à ses réglages", () => {
    const memoire = { "/portefeuille": "/portefeuille/resultat" };
    expect(apresVisite(memoire, "/portefeuille")).toEqual({});
  });

  it("n'oublie QUE l'onglet visité", () => {
    const memoire = {
      "/portefeuille": "/portefeuille/resultat",
      "/recherche": "/recherche/resultat",
    };
    expect(apresVisite(memoire, "/recherche")).toEqual({
      "/portefeuille": "/portefeuille/resultat",
    });
  });

  // Ouvrir la fiche d'un fonds depuis un résultat, ou aller régler son cabinet,
  // ne dit rien de l'onglet qu'on vient de quitter : on n'y touche pas.
  it("ne touche à rien hors des onglets", () => {
    const memoire = { "/recherche": "/recherche/resultat" };
    expect(apresVisite(memoire, "/fonds/LU1866903203")).toBe(memoire);
    expect(apresVisite(memoire, "/cabinet")).toBe(memoire);
  });

  it("rend la MÊME mémoire quand rien ne change (pas de rendu inutile)", () => {
    const memoire = { "/recherche": "/recherche/resultat" };
    expect(apresVisite(memoire, "/recherche/resultat")).toBe(memoire);
    expect(apresVisite({}, "/recherche")).toEqual({});
  });
});

describe("parseDerniersEcrans", () => {
  it("relit ce qui a été écrit", () => {
    expect(parseDerniersEcrans('{"/recherche":"/recherche/resultat"}')).toEqual({
      "/recherche": "/recherche/resultat",
    });
  });

  it("une mémoire absente, illisible ou d'un autre type vaut une mémoire vide", () => {
    expect(parseDerniersEcrans(null)).toEqual({});
    expect(parseDerniersEcrans("{pas du json")).toEqual({});
    expect(parseDerniersEcrans("[]")).toEqual({});
    expect(parseDerniersEcrans('"texte"')).toEqual({});
  });

  // Une route supprimée entre deux versions ne doit pas renvoyer le conseiller
  // sur une adresse morte : on ne rend que ce qu'on saurait réécrire.
  it("écarte les couples que la version courante ne connaît pas", () => {
    expect(
      parseDerniersEcrans(
        '{"/recherche":"/recherche/vieux-resultat","/inconnu":"/inconnu/resultat","/recherche/resultat":1}',
      ),
    ).toEqual({});
  });
});

describe("noterEcran (stockage de session)", () => {
  beforeEach(() => sessionStorage.clear());

  it("écrit, relit, puis efface au retour aux réglages", () => {
    expect(noterEcran("/portefeuille/resultat")).toEqual({
      "/portefeuille": "/portefeuille/resultat",
    });
    expect(lireDerniersEcrans()).toEqual({ "/portefeuille": "/portefeuille/resultat" });

    expect(noterEcran("/portefeuille")).toEqual({});
    expect(lireDerniersEcrans()).toEqual({});
  });

  it("survit au passage par un autre onglet", () => {
    noterEcran("/portefeuille/resultat");
    noterEcran("/recherche");
    noterEcran("/recherche/resultat");
    expect(lireDerniersEcrans()).toEqual({
      "/portefeuille": "/portefeuille/resultat",
      "/recherche": "/recherche/resultat",
    });
  });

  /**
   * 🛑 AUCUN CHEMIN MÉMORISÉ NE PORTE DE REQUÊTE, et ce n'est pas une question de
   * propreté d'URL : c'est ce qui empêche le MUR DE CONTACT de se lever trop tôt.
   *
   * `/recherche/resultat` ne signale « recherche » au mur que si l'adresse porte une
   * intention de recherche (`hasInitialFilter` → `<SignalMur>`), et le seuil est de
   * TROIS. Le jour où cette mémoire garderait le `?q=`, revenir sur l'onglet Recherche
   * par le rail vaudrait une recherche de plus à chaque fois : trois allers-retours
   * sans avoir rien cherché mureraient le conseiller. Mesuré : le compteur reste à 1
   * sur deux retours, et tombe bien à 3 sur trois vraies recherches.
   */
  it("ne mémorise jamais de requête, seulement un chemin", () => {
    for (const chemin of [
      "/recherche/resultat",
      "/portefeuille/resultat",
    ]) {
      noterEcran(chemin);
    }
    const memorises = Object.values(lireDerniersEcrans());
    expect(memorises).toHaveLength(2);
    expect(memorises.filter((c) => c.includes("?") || c.includes("&"))).toEqual([]);
  });

  it("ne réécrit rien quand la visite n'apprend rien", () => {
    noterEcran("/recherche/resultat");
    sessionStorage.setItem(DERNIER_ECRAN_KEY, '{"/recherche":"/recherche/resultat"}');
    noterEcran("/fonds/LU1866903203");
    expect(sessionStorage.getItem(DERNIER_ECRAN_KEY)).toBe('{"/recherche":"/recherche/resultat"}');
  });
});
