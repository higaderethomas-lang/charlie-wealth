import { describe, it, expect, beforeAll } from "vitest";
import nextConfig from "../../next.config";

// Le site renvoie ses en-têtes de sécurité (Vercel ne pose que HSTS). Ce test
// tient la liste :
// retirer un en-tête d'ici demande de le faire exprès.

let entetes: Record<string, string>;
let csp: Record<string, string>;

beforeAll(async () => {
  const regles = await nextConfig.headers!();
  // Une seule règle, sur toutes les routes.
  expect(regles).toHaveLength(1);
  expect(regles[0].source).toBe("/:path*");

  entetes = Object.fromEntries(regles[0].headers.map((h) => [h.key, h.value]));

  // « default-src 'self' » → { "default-src": "'self'" }
  csp = Object.fromEntries(
    entetes["Content-Security-Policy"].split(";").map((d) => {
      const [nom, ...valeurs] = d.trim().split(/\s+/);
      return [nom, valeurs.join(" ")];
    }),
  );
});

describe("en-têtes de sécurité", () => {
  it("pose les quatre en-têtes attendus", () => {
    expect(entetes["X-Frame-Options"]).toBe("DENY");
    expect(entetes["X-Content-Type-Options"]).toBe("nosniff");
    expect(entetes["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(entetes["Permissions-Policy"]).toContain("camera=()");
  });

  it("ramène le CORS à notre origine (la bordure Vercel servait « * »)", () => {
    expect(entetes["Access-Control-Allow-Origin"]).toBe(
      "https://www.charliewealth.fr",
    );
  });
});

describe("politique de sécurité du contenu", () => {
  it("interdit l'encadrement du site, en CSP ET en X-Frame-Options", () => {
    // Doublon assumé : X-Frame-Options couvre ce qui ignore la CSP.
    expect(csp["frame-ancestors"]).toBe("'none'");
    expect(entetes["X-Frame-Options"]).toBe("DENY");
  });

  it("ferme par défaut, et ferme les vecteurs qui n'ont aucun usage ici", () => {
    expect(csp["default-src"]).toBe("'self'");
    expect(csp["object-src"]).toBe("'none'");
    expect(csp["frame-src"]).toBe("'none'");
    expect(csp["base-uri"]).toBe("'self'");
    expect(csp["form-action"]).toBe("'self'");
  });

  it("n'autorise aucune origine tierce (le navigateur ne parle qu'à nous)", () => {
    for (const directive of ["default-src", "script-src", "style-src", "connect-src"]) {
      expect(csp[directive]).not.toMatch(/https?:\/\//);
    }
  });

  it("pas d'eval en production (Turbopack n'en a besoin qu'en dev)", () => {
    // Le test tourne avec NODE_ENV=test, donc sur la branche production.
    expect(csp["script-src"]).not.toContain("'unsafe-eval'");
  });

  it("garde 'unsafe-inline' sur les scripts : Next hydrate sans nonce", () => {
    // Documenté à dessein — l'enlever exige un nonce par requête dans le proxy,
    // donc du rendu dynamique sur tout le site.
    expect(csp["script-src"]).toContain("'unsafe-inline'");
  });
});
