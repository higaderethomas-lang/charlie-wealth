// Fonds de démonstration : pour voir l'outil fonctionner avant d'avoir déposé ses
// propres fonds. Tous FICTIFS (noms « Démo … », ISIN inventés à clé valide), écrits
// par le même circuit qu'un export Quantalys : lecture des colonnes, classement des
// catégories, écriture. On les reconnaît ensuite à `data_source = 'demo'`.
import type { PGlite } from "@electric-sql/pglite";
import { refreshDerived } from "@/lib/db/engine";
import { convertir } from "@/lib/depot/conversion";
import { deriverChamps } from "@/lib/depot/categories";
import { ecrireFonds } from "@/lib/depot/ecriture";
import { correspondanceQuantalys } from "@/lib/depot/quantalys";
import type { Tableau } from "@/lib/depot/lecture";

export const SOURCE_DEMO = "demo";
export const NOM_FICHIER_DEMO = "Fonds de démonstration";

/** Profil type d'une catégorie : performances annualisées, volatilité, frais, SRI. */
type Gabarit = {
  categorie: string;
  libelle: string;
  perf: number; // performance annualisée moyenne, en fraction
  vol: number; // volatilité annualisée, en fraction
  frais: number; // frais courants, en fraction
  sri: number;
  type?: string;
  pea?: boolean;
};

const GABARITS: Gabarit[] = [
  { categorie: "Monétaire Euro", libelle: "Trésorerie", perf: 0.031, vol: 0.003, frais: 0.0015, sri: 1 },
  { categorie: "Oblig. Euro Gouv.", libelle: "Obligations États Euro", perf: 0.012, vol: 0.045, frais: 0.005, sri: 2 },
  { categorie: "Oblig. Euro Crédit", libelle: "Crédit Euro", perf: 0.025, vol: 0.04, frais: 0.006, sri: 2 },
  { categorie: "Oblig. Euro Haut Rendement", libelle: "Haut Rendement Euro", perf: 0.045, vol: 0.06, frais: 0.009, sri: 3 },
  { categorie: "Diversifié Prudent", libelle: "Patrimoine Prudent", perf: 0.028, vol: 0.05, frais: 0.012, sri: 3 },
  { categorie: "Diversifié Equilibré", libelle: "Patrimoine Équilibre", perf: 0.045, vol: 0.08, frais: 0.015, sri: 4 },
  { categorie: "Diversifié Flexible", libelle: "Allocation Flexible", perf: 0.05, vol: 0.1, frais: 0.017, sri: 4 },
  { categorie: "Act. Zone Euro Gdes Cap", libelle: "Actions Zone Euro", perf: 0.075, vol: 0.16, frais: 0.016, sri: 4, pea: true },
  { categorie: "Act. Europe Gdes Cap", libelle: "Actions Europe", perf: 0.07, vol: 0.15, frais: 0.015, sri: 4, pea: true },
  { categorie: "Act. France Ptes/Moy Cap", libelle: "Small Caps France", perf: 0.06, vol: 0.19, frais: 0.019, sri: 5, pea: true },
  { categorie: "Act. Etats-Unis Gdes Cap", libelle: "Actions États-Unis", perf: 0.11, vol: 0.17, frais: 0.012, sri: 4 },
  { categorie: "Act. Internationales Gdes Cap", libelle: "Actions Monde", perf: 0.095, vol: 0.15, frais: 0.013, sri: 4 },
  { categorie: "Act. Marchés Emergents", libelle: "Actions Émergentes", perf: 0.05, vol: 0.18, frais: 0.018, sri: 5 },
  { categorie: "Act. Japon", libelle: "Actions Japon", perf: 0.065, vol: 0.16, frais: 0.015, sri: 4 },
  { categorie: "Act. Secteur Technologie", libelle: "Technologie Monde", perf: 0.13, vol: 0.24, frais: 0.019, sri: 5 },
  { categorie: "Immobilier Euro", libelle: "Immobilier Coté Europe", perf: 0.035, vol: 0.14, frais: 0.014, sri: 4 },
];

const SOCIETES = ["Démo Gestion", "Démo Asset Management", "Démo Partenaires"];

/** Variante par fonds : deux fonds d'une même catégorie ne sont pas identiques. */
const VARIANTES = [
  { suffixe: "", perf: 0, vol: 0, frais: 0, type: "Fonds" },
  { suffixe: " ISR", perf: -0.004, vol: 0.005, frais: 0.002, type: "Fonds" },
  { suffixe: " Indiciel", perf: 0.003, vol: 0, frais: -0.008, type: "ETF" },
];

/** Clé de contrôle ISIN (Luhn sur les chiffres, lettres converties en nombres). */
export function cleIsin(corps: string): number {
  const chiffres = corps
    .toUpperCase()
    .split("")
    .map((c) => (/[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c))
    .join("");
  let somme = 0;
  for (let i = 0; i < chiffres.length; i++) {
    let d = Number(chiffres[chiffres.length - 1 - i]);
    if (i % 2 === 0) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    somme += d;
  }
  return (10 - (somme % 10)) % 10;
}

/** ISIN fictif : préfixe FR, série 99900xxxx réservée à la démonstration. */
export function isinDemo(n: number): string {
  const corps = `FR99900${String(n).padStart(4, "0")}`;
  return `${corps}${cleIsin(corps)}`;
}

const ENTETES = [
  "Type de produit",
  "Nom du fonds",
  "Code ISIN",
  "Devise",
  "Société de gestion",
  "Catégorie Quantalys",
  "SRI",
  "PEA",
  "Article SFDR",
  "Noms des Labels",
  "Actif (€)",
  "Perf cumulée glissante 1 an",
  "Perf cumulée glissante 3 ans",
  "Perf cumulée glissante 5 ans",
  "Risque 1 an fin de mois",
  "Risque 3 ans fin de mois",
  "Sharpe 1 an fin de mois",
  "Sharpe 3 ans fin de mois",
  "Perte max 1 an fin de mois",
  "Perte max 3 ans fin de mois",
  "Frais PRIIPS",
  "Frais souscription",
  "Frais rachat",
  "Date de calcul fin de mois",
];

const virgule = (x: number, d = 4) => x.toFixed(d).replace(".", ",");
const cumul = (annuel: number, ans: number) => (1 + annuel) ** ans - 1;

/** Le tableau de démonstration, au format d'un export Quantalys. `aujourdhui` : date des données. */
export function tableauDemo(aujourdhui = new Date()): Tableau {
  const date = aujourdhui.toISOString().slice(0, 10);
  const lignes: string[][] = [];
  let n = 0;
  GABARITS.forEach((g, gi) => {
    VARIANTES.forEach((v, vi) => {
      n += 1;
      const perf = g.perf + v.perf + ((gi + vi) % 3) * 0.003;
      const vol = Math.max(0.002, g.vol + v.vol);
      const frais = Math.max(0.0007, g.frais + v.frais);
      const isr = v.suffixe === " ISR";
      const valeurs: Record<string, string> = {
        "Type de produit": v.type,
        "Nom du fonds": `Démo ${g.libelle}${v.suffixe}`,
        "Code ISIN": isinDemo(n),
        Devise: "EUR",
        "Société de gestion": SOCIETES[(gi + vi) % SOCIETES.length],
        "Catégorie Quantalys": g.categorie,
        SRI: String(g.sri),
        PEA: g.pea ? "Oui" : "Non",
        "Article SFDR": isr ? "Article 8" : "Article 6",
        "Noms des Labels": isr ? "Label ISR" : "N/A",
        "Actif (€)": virgule(150_000_000 + n * 23_000_000, 2),
        "Perf cumulée glissante 1 an": virgule(perf + (n % 2 ? 0.01 : -0.01)),
        "Perf cumulée glissante 3 ans": virgule(cumul(perf, 3)),
        "Perf cumulée glissante 5 ans": virgule(cumul(perf, 5)),
        "Risque 1 an fin de mois": virgule(vol * 1.05),
        "Risque 3 ans fin de mois": virgule(vol),
        "Sharpe 1 an fin de mois": virgule((perf - 0.03) / vol, 2),
        "Sharpe 3 ans fin de mois": virgule((perf - 0.02) / vol, 2),
        "Perte max 1 an fin de mois": virgule(Math.min(0.6, vol * 1.2)),
        "Perte max 3 ans fin de mois": virgule(Math.min(0.7, vol * 1.6)),
        "Frais PRIIPS": virgule(frais),
        "Frais souscription": virgule(v.type === "ETF" ? 0 : 0.02),
        "Frais rachat": "0,0000",
        "Date de calcul fin de mois": date,
      };
      lignes.push(ENTETES.map((e) => valeurs[e]));
    });
  });
  return { entetes: [...ENTETES], lignes };
}

/** Écrit les fonds de démonstration (ou les met à jour). Rend le nombre de fonds écrits. */
export async function chargerDemo(pg: PGlite): Promise<number> {
  const t = tableauDemo();
  const { fonds, dateDonnees } = convertir(t, correspondanceQuantalys(t.entetes));
  // La démonstration n'est pas un dépôt : le dernier dépôt du CGP (et l'âge de
  // ses données) reste celui qu'il a fait.
  const { ajoutes, misAJour } = await ecrireFonds(
    pg,
    deriverChamps(fonds),
    { source: SOURCE_DEMO, nomFichier: NOM_FICHIER_DEMO, dateDonnees },
    { noterDepot: false },
  );
  return ajoutes + misAJour;
}

export async function nombreFondsDemo(pg: PGlite): Promise<number> {
  const { rows } = await pg.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM investissement_funds WHERE data_source = $1",
    [SOURCE_DEMO],
  );
  return rows[0].n;
}

/** Retire les seuls fonds de démonstration ; ceux du CGP restent. */
export async function retirerDemo(pg: PGlite): Promise<number> {
  const res = await pg.query("DELETE FROM investissement_funds WHERE data_source = $1", [SOURCE_DEMO]);
  await refreshDerived(pg);
  return res.affectedRows ?? 0;
}
