"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { FolderOpen, Logo, Search, Settings, Shield, TrendingUp, Wallet } from "@/components/ui/icons";
import { useBrand } from "@/components/BrandProvider";
import { EVT_RESET_TRAVAIL } from "@/lib/dossier";
import { lireDerniersEcrans, noterEcran, type DerniersEcrans } from "@/lib/dernierEcran";

// Les onglets de travail, dans l'ordre d'un dossier : trouver le support
// (Recherche), choisir le contrat d'assurance qui le loge (Gamme produit), bâtir le
// portefeuille, analyser l'existant.
const NAV = [
  { href: "/recherche",    icon: Search,     label: "Recherche" },
  { href: "/contrats",     icon: Shield,     label: "Gamme produit" },
  { href: "/portefeuille", icon: TrendingUp, label: "Portefeuille" },
  { href: "/analyse",      icon: Wallet,     label: "Analyse de l'existant", short: "Existant" },
  { href: "/dossiers",     icon: FolderOpen, label: "Dossiers" },
];

// Réglages (dépôt des fonds, clé IA, état de la base) : un réglage, pas une étape
// du travail. En pied de rail, hors de la visite guidée.
const REGLAGES = { href: "/reglages", icon: Settings, label: "Réglages" };

function RailItem({
  href,
  icon: Icon,
  label,
  active,
  emphasis = false,
  dot = false,
}: {
  href: string;
  icon: typeof Search;
  label: string;
  active: boolean;
  /** Repos teinté (au lieu de gris) : réservé à Mon cabinet, sinon il se perd en pied de rail. */
  emphasis?: boolean;
  /** Pastille « à configurer » (cabinet encore vide). */
  dot?: boolean;
}) {
  return (
    <Link
      href={href}
      title={label}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      className={`relative flex items-center justify-center w-11 h-11 rounded-lg transition-colors group ${
        active
          ? "bg-brown text-paper"
          : emphasis
            ? "bg-accent-soft text-accent-ink hover:bg-brown hover:text-paper"
            : "text-muted hover:bg-accent-soft hover:text-accent-ink"
      }`}
    >
      <Icon size={18} strokeWidth={active || emphasis ? 2 : 1.7} />
      {dot && !active && (
        <span
          aria-hidden
          className="absolute top-1 right-1 w-2 h-2 rounded-full bg-brown ring-2 ring-paper"
        />
      )}
      {/* Tooltip */}
      <span className="pointer-events-none absolute left-[52px] top-1/2 -translate-y-1/2 bg-ink text-paper text-label font-medium px-2 py-1 rounded-md whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity z-50">
        {label}
      </span>
    </Link>
  );
}

// Onglet de la barre du bas (mobile) : icône + libellé court, occupe une part
// égale de la largeur, cible tactile pleine hauteur (≥44px).
function BottomItem({
  href,
  icon: Icon,
  label,
  short,
  active,
  dot = false,
}: {
  href: string;
  icon: typeof Search;
  label: string;
  /** Libellé raccourci pour la case étroite ; l'aria-label garde le libellé plein. */
  short?: string;
  active: boolean;
  dot?: boolean;
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      className={`relative flex-1 flex flex-col items-center justify-center gap-0.5 min-w-0 transition-colors ${
        active ? "text-brown" : "text-muted"
      }`}
    >
      <span className="relative">
        <Icon size={21} strokeWidth={active ? 2 : 1.7} />
        {dot && !active && (
          <span
            aria-hidden
            className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-brown ring-2 ring-paper"
          />
        )}
      </span>
      {/* Sous 360px, six onglets ne laissent pas la place d'un mot entier : on
          garde l'icône seule, comme le rail desktop, plutôt qu'un libellé coupé
          en plein mot. L'aria-label du lien porte toujours le nom complet. */}
      <span className="text-caption leading-none max-w-full truncate px-0.5 max-xs:hidden">
        {short ?? label}
      </span>
    </Link>
  );
}

/**
 * Où chaque onglet renvoie. Un onglet dont on a déjà vu le résultat renvoie sur
 * CE résultat, pas sur ses réglages : c'est là qu'on en était.
 *
 * Le rail est monté au layout de l'application — il n'est jamais démonté, donc
 * il voit passer toute la navigation, et c'est lui qui la note. Il écoute aussi
 * la table rase : un prompt efface la clé, mais pas ce que ce composant tient
 * en mémoire (cf. `EVT_RESET_TRAVAIL` dans lib/dossier).
 *
 * Mémoire vide au premier rendu, remplie par l'effet : le stockage de session
 * n'est pas lisible au rendu serveur, et un `href` deviné à l'hydratation
 * casserait la correspondance serveur/client.
 */
function useDerniersEcrans(pathname: string): (href: string) => string {
  const [ecrans, setEcrans] = useState<DerniersEcrans>({});

  useEffect(() => {
    setEcrans(noterEcran(pathname));
  }, [pathname]);

  useEffect(() => {
    const relire = () => setEcrans(lireDerniersEcrans());
    window.addEventListener(EVT_RESET_TRAVAIL, relire);
    return () => window.removeEventListener(EVT_RESET_TRAVAIL, relire);
  }, []);

  return (href: string) => ecrans[href] ?? href;
}

export function Rail() {
  const pathname = usePathname();
  // L'onglet ACTIF se juge toujours sur sa racine : le lien peut pointer sur le
  // résultat, l'onglet reste le même.
  const isActive = (href: string) =>
    pathname === href || pathname.startsWith(`${href}/`);
  const lien = useDerniersEcrans(pathname);

  const { logo: clientLogo } = useBrand();

  return (
    <>
      {/* Rail latéral — desktop uniquement (md+). En mobile, la nav passe en
          barre d'onglets en bas (voir la nav ci-dessous). */}
      <aside className="hidden md:flex fixed top-0 left-0 bottom-0 z-50 w-[60px] flex-col items-center py-3 border-r border-line bg-paper">
        {/* Logo top — logo du cabinet s'il est personnalisé, sinon le mark Charlie */}
        {/* `tap-32` : le mark fait 26px, le seul élément du rail sous le plancher
            de la charte (§6) — les six onglets en dessous font 44px nativement.
            C'est pourtant le raccourci qui ramène au début. Le pseudo-élément
            élargit la seule zone cliquable, le logo ne bouge pas d'un pixel. */}
        <Link href="/recherche" className="tap-32 mb-4 mt-0.5 flex items-center justify-center">
          {clientLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={clientLogo}
              alt="Logo du cabinet"
              className="h-7 w-7 object-contain"
            />
          ) : (
            <Logo size={26} />
          )}
        </Link>

        {/* Onglets de travail */}
        <nav className="flex flex-col gap-1 flex-1">
          {NAV.map((item) => (
            <RailItem key={item.href} {...item} href={lien(item.href)} active={isActive(item.href)} />
          ))}
        </nav>

        <RailItem {...REGLAGES} active={isActive(REGLAGES.href)} />
      </aside>

      {/* Barre d'onglets — mobile uniquement (<md). Fixe en bas, accessible au
          pouce. Réglages y devient un onglet comme les autres, en dernier (au
          lieu du pied de rail). */}
      <nav
        aria-label="Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-50 h-14 flex items-stretch border-t border-line bg-paper pb-[env(safe-area-inset-bottom)]"
      >
        {NAV.map((item) => (
          <BottomItem key={item.href} {...item} href={lien(item.href)} active={isActive(item.href)} />
        ))}
        <BottomItem {...REGLAGES} active={isActive(REGLAGES.href)} />
      </nav>
    </>
  );
}
