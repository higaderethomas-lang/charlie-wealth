"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { HelpCircle, ChevronRight } from "@/components/ui/icons";
import { useBrand } from "@/components/BrandProvider";
import { RappelBase } from "@/components/chrome/RappelBase";


function breadcrumb(pathname: string): { label: string; href: string }[] {
  if (pathname.startsWith("/fonds/")) {
    return [
      { label: "Recherche", href: "/recherche/resultat" },
      { label: "Fiche fonds", href: pathname },
    ];
  }
  return [];
}

// Le titre de chaque onglet vit dans la Topbar (à la place du wordmark), plus
// dans le contenu de la page. Seule la fiche fonds garde le wordmark « Charlie ».
const TAB_TITLES: { prefix: string; title: string }[] = [
  { prefix: "/recherche", title: "Recherche" },
  { prefix: "/contrats", title: "Gamme produit" },
  { prefix: "/portefeuille", title: "Portefeuille" },
  { prefix: "/reglages", title: "Réglages" },
  { prefix: "/dossiers", title: "Dossiers" },
  { prefix: "/analyse", title: "Analyse de l'existant" },
];

function pageTitle(pathname: string): string {
  const hit = TAB_TITLES.find(
    (t) => pathname === t.prefix || pathname.startsWith(t.prefix + "/"),
  );
  return hit ? hit.title : "Charlie";
}

interface TopbarProps {
  onGuideToggle: () => void;
  guideOpen: boolean;
}

export function Topbar({ onGuideToggle, guideOpen }: TopbarProps) {
  const pathname = usePathname();
  const crumbs = breadcrumb(pathname);
  const title = pageTitle(pathname);
  const isBrand = title === "Charlie";
  const TitleTag = "h1";
  // Marque du cabinet (si le CGP a personnalisé le screener avec l'URL de son site).
  const { logo: clientLogo, name: clientName } = useBrand();

  return (
    <header className="fixed top-0 left-0 right-0 z-40 h-14 flex items-center gap-4 px-5 border-b border-line bg-paper md:ml-[60px]">
      {/* Marque : logo et/ou nom du cabinet s'il est personnalisé, sinon le
         wordmark « Charlie ». Cliquable, ramène à l'accueil, et coexiste avec le
         titre de la page courante.

         Pas de `leading-none` sur ces titres : `text-title` déclare sa hauteur
         de ligne (1,3), l'écraser à 1 rendait la boîte plus courte que le texte.
         Deux d'entre eux sont en `truncate`, donc en `overflow:hidden` : la
         queue d'un « g » ou d'un « p » d'un nom de cabinet s'y coupait. La barre
         centre à la verticale, le titre ne bouge pas d'un pixel. */}
      {clientLogo || clientName ? (
        <div className="flex items-center gap-3 shrink-0 min-w-0">
          <Link href="/recherche" className="flex items-center gap-2 shrink-0 min-w-0">
            {clientLogo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={clientLogo}
                alt="Logo du cabinet"
                className="h-7 w-auto max-w-[160px] object-contain"
              />
            )}
            {/* Le nom fait office de marque quand la page est « brand » (accueil,
               fiche) ; sur les pages à titre, le titre prend le relais. */}
            {isBrand && clientName && (
              <span className="text-ink text-title truncate">
                {clientName}
              </span>
            )}
          </Link>
          {!isBrand && (
            <TitleTag className="text-ink text-title shrink-0 truncate">
              {title}
            </TitleTag>
          )}
        </div>
      ) : isBrand ? (
        <Link href="/recherche" className="tap-32 flex items-center gap-1.5 shrink-0">
          <span className="text-ink text-title">
            Charlie
          </span>
        </Link>
      ) : (
        <TitleTag className="text-ink text-title shrink-0">
          {title}
        </TitleTag>
      )}

      {/* Breadcrumb — masqué sous md : sur mobile il déborde et fait doublon
         avec le lien de retour que la page porte déjà en tête (« Tous les
         résultats » sur une fiche fonds, « Tous les partenaires » sur un
         contrat). */}
      {crumbs.length > 0 && (
        <nav className="hidden md:flex items-center gap-1 text-muted" aria-label="breadcrumb">
          <ChevronRight size={12} strokeWidth={1.8} />
          {crumbs.map((c, i) => (
            <span key={c.href} className="flex items-center gap-1">
              {i > 0 && <ChevronRight size={12} strokeWidth={1.8} />}
              <Link
                href={c.href}
                className="tap-32 text-meta font-medium text-muted hover:text-ink-2 transition-colors"
              >
                {c.label}
              </Link>
            </span>
          ))}
        </nav>
      )}

      <div className="flex-1" />

      <RappelBase />

      {/* Déclencheur du guide — icône d'aide conventionnelle. Explique la page courante. */}
      <button
        onClick={onGuideToggle}
        title="Comprendre cette page"
        className={`w-9 h-9 flex items-center justify-center rounded-lg border transition-colors cursor-pointer ${
          guideOpen
            ? "border-accent/30 bg-paper-2 text-accent-ink"
            : "border-line bg-paper text-muted hover:bg-paper-2 hover:text-ink-2"
        }`}
        aria-label="Comprendre cette page"
      >
        <HelpCircle size={18} strokeWidth={1.8} />
      </button>
    </header>
  );
}
