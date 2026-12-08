// @vitest-environment node
import { describe, it, expect } from "vitest";
import { etatVersion, mettreAJour, type Executer } from "@/lib/miseAJour";

/** Faux git : réponses par début de commande ; une réponse Error fait échouer l'appel. */
function faux(reponses: Record<string, string | Error>): Executer & { appels: string[] } {
  const appels: string[] = [];
  const f = (async (args: string[]) => {
    const cmd = args.join(" ");
    appels.push(cmd);
    const cle = Object.keys(reponses).find((k) => cmd.startsWith(k));
    const r = cle === undefined ? "" : reponses[cle];
    if (r instanceof Error) throw r;
    return r;
  }) as Executer & { appels: string[] };
  f.appels = appels;
  return f;
}

describe("etatVersion", () => {
  it("installée par git : version et retard", async () => {
    const e = await etatVersion(faux({ log: "8d8d976\n2026-12-07T23:42:02+01:00", "rev-list": "3" }));
    expect(e).toEqual({ git: true, commit: "8d8d976", date: "2026-12-07T23:42:02+01:00", enRetard: 3 });
  });
  it("branche sans suivi : comparée à la branche principale publiée", async () => {
    const g = faux({ log: "abc\n2026-12-07T00:00:00Z", "rev-parse --abbrev-ref": new Error("no upstream"), "rev-list": "2" });
    expect((await etatVersion(g)).enRetard).toBe(2);
    expect(g.appels).toContain("rev-list --count HEAD..origin/main");
  });
  it("GitHub injoignable : retard inconnu", async () => {
    const e = await etatVersion(faux({ log: "abc\n2026-12-07T00:00:00Z", fetch: new Error("réseau") }));
    expect(e.enRetard).toBeNull();
    expect(e.git).toBe(true);
  });
  it("sans git : rien à comparer", async () => {
    expect(await etatVersion(faux({ log: new Error("pas un dépôt") }))).toEqual({
      git: false, commit: null, date: null, enRetard: null,
    });
  });
});

describe("mettreAJour en version de production", () => {
  /** HEAD change après le pull quand `nouveau` est vrai. */
  function gitProd(nouveau: boolean): Executer {
    let tire = false;
    return (async (args: string[]) => {
      const cmd = args.join(" ");
      if (cmd.startsWith("pull")) tire = true;
      if (cmd.startsWith("rev-parse")) return tire && nouveau ? "bbb" : "aaa";
      return "";
    }) as Executer;
  }
  it("nouveau code : à relancer, même sans nouvelles dépendances", async () => {
    expect(await mettreAJour(gitProd(true), true)).toEqual({ ok: true, aRelancer: true });
  });
  it("déjà à jour : rien à relancer", async () => {
    expect(await mettreAJour(gitProd(false), true)).toEqual({ ok: true, aRelancer: false });
  });
});

describe("mettreAJour", () => {
  it("récupère la version publiée ; dépendances changées : à relancer", async () => {
    const g = faux({ "rev-parse": "aaa", status: "", diff: "app/package-lock.json" });
    expect(await mettreAJour(g)).toEqual({ ok: true, aRelancer: true });
    expect(g.appels).toContain("pull --ff-only --quiet");
  });
  it("dépendances inchangées : pas besoin de relancer", async () => {
    expect(await mettreAJour(faux({ "rev-parse": "aaa", status: "", diff: "" }))).toEqual({ ok: true, aRelancer: false });
  });
  it("fichiers modifiés sur le poste : refus, aucun pull", async () => {
    const g = faux({ "rev-parse": "aaa", status: " M app/src/x.ts" });
    expect(await mettreAJour(g)).toMatchObject({ ok: false, code: "modifications_locales" });
    expect(g.appels.some((a) => a.startsWith("pull"))).toBe(false);
  });
  it("sans git, ou échec du pull : message clair", async () => {
    expect(await mettreAJour(faux({ "rev-parse": new Error("x") }))).toMatchObject({ ok: false, code: "sans_git" });
    expect(await mettreAJour(faux({ "rev-parse": "a", status: "", pull: new Error("x") }))).toMatchObject({
      ok: false, code: "echec",
    });
  });
});
