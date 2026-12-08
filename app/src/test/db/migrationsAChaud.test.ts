// @vitest-environment node
// Cas réel (12/2026) : une migration ajoutée pendant que le serveur tournait
// n'était appliquée qu'au redémarrage. Les fonds déposés restaient sans
// volatilité visible et l'optimiseur rendait « 0 fonds optimisables », sans
// rien qui dise pourquoi. Un membre qui met l'outil à jour sans le relancer
// tomberait dans le même piège.
import { describe, it, expect, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { creerAcces } from "@/lib/db/engine";

describe("migrations ajoutées pendant que l'outil tourne", () => {
  it("les applique au premier accès suivant, une seule fois", async () => {
    const pg = {} as PGlite;
    const ouvrir = vi.fn(async () => pg);
    const preparer = vi.fn(async () => {});
    let fichiers = "001";
    const acces = creerAcces(ouvrir, () => fichiers, preparer);

    expect(await acces()).toBe(pg);
    await acces();
    expect(ouvrir).toHaveBeenCalledTimes(1);
    expect(preparer).not.toHaveBeenCalled();

    fichiers = "001|002";
    await acces();
    await acces();
    expect(preparer).toHaveBeenCalledTimes(1);
    expect(preparer).toHaveBeenCalledWith(pg);
    expect(ouvrir).toHaveBeenCalledTimes(1);
  });

  it("une migration en échec n'empêche pas de réessayer au prochain accès", async () => {
    const pg = {} as PGlite;
    let fichiers = "001";
    const preparer = vi.fn().mockRejectedValueOnce(new Error("syntaxe")).mockResolvedValue(undefined);
    const acces = creerAcces(async () => pg, () => fichiers, preparer);
    await acces();
    fichiers = "001|002";
    await expect(acces()).rejects.toThrow("syntaxe");
    expect(await acces()).toBe(pg);
    expect(preparer).toHaveBeenCalledTimes(2);
  });

  it("un échec d'ouverture n'est pas gardé en cache", async () => {
    const pg = {} as PGlite;
    const ouvrir = vi.fn().mockRejectedValueOnce(new Error("verrou")).mockResolvedValue(pg);
    const acces = creerAcces(ouvrir, () => "001", async () => {});
    await expect(acces()).rejects.toThrow("verrou");
    expect(await acces()).toBe(pg);
  });
});
