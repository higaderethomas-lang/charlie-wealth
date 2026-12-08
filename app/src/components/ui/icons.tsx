// Custom SVG icons + re-exports from lucide-react
// On ne réexporte que ce qui est RÉELLEMENT employé. Cinq icônes traînaient ici sans
// aucun usage (FileText, LayoutGrid, Target, Clock, FileSearch), reliquats d'écrans
// refondus depuis. Une porte ouverte sur une bibliothèque entière finit par laisser
// entrer n'importe quel pictogramme : la liste EST le garde-fou de l'inventaire.
export {
  Search, Download, Upload, X, Plus, RefreshCw,
  SlidersHorizontal, Check, ChevronRight, ChevronDown, ArrowLeft,
  ArrowRight, ArrowDown, ArrowUp, AlertTriangle,
  ArrowUpDown, TrendingUp, Shield, Loader2, Wallet, UserCircle, Calculator,
  RotateCcw, Sigma, HelpCircle, Settings, FolderOpen
} from "lucide-react";

// Logo Charlie. `charlie-mark.png` est le même dessin réduit à 96 px (4 Ko) :
// l'original de 539 px (101 Ko) était téléchargé sur chaque première page pour
// s'afficher en 24-28 px. L'original reste la source de l'image d'aperçu de
// lien, des PowerPoint et des PDF, qui l'impriment en grand.
export function Logo({ size = 28 }: { size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return (
    <img
      src="/charlie-mark.png"
      alt="Charlie"
      width={size}
      height={size}
      style={{ width: size, height: size, objectFit: "contain", display: "block" }}
    />
  );
}

