import type { Metadata, Viewport } from "next";
import { Inter, DM_Mono } from "next/font/google";
import { SITE_URL } from "@/lib/site";
import { SITE_NAME } from "@/lib/seo";
import "./globals.css";

// Police d'interface unique : Inter. Sans-serif neutre, institutionnelle et
// hyper-lisible pour les tableaux financiers denses (registre fintech/banque,
// pas « éditorial/coffee shop »). Elle alimente --font-sans, que `body` pose
// pour toute l'app ; il n'y a plus de serif décorative ni d'alias vers elle.
// DM Mono reste réservé aux chiffres et ISIN tabulaires.
//
// L'italique est chargé parce qu'il sert : le marqueur « fermé » d'un contrat
// (onglet Partenaires, fiche assureur) et l'absence d'historique de VL dans la
// comparaison de fonds.
const inter = Inter({
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const dmMono = DM_Mono({
  weight: ["400", "500"],
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

const TITLE = SITE_NAME;
const DESCRIPTION =
  "Recherche de fonds, allocation, simulateurs et frais pour les conseillers en gestion de patrimoine.";

// Outil installé chez chaque CGP, hors moteurs de recherche : aucune balise de partage.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: TITLE, template: `%s · ${TITLE}` },
  description: DESCRIPTION,
  robots: { index: false, follow: false },
};

// Rendu mobile correct : largeur = écran, pas de zoom desktop par défaut.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="fr"
      className={`${inter.variable} ${dmMono.variable} h-full`}
    >
      {/* suppressHydrationWarning : les extensions navigateur (Grammarly…)
          injectent des attributs dans <body> avant l'hydratation React →
          faux mismatch serveur/client. N'affecte que CETTE balise, pas ses
          enfants (les vraies erreurs d'hydratation restent visibles). */}
      <body className="h-full" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
