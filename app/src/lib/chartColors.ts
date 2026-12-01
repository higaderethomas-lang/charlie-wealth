// Palette dataviz partagée (Recharts) sur le fond papier, cohérente avec le thème.
// Recharts exige des littéraux de couleur (pas de classes Tailwind) : on les
// centralise ici pour éviter les valeurs en dur dispersées dans les composants.

export const CHART_GRID = "#E5E5E5";            // lignes de grille
export const CHART_AXIS = "#9AA0A6";            // graduations chiffrées d'un axe
// Libellé de catégorie porté par un axe (nom de fonds, de secteur, de zone) :
// c'est du contenu, pas de la graduation, donc plus sombre que CHART_AXIS.
export const CHART_AXIS_LABEL = "#606672";
// Surbrillance de la barre survolée. Même valeur partout : deux graphiques la
// posaient à 0,03 et 0,04 dans deux notations différentes.
export const CHART_CURSOR_FILL = "oklch(0 0 0 / 0.04)";
export const CHART_TOOLTIP_BORDER = "#D4D4D4";  // bordure de l'infobulle
export const CHART_BENCHMARK = "#878A90";       // indice de référence (gris tireté)
export const CHART_PORTFOLIO = "#15715A";       // courbe du portefeuille (vert accent)

// Séries par support : ordre FIXE, jamais recyclé — au-delà de 8 supports, les
// suivants ne sont pas tracés (ils restent dans le tableau). L'identité ne repose
// pas que sur la couleur : légende + tableau.
export const CHART_SERIES = [
  "#2a78d6", "#1baf7a", "#eda100", "#008300",
  "#4a3aa7", "#e34948", "#e87ba4", "#eb6834",
];

// Fonds comparés : teintes sourdes, distinctes du portefeuille et de l'indice.
export const CHART_COMPARE = ["#5B7A8C", "#6E8B5E", "#8C6D9C"];

// Séries « par fonds » de la comparaison de fonds et du look-through (courbes NAV
// comparées + barres géo/secteur) : 4 teintes distinctes. Source unique partagée.
// La 1re est le vert de marque ; l'ancien vert moyen (#2d7d5a) a cédé sa place
// au rouille, désormais purement catégoriel, pour ne pas doublonner l'accent.
export const CHART_FUND_SERIES = ["#15715a", "#9F4325", "#b97c2a", "#3d5a8a"];

// Ventilation d'un portefeuille par zone ou par secteur (camemberts d'exposition
// du portefeuille construit et analysé). Variante des séries du deck, chroma
// relevé pour l'écran : lisibilité et écarts daltonisme validés sur fond papier.
// Ne PAS confondre avec CLASS_COLORS : ces deux jeux cohabitent sur la même page
// résultat, l'un dit une classe d'actifs, l'autre une zone. Vivent ici pour
// qu'on voie du même coup d'œil que leurs bleus sont voisins.
// Mêmes cinq familles de teinte qu'avant la migration verte (écarts daltonisme
// déjà validés) : le vert de marque prend la première place, le rouille recule
// en simple catégorie.
export const CHART_EXPOSURE_SERIES = ["#15715a", "#2E6E9E", "#A2791F", "#9F4325", "#6B4E8C"] as const;
// « Autres » : un reliquat, pas une catégorie, d'où le gris neutre.
export const CHART_EXPOSURE_OTHER = "#84868C";

// Composition d'un fonds (donut des lignes détenues, fiche fonds) : dix teintes
// sourdes, assez distinctes pour dix tranches ; la première est le vert de marque.
export const CHART_HOLDINGS_SERIES = [
  "#15715a", "#6B9E9F", "#C4956A", "#7A8E6B", "#9E7A8B",
  "#5A7A8B", "#B8956A", "#6B7A5A", "#8B6B6B", "#6B8B7A",
];

// Couleur par classe d'actifs (donut d'allocation, barres de répartition,
// pastilles du tableau). Tons sourds de la charte, un par classe — source unique
// partagée entre le bandeau de synthèse et la répartition détaillée.
// Les actions (classe dominante) prennent le vert de marque ; l'immobilier
// porte la brique (sémantiquement juste), qui n'est pas une couleur de marque.
export const CLASS_COLORS: Record<string, string> = {
  actions: "#15715A",
  obligations: "#9A7B33",
  monetaire: "#7C7F85",
  diversifie: "#404040",
  immobilier: "#8F4A31",
  alternatif: "#5B7A8C",
  crypto: "#6B4E9A",
  fonds_euros: "#2E6B8F",
};
export const CLASS_COLOR_FALLBACK = "#404040";
