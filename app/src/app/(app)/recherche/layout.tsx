import { RechercheProvider } from "@/components/screener/RechercheContext";

// Ce que l'écran de réglages a saisi est monté au niveau de l'onglet, comme
// pour Frais et Portefeuille. App Router conserve le layout lors de la
// navigation entre /recherche et /recherche/resultat : la phrase écrite et les
// filtres posés survivent à l'aller-retour, au lieu de repartir à vide.
export default function RechercheLayout({ children }: { children: React.ReactNode }) {
  return <RechercheProvider>{children}</RechercheProvider>;
}
