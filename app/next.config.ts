import type { NextConfig } from "next";

// `=== "development"` et non `!== "production"` : le relâchement doit viser le
// seul `next dev`. Un `NODE_ENV` de test ou de préproduction ne doit pas hériter
// d'un 'unsafe-eval' au passage.
const isDev = process.env.NODE_ENV === "development";

// Politique de sécurité du contenu. Elle peut être serrée parce que le
// navigateur ne parle QU'À NOUS : toute lecture de base passe par une route
// serveur, aucun script tiers n'est chargé, et
// la seule URL externe du dépôt — la police de l'image OpenGraph — est
// récupérée PAR LE SERVEUR au build, jamais par la page.
//
//   'unsafe-inline' sur script-src : le routeur App de Next pousse son état
//   d'hydratation par balises <script> en ligne, sans nonce. L'enlever exige un
//   nonce par requête posé dans le proxy, donc du rendu dynamique sur tout le
//   site — le coût dépasse le gain ici (aucune saisie utilisateur n'est
//   réinjectée en HTML brut).
//   'unsafe-eval' + ws: uniquement en dev : rechargement à chaud de Turbopack.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  // Aucune iframe dans le produit (l'agenda est un LIEN, pas un cadre) et le
  // site ne doit jamais être encadré : la console admin s'ouvre au mot de passe
  // seul, un cadre invisible suffirait à voler un clic.
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "upgrade-insecure-requests",
].join("; ");

const nextConfig: NextConfig = {
  // `X-Powered-By: Next.js` annoncerait le cadriciel à chaque réponse : une empreinte
  // gratuite pour qui cherche les versions vulnérables.
  poweredByHeader: false,
  // En-têtes de sécurité (HSTS est posé par Vercel). frame-ancestors + X-Frame-Options font
  // doublon À DESSEIN — le second couvre les navigateurs et proxys qui ignorent
  // la CSP.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
          },
          // La bordure Vercel sert les pages préparées avec un
          // `Access-Control-Allow-Origin: *` hérité de sa configuration par
          // défaut. Rien ici n'est appelé depuis un autre domaine : on le
          // ramène à notre origine.
          { key: "Access-Control-Allow-Origin", value: "https://www.charliewealth.fr" },
        ],
      },
    ];
  },
  // Le badge de dev Next.js se place par défaut en bas à gauche, pile sur
  // l'icône « Mon cabinet » du rail (introuvable en dev). On le déporte.
  devIndicators: { position: "bottom-right" },
  // pdfjs et xlsx (extraction des relevés, /api/releve) restent des modules
  // Node externes : bundlés par Next, leurs imports dynamiques cassent
  // (résolution worker pour pdfjs ; cpexcel pour xlsx). @napi-rs/canvas est
  // requis DYNAMIQUEMENT par pdfjs-dist v6 legacy pour fournir DOMMatrix/Path2D :
  // sans lui en serverless, l'extraction texte throw (« Cannot polyfill
  // DOMMatrix ») → tout upload PDF de relevé tombait en 422. Externe = Next ne
  // tente pas de bundler ses binaires natifs par plateforme.
  // PGlite charge ses extensions (pg_trgm, unaccent) depuis son propre dossier : mis
  // dans un bundle, il ne les retrouve plus et la base s'ouvre sans elles.
  serverExternalPackages: ["pdfjs-dist", "xlsx", "@napi-rs/canvas", "@electric-sql/pglite"],
  // pdfjs-dist charge par import DYNAMIQUE (invisible au traceur de fichiers)
  // deux choses absentes de la lambda sinon :
  //   • son worker `pdf.worker.mjs` (« Setting up fake worker failed: Cannot
  //     find module …/pdf.worker.mjs ») → le VRAI blocage du 422 ;
  //   • @napi-rs/canvas + son binaire natif de plateforme (DOMMatrix/Path2D).
  // On force l'inclusion des deux dans les lambdas des routes qui lisent des PDF.
  outputFileTracingIncludes: {
    "/api/releve": [
      "./node_modules/pdfjs-dist/legacy/build/**/*",
      "./node_modules/@napi-rs/canvas*/**/*",
    ],
    "/api/dici/parse": [
      "./node_modules/pdfjs-dist/legacy/build/**/*",
      "./node_modules/@napi-rs/canvas*/**/*",
    ],
  },
  // Alignement URL ↔ onglet du rail (juillet 2026) : l'onglet « Frais » vivait
  // sous /simulateur et « Partenaires » sous /assureurs. Les routes ont été
  // renommées pour coller aux libellés ; on garde les anciens chemins en
  // redirection permanente (301) pour les liens, signets et l'indexation SEO —
  // les query strings (?isins=…, ?key=…, ?company=…) sont préservées d'office.
  //
  // /calculateurs → /simulateurs (juillet 2026) : un seul mot dans le produit,
  // « simulateur ». La query string porte ici le pré-remplissage des passerelles
  // (?sim=…&<champ>=…&from=…) ; elle est préservée, un vieux lien arrive donc
  // sur le bon simulateur, déjà rempli.
  async redirects() {
    return [
      { source: "/simulateur", destination: "/frais", permanent: true },
      { source: "/assureurs", destination: "/partenaires", permanent: true },
      { source: "/assureurs/:path*", destination: "/partenaires/:path*", permanent: true },
      { source: "/calculateurs", destination: "/simulateurs", permanent: true },
      { source: "/api/calculateurs/:path*", destination: "/api/simulateurs/:path*", permanent: true },
    ];
  },
};

export default nextConfig;
