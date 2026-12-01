import type { Metadata } from "next";
import { SITE_URL, SUPPORT_EMAIL } from "@/lib/site";

// ── Référencement : une seule fabrique de métadonnées par page ────────────────
//
// 🛑 LE CANONIQUE NE S'HÉRITE PAS. Le layout racine posait `canonical: "/"` et
// `og:url` sur la racine pour TOUT le site : chaque fiche fonds, chaque contrat,
// chaque onglet déclarait aux moteurs « je suis un doublon de l'accueil ». Aucune
// page autre que l'accueil ne pouvait donc être indexée pour elle-même, sans le
// moindre symptôme visible. Chaque page indexable déclare désormais SA propre
// adresse, et une page qui n'en déclare pas n'en reçoit aucune par défaut.
//
// Ce module est pur (aucune I/O) : les pages lui passent ce qu'elles ont lu.

// Le nom affiché du produit : « Charlie Wealth », comme sur charliefinance.fr
// (décision du 24/11/2026), à la place du nom hérité du dépôt. Le dépôt, la
// base, les sources transmises à Charlie Mail
// gardent leurs identifiants techniques (`charlie-investissement`, `investissement-*`).
export const SITE_NAME = "Charlie Wealth";

/** Adresse absolue d'un chemin du site (canonique, données structurées). */
export function absoluteUrl(path: string): string {
  if (/^https?:\/\//.test(path)) return path;
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

type PageMeta = {
  /** Titre propre à la page, sans le nom du site (ajouté par le gabarit racine). */
  title: string;
  description: string;
  /** Chemin canonique, requête comprise quand elle désigne l'objet (`?key=`, `?sim=`). */
  path: string;
  /** `true` : titre pris tel quel, sans le suffixe du gabarit (accueil). */
  absoluteTitle?: boolean;
};

/** Texte alternatif de l'image d'aperçu (`app/opengraph-image.tsx`). */
export const OG_IMAGE_ALT = `${SITE_NAME}, trouver le bon support en une phrase`;

/**
 * L'image d'aperçu générée par `app/opengraph-image.tsx`. Elle doit être
 * redéclarée : une page qui pose son propre `openGraph` remplace l'objet entier
 * et perdait l'image de la convention de fichier (mesuré : plus aucun
 * `og:image` sur les pages dotées de métadonnées propres).
 */
const OG_IMAGE = { url: "/opengraph-image", width: 1200, height: 630, alt: OG_IMAGE_ALT, type: "image/png" };

/**
 * Métadonnées d'une page indexable : titre, description, canonique, aperçu de
 * lien.
 *
 * Le titre est toujours ABSOLU (nom du site compris) : un layout intermédiaire
 * qui déclare son propre titre interrompt le gabarit du layout racine pour les
 * pages en dessous (mesuré sur les fiches contrat, servies sans le nom du site).
 */
export function pageMetadata({ title, description, path, absoluteTitle }: PageMeta): Metadata {
  const fullTitle = absoluteTitle ? title : `${title} · ${SITE_NAME}`;
  return {
    title: { absolute: fullTitle },
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      locale: "fr_FR",
      siteName: SITE_NAME,
      url: path,
      title: fullTitle,
      description,
      images: [OG_IMAGE],
    },
    twitter: {
      card: "summary_large_image",
      title: fullTitle,
      description,
      images: [OG_IMAGE.url],
    },
  };
}

/**
 * Écrans de travail sans contenu propre (résultats calculés dans le navigateur,
 * réglages du cabinet, comparaisons composées par l'utilisateur) : on ne les
 * indexe pas, mais on laisse suivre leurs liens.
 */
export function noindexMetadata(title: string): Metadata {
  return { title, robots: { index: false, follow: true } };
}

/** Coupe une description à ~160 caractères sur une fin de mot. */
export function clampDescription(text: string, max = 160): string {
  // Espaces ordinaires seulement : `\s` engloberait l'insécable fine des
  // milliers (« 1 331 »), qui doit survivre.
  const clean = text.replace(/[ \t\r\n]+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 80 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.]+$/, "")}…`;
}

// ── Données structurées (JSON-LD) ─────────────────────────────────────────────
// Prudence : on ne décrit que ce que la page montre. Ni note, ni avis, ni prix,
// ni offre — rien qu'un moteur pourrait afficher comme une promesse.

type JsonLd = Record<string, unknown>;

export function organizationLd(): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${SITE_URL}/#organization`,
    name: "Charlie",
    url: SITE_URL,
    logo: absoluteUrl("/charlie-logo.png"),
    email: SUPPORT_EMAIL,
  };
}

/** Le site et sa recherche de fonds (`/recherche/resultat?q=`). */
export function websiteLd(): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${SITE_URL}/#website`,
    name: SITE_NAME,
    url: SITE_URL,
    inLanguage: "fr-FR",
    publisher: { "@id": `${SITE_URL}/#organization` },
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${SITE_URL}/recherche/resultat?q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

export function breadcrumbLd(items: { name: string; path: string }[]): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      item: absoluteUrl(it.path),
    })),
  };
}

/**
 * Un fonds, décrit sans rien promettre : nom, ISIN, société de gestion,
 * catégorie. `InvestmentFund` est le type schema.org dédié (sous-type de
 * `FinancialProduct`).
 */
export function fundLd(f: {
  isin: string;
  name: string;
  gestionnaire: string | null;
  category: string | null;
}): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "InvestmentFund",
    name: f.name,
    identifier: { "@type": "PropertyValue", propertyID: "ISIN", value: f.isin },
    url: absoluteUrl(`/fonds/${f.isin}`),
    ...(f.category ? { category: f.category } : {}),
    ...(f.gestionnaire ? { provider: { "@type": "Organization", name: f.gestionnaire } } : {}),
  };
}

/**
 * Sérialise pour une balise `<script type="application/ld+json">`. `<` est
 * échappé : un nom de fonds contenant `</script>` ne doit pas pouvoir fermer la
 * balise (les noms viennent de sources tierces).
 */
export function jsonLdString(data: JsonLd | JsonLd[]): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
