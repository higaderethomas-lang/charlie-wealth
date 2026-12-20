// @vitest-environment node
import { describe, it, expect, afterAll } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { besoinConstruction, besoinInstallation, empreinte, empreinteCode, historiqueReecrit, modeLancement } from "../../../lancer.mjs";

const dir = mkdtempSync(join(tmpdir(), "charlie-lanceur-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("lanceur : installer seulement quand il le faut", () => {
  const lock = join(dir, "package-lock.json");
  const temoin = join(dir, ".charlie-installe");
  it("jamais installé : installation", () => {
    writeFileSync(lock, '{"v":1}');
    expect(besoinInstallation(lock, temoin)).toBe(true);
  });
  it("installé avec ces dépendances : rien à faire", () => {
    writeFileSync(temoin, empreinte(lock));
    expect(besoinInstallation(lock, temoin)).toBe(false);
  });
  it("une mise à jour change les dépendances : réinstallation", () => {
    writeFileSync(lock, '{"v":2}');
    expect(besoinInstallation(lock, temoin)).toBe(true);
  });
});

describe("lanceur : refaire la version de production seulement quand le code change", () => {
  const app = join(dir, "app");
  const temoin = join(app, ".next", ".charlie-construit");
  mkdirSync(join(app, "src"), { recursive: true });
  mkdirSync(join(app, ".next"), { recursive: true });
  writeFileSync(join(app, "src", "a.ts"), "1");

  it("jamais construite : construction", () => {
    expect(besoinConstruction(app, temoin)).toBe(true);
  });
  it("construite avec ce code : rien à faire", () => {
    writeFileSync(join(app, ".next", "BUILD_ID"), "x");
    writeFileSync(temoin, empreinteCode(app));
    expect(besoinConstruction(app, temoin)).toBe(false);
  });
  it("un fichier modifié ou ajouté : reconstruction", () => {
    writeFileSync(join(app, "src", "a.ts"), "22");
    expect(besoinConstruction(app, temoin)).toBe(true);
    writeFileSync(temoin, empreinteCode(app));
    writeFileSync(join(app, "src", "b.ts"), "");
    expect(besoinConstruction(app, temoin)).toBe(true);
  });
  it("même taille, date différente : reconstruction", () => {
    writeFileSync(temoin, empreinteCode(app));
    utimesSync(join(app, "src", "a.ts"), new Date(2020, 0, 1), new Date(2020, 0, 1));
    expect(besoinConstruction(app, temoin)).toBe(true);
  });
  it("version de production effacée : reconstruction", () => {
    writeFileSync(temoin, empreinteCode(app));
    rmSync(join(app, ".next", "BUILD_ID"));
    expect(besoinConstruction(app, temoin)).toBe(true);
  });
});

describe("lanceur : préparer sans démarrer, pour une installation par un assistant", () => {
  it("--preparer installe et construit seulement", () => {
    expect(modeLancement(["--preparer"])).toBe("preparer");
  });
  it("sans option : le parcours complet, démarrage compris", () => {
    expect(modeLancement([])).toBe("lancer");
    expect(modeLancement(["--autre"])).toBe("lancer");
  });
});

describe("historiqueReecrit", () => {
  it("reconnaît des commits locaux tous republiés sous d'autres empreintes", () => {
    expect(historiqueReecrit(["Thomas 1700000001", "Thomas 1700000002"], ["Thomas 1700000002", "Thomas 1700000001", "Thomas 1700000000"])).toBe(true);
  });
  it("garde un commit fait sur cet ordinateur", () => {
    expect(historiqueReecrit(["Thomas 1700000001", "Fred 1700009999"], ["Thomas 1700000001"])).toBe(false);
  });
  it("rien en local : pas de réécriture", () => {
    expect(historiqueReecrit([], ["Thomas 1700000001"])).toBe(false);
  });
});
