import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  TOUR_LARGEUR_MIN,
  TOUR_OPEN_EVENT,
  TOUR_STEPS,
  isTourDone,
  markTourDone,
  ouvrirVisite,
  visiteSpontaneePermise,
} from "@/lib/tour";

describe("tour content", () => {
  it("suit l'ordre du rail : recherche, contrats, portefeuille, analyse, dossiers, aide", () => {
    expect(TOUR_STEPS.map((s) => s.key)).toEqual([
      "recherche",
      "contrats",
      "portefeuille",
      "analyse",
      "dossiers",
      "aide",
    ]);
  });

  // Régression : la visite v11 présentait Simulateurs, Frais, Partenaires et Mon
  // cabinet, absents du rail de cette version.
  it("ne présente aucun onglet absent du rail", () => {
    const texte = TOUR_STEPS.map((s) => `${s.title} ${s.body}`).join(" ");
    for (const absent of ["Simulateurs", "Frais", "Partenaires", "Mon cabinet"]) {
      expect(texte).not.toContain(absent);
    }
  });

  it("chaque étape a un titre et un corps non vides", () => {
    for (const s of TOUR_STEPS) {
      expect(s.title.trim().length).toBeGreaterThan(0);
      expect(s.body.trim().length).toBeGreaterThan(0);
    }
  });

  it("le texte reste sobre : pas de tiret cadratin ni demi-cadratin", () => {
    for (const s of TOUR_STEPS) {
      expect(s.title).not.toMatch(/[—–]/);
      expect(s.body).not.toMatch(/[—–]/);
    }
  });

  // Régression : l'étape d'aide désignait « le logo Charlie en haut à droite »
  // alors que le déclencheur du guide est devenu une icône d'aide.
  it("l'étape d'aide ne renvoie plus au logo", () => {
    const aide = TOUR_STEPS.find((s) => s.key === "aide");
    expect(aide?.body).toMatch(/icône d'aide/i);
    expect(aide?.body).not.toMatch(/logo/i);
  });
});

describe("tour storage", () => {
  const CURRENT = "charlie_tour_v12_done";
  // Clés des versions antérieures, y compris la variante `v8s` qui marquait la
  // visite vue quand les Simulateurs étaient encore derrière une variable d'env.
  const ANCIENNES = ["charlie_tour_v7_done", "charlie_tour_v8_done", "charlie_tour_v8s_done", "charlie_tour_v9_done", "charlie_tour_v11_done"];

  beforeEach(() => {
    [CURRENT, ...ANCIENNES].forEach((k) => localStorage.removeItem(k));
  });

  it("n'est pas terminé par défaut", () => {
    expect(isTourDone()).toBe(false);
  });

  it("devient terminé après markTourDone", () => {
    markTourDone();
    expect(isTourDone()).toBe(true);
  });

  it("écrit sur la clé de la version courante", () => {
    markTourDone();
    expect(localStorage.getItem(CURRENT)).toBe("1");
  });

  // Régression : la mise en production des Simulateurs ajoute un onglet au rail
  // de TOUS les utilisateurs existants. Sans bump de version, leur clé est déjà
  // posée et la visite ne se rejoue jamais : ils découvriraient l'onglet sans un
  // mot d'explication. Chaque clé antérieure doit donc être ignorée.
  it.each(ANCIENNES)("ignore la clé antérieure %s", (ancienne) => {
    localStorage.setItem(ancienne, "1");
    expect(isTourDone()).toBe(false);
  });
});

// Régression : la visite s'ouvrait dès l'arrivée, y compris pour un
// visiteur venu de Google sur mobile. Un interstitiel à l'arrivée est pénalisé
// par Google et se ferme sans être lu sur une fiche atteinte en direct.
describe("visite spontanée : seulement à l'entrée dans l'outil, sur écran large", () => {
  const LARGE = 1280;

  it("s'ouvre sur la recherche, réglages ou résultats, en desktop", () => {
    expect(visiteSpontaneePermise("/recherche", LARGE)).toBe(true);
    expect(visiteSpontaneePermise("/recherche/resultat", LARGE)).toBe(true);
    expect(visiteSpontaneePermise("/recherche", TOUR_LARGEUR_MIN)).toBe(true);
  });

  it("jamais sous 768 px, même sur la recherche", () => {
    expect(TOUR_LARGEUR_MIN).toBe(768);
    expect(visiteSpontaneePermise("/recherche", 767)).toBe(false);
    expect(visiteSpontaneePermise("/recherche/resultat", 390)).toBe(false);
  });

  it.each([
    "/",
    "/landing",
    "/accueil",
    "/fonds/FR0010315770",
    "/partenaires",
    "/partenaires/contrat",
    "/partenaires/compagnie",
    "/simulateurs",
    "/frais",
    "/portefeuille",
  ])("pas sur %s, même en desktop", (chemin) => {
    expect(visiteSpontaneePermise(chemin, LARGE)).toBe(false);
  });

  it("sans chemin connu, rien", () => {
    expect(visiteSpontaneePermise(null, LARGE)).toBe(false);
    expect(visiteSpontaneePermise(undefined, LARGE)).toBe(false);
  });

  it("reste accessible à la demande : ouvrirVisite émet l'événement", () => {
    const ecoute = vi.fn();
    window.addEventListener(TOUR_OPEN_EVENT, ecoute);
    ouvrirVisite();
    window.removeEventListener(TOUR_OPEN_EVENT, ecoute);
    expect(ecoute).toHaveBeenCalledTimes(1);
  });

  it("l'étape d'aide dit où la retrouver", () => {
    expect(TOUR_STEPS.find((s) => s.key === "aide")?.body).toMatch(/rouvre cette visite/);
  });
});
