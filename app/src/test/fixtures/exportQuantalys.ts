// Export Quantalys « CSV Complet » FICTIF, dans le format exact du vrai (docs/formats/quantalys-csv-complet.md) :
// UTF-16 LE sans BOM, `;`, CRLF, virgule décimale, `N/A`, ligne vide finale. Aucune donnée réelle.
import { fakeIsin } from "./fakeFunds";

export const ENTETES_QUANTALYS: readonly string[] = [
  "Type de produit",
  "Nom du fonds",
  "Code ISIN",
  "Devise",
  "Société de gestion",
  "Catégorie Quantalys",
  "Catégorie AMF",
  "Notation Quantalys",
  "Score Quantalys",
  "SRI",
  "PEA",
  "PEA PME",
  "VL",
  "Perf. Veille",
  "Perf 4 semaines",
  "Perf 3 mois",
  "Perf 6 mois",
  "Perf YTD",
  "Perf cumulée glissante 1 an",
  "Perf cumulée glissante 3 ans",
  "Perf cumulée glissante 5 ans",
  "Perf cumulée glissante 8 ans",
  "Date calcul perf glissante",
  "Indice de référence",
  "Article SFDR",
  "Labels",
  "Noms des Labels",
  "ESG",
  "Thématique ESG",
  "ESG Environnement",
  "ESG Gouvernance",
  "ESG Sociaux",
  "ESG Intensité",
  "Perf 1 mois fin de mois",
  "Classement fin de mois 1 mois",
  "Nombre de fonds 1 mois",
  "Perf 3 mois fin de mois",
  "Classement fin de mois 3 mois",
  "Nombre de fonds 3 mois",
  "Risque 3 mois fin de mois",
  "Perf 6 mois fin de mois",
  "Classement fin de mois 6 mois",
  "Nombre de fonds 6 mois",
  "Risque 6 mois fin de mois",
  "Perf YTD fin de mois",
  "Classement fin de mois YTD",
  "Nombre de fonds YTD",
  "Risque YTD fin de mois",
  "Perf annualisée 1 an fin de mois",
  "Classement fin de mois 1 an",
  "Nombre de fonds 1 an",
  "Risque 1 an fin de mois",
  "Sharpe 1 an fin de mois",
  "Info 1 an fin de mois",
  "Sortino 1 an fin de mois",
  "Perte max 1 an fin de mois",
  "Alpha 1 an fin de mois",
  "Beta 1 an fin de mois",
  "Beta haussier 1 an fin de mois",
  "Beta baissier 1 an fin de mois",
  "Skewness 1 an fin de mois",
  "Kurtosis 1 an fin de mois",
  "Upside capture ratio 1 an fin de mois",
  "Downside capture ratio 1 an fin de mois",
  "Perf annualisée 3 ans fin de mois",
  "Classement fin de mois 3 ans",
  "Nombre de fonds 3 ans",
  "Risque 3 ans fin de mois",
  "Sharpe 3 ans fin de mois",
  "Info 3 ans fin de mois",
  "Sortino 3 ans fin de mois",
  "Perte max 3 ans fin de mois",
  "Alpha 3 ans fin de mois",
  "Beta 3 ans fin de mois",
  "Beta haussier 3 ans fin de mois",
  "Beta baissier 3 ans fin de mois",
  "Skewness 3 ans fin de mois",
  "Kurtosis 3 ans fin de mois",
  "Upside capture ratio 3 ans fin de mois",
  "Downside capture ratio 3 ans fin de mois",
  "Perf annualisée 5 ans fin de mois",
  "Classement fin de mois 5 ans",
  "Nombre de fonds 5 ans",
  "Risque 5 ans fin de mois",
  "Sharpe 5 ans fin de mois",
  "Info 5 ans fin de mois",
  "Sortino 5 ans fin de mois",
  "Perte max 5 ans fin de mois",
  "Alpha 5 ans fin de mois",
  "Beta 5 ans fin de mois",
  "Beta haussier 5 ans fin de mois",
  "Beta baissier 5 ans fin de mois",
  "Skewness 5 ans fin de mois",
  "Kurtosis 5 ans fin de mois",
  "Upside capture ratio 5 ans fin de mois",
  "Downside capture ratio 5 ans fin de mois",
  "Perf annualisée 8 ans fin de mois",
  "Classement fin de mois 8 ans",
  "Nombre de fonds 8 ans",
  "Risque 8 ans fin de mois",
  "Sharpe 8 ans fin de mois",
  "Info 8 ans fin de mois",
  "Sortino 8 ans fin de mois",
  "Perte max 8 ans fin de mois",
  "Alpha 8 ans fin de mois",
  "Beta 8 ans fin de mois",
  "Beta haussier 8 ans fin de mois",
  "Beta baissier 8 ans fin de mois",
  "Skewness 8 ans fin de mois",
  "Kurtosis 8 ans fin de mois",
  "Upside capture ratio 8 ans fin de mois",
  "Downside capture ratio 8 ans fin de mois",
  "Perf annualisée 10 ans fin de mois",
  "Classement fin de mois 10 ans",
  "Nombre de fonds 10 ans",
  "Risque 10 ans fin de mois",
  "Sharpe 10 ans fin de mois",
  "Info 10 ans fin de mois",
  "Sortino 10 ans fin de mois",
  "Perte max 10 ans fin de mois",
  "Alpha 10 ans fin de mois",
  "Beta 10 ans fin de mois",
  "Beta haussier 10 ans fin de mois",
  "Beta baissier 10 ans fin de mois",
  "Skewness 10 ans fin de mois",
  "Kurtosis 10 ans fin de mois",
  "Upside capture ratio 10 ans fin de mois",
  "Downside capture ratio 10 ans fin de mois",
  "Date de calcul fin de mois",
  "Perf calendaire 1999",
  "Perf calendaire 2000",
  "Perf calendaire 2001",
  "Perf calendaire 2002",
  "Perf calendaire 2003",
  "Perf calendaire 2004",
  "Perf calendaire 2005",
  "Perf calendaire 2006",
  "Perf calendaire 2007",
  "Perf calendaire 2008",
  "Perf calendaire 2009",
  "Perf calendaire 2010",
  "Perf calendaire 2011",
  "Perf calendaire 2012",
  "Perf calendaire 2013",
  "Perf calendaire 2014",
  "Perf calendaire 2015",
  "Perf calendaire 2016",
  "Perf calendaire 2017",
  "Perf calendaire 2018",
  "Perf calendaire 2019",
  "Perf calendaire 2020",
  "Perf calendaire 2021",
  "Perf calendaire 2022",
  "Perf calendaire 2023",
  "Perf calendaire 2024",
  "Perf calendaire 2025",
  "Minimum d'investissement",
  "Fréquence de valorisation",
  "Actif (€)",
  "Actif compartiment (€)",
  "Nombre de parts",
  "Frais PRIIPS",
  "Frais de gestion PRIIPS",
  "Frais gestion",
  "Frais souscription",
  "Frais rachat",
  "Bench de la catégorie Quantalys",
  "Perf 1A du bench de la catégorie Quantalys",
  "Perf 3A du bench de la catégorie Quantalys",
  "Perf 5A du bench de la catégorie Quantalys",
  "Prix d'achat",
];

const SOCIETES = ["Gestion Fictive SA", "Amundi Test", "Capital Exemple"];
const CATEGORIES = ["Act. Etats-Unis Ptes/Moy Cap", "Oblig. Euro Gouv.", "Monétaire Euro", "Diversifié Prudent", "Act. Zone Euro Gdes Cap"];
const TYPES = ["Fonds", "Fonds", "ETF", "Fonds", "Fonds"];

const virgule = (x: number, d = 4) => x.toFixed(d).replace(".", ",");

/** Valeur plausible et fictive d'une colonne, ligne `i` (0 = fonds de référence des tests). */
function cellule(entete: string, i: number): string {
  const f = (i % 7) / 100; // 0 à 0,06
  switch (entete) {
    case "Type de produit": return TYPES[i % TYPES.length];
    case "Nom du fonds": return `Fonds Fictif ${i + 1}`;
    case "Code ISIN": return fakeIsin(i % 2 ? "LU" : "FR", 700000 + i);
    case "Devise": return "EUR";
    case "Société de gestion": return SOCIETES[i % SOCIETES.length];
    case "Catégorie Quantalys": return CATEGORIES[i % CATEGORIES.length];
    case "SRI": return String(1 + (i % 7));
    case "PEA": return i % 2 ? "Non" : "Oui";
    case "PEA PME": return "Non";
    case "Article SFDR": return i % 3 === 0 ? "Article 8" : "N/A";
    case "Noms des Labels": return i % 4 === 0 ? "Label ISR" : "N/A";
    case "Indice de référence": return i % 5 === 0 ? "N/A" : "Indice Fictif Net Return";
    case "Perf cumulée glissante 1 an": return i === 0 ? "0,1853" : virgule(0.05 + f);
    case "Perf cumulée glissante 3 ans": return virgule(0.2 + f);
    case "Perf cumulée glissante 5 ans": return i % 3 === 1 ? "N/A" : virgule(0.4 + f);
    case "Risque 1 an fin de mois": return virgule(0.08 + f);
    case "Risque 3 ans fin de mois": return virgule(0.1 + f);
    case "Sharpe 1 an fin de mois": return virgule(0.5 + f, 2);
    case "Sharpe 3 ans fin de mois": return virgule(0.3 + f, 2);
    case "Perte max 1 an fin de mois": return virgule(0.1 + f);
    case "Perte max 3 ans fin de mois": return i === 0 ? "0,2249" : virgule(0.15 + f);
    case "Date de calcul fin de mois": return "2026-10-30";
    case "Date calcul perf glissante": return "2026-10-30";
    case "Minimum d'investissement": return i % 2 ? "N/A" : "500";
    case "Actif (€)": return virgule(1e6 + i * 12345, 2);
    case "Frais PRIIPS": return i === 0 ? "0,0216" : virgule(0.01 + f / 10);
    case "Frais souscription": return virgule(0.02);
    case "Frais rachat": return "0,0000";
    default: return i % 3 === 2 ? "N/A" : virgule(0.01 * (i + 1) + f);
  }
}

/** Fichier d'export fictif de `n` fonds, en octets (UTF-16 LE sans BOM). */
export function exportQuantalysFictif(n: number): Uint8Array {
  const lignes = [ENTETES_QUANTALYS.join(";")];
  for (let i = 0; i < n; i++) lignes.push(ENTETES_QUANTALYS.map((e) => cellule(e, i)).join(";"));
  const texte = lignes.join("\r\n") + "\r\n\r\n";
  return new Uint8Array(Buffer.from(texte, "utf16le"));
}
