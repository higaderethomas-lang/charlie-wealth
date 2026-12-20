// Lecture d'un fichier déposé (CSV ou Excel) : octets + nom -> en-têtes + lignes en texte brut.
// Aucune interprétation ici : le mapping des colonnes et les unités sont l'affaire des étapes suivantes.
import * as XLSX from "xlsx";

export type Tableau = { entetes: string[]; lignes: string[][] };

export type CodeErreurDepot = "format_illisible" | "trop_volumineux" | "vide";

const MESSAGES: Record<CodeErreurDepot, string> = {
  format_illisible: "Ce fichier ne se lit pas. Déposez un CSV ou un fichier Excel.",
  trop_volumineux: "Ce fichier est trop volumineux (30 Mo et 50 000 lignes au plus).",
  vide: "Ce fichier ne contient aucune ligne de fonds.",
};

export class ErreurDepot extends Error {
  readonly code: CodeErreurDepot;
  constructor(code: CodeErreurDepot) {
    super(MESSAGES[code]);
    this.name = "ErreurDepot";
    this.code = code;
  }
}

export const TAILLE_MAX_OCTETS = 30 * 1024 * 1024;
export const LIGNES_MAX = 50_000;

function decoder(label: string): TextDecoder {
  return new TextDecoder(label);
}

// BOM d'abord ; sans BOM, des octets nuls en position impaire (UTF-16 LE) ou paire (BE) trahissent l'UTF-16.
function decoderTexte(octets: Uint8Array): string {
  if (octets[0] === 0xef && octets[1] === 0xbb && octets[2] === 0xbf) return decoder("utf-8").decode(octets.subarray(3));
  if (octets[0] === 0xff && octets[1] === 0xfe) return decoder("utf-16le").decode(octets.subarray(2));
  if (octets[0] === 0xfe && octets[1] === 0xff) return decoder("utf-16be").decode(octets.subarray(2));
  const n = Math.min(octets.length, 2000);
  let impairs = 0;
  let nulsImpairs = 0;
  let pairs = 0;
  let nulsPairs = 0;
  for (let i = 0; i < n; i++) {
    if (i % 2 === 1) {
      impairs++;
      if (octets[i] === 0) nulsImpairs++;
    } else {
      pairs++;
      if (octets[i] === 0) nulsPairs++;
    }
  }
  if (impairs > 0 && nulsImpairs / impairs > 0.3) return decoder("utf-16le").decode(octets);
  if (pairs > 0 && nulsPairs / pairs > 0.3) return decoder("utf-16be").decode(octets);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(octets);
  } catch {
    // Excel Windows « CSV séparateur point-virgule » : Windows-1252.
    return decoder("windows-1252").decode(octets);
  }
}

// Texte avec trop de caractères de contrôle ou de remplacement : ce n'est pas du texte.
function ressembleABinaire(texte: string): boolean {
  const n = Math.min(texte.length, 4000);
  if (n === 0) return false;
  let mauvais = 0;
  for (let i = 0; i < n; i++) {
    const c = texte.charCodeAt(i);
    if (c === 0xfffd || (c < 32 && c !== 9 && c !== 10 && c !== 13)) mauvais++;
  }
  return mauvais / n > 0.02;
}

function separateur(texte: string): string {
  const compte: Record<string, number> = { ";": 0, ",": 0, "\t": 0 };
  let guillemets = false;
  for (const c of texte.replace(/^\s+/, "")) {
    if (c === '"') guillemets = !guillemets;
    else if (!guillemets) {
      if (c === "\n" || c === "\r") break;
      if (c in compte) compte[c]++;
    }
  }
  return [";", ",", "\t"].reduce((m, s) => (compte[s] > compte[m] ? s : m), ";");
}

function analyserCsv(texte: string, sep: string): string[][] {
  const lignes: string[][] = [];
  let ligne: string[] = [];
  let cellule = "";
  let guillemets = false;
  const finCellule = () => {
    ligne.push(cellule.trim());
    cellule = "";
  };
  const finLigne = () => {
    finCellule();
    lignes.push(ligne);
    ligne = [];
  };
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (guillemets) {
      if (c === '"') {
        if (texte[i + 1] === '"') {
          cellule += '"';
          i++;
        } else guillemets = false;
      } else cellule += c;
    } else if (c === '"') guillemets = true;
    else if (c === sep) finCellule();
    else if (c === "\r") {
      if (texte[i + 1] === "\n") i++;
      finLigne();
    } else if (c === "\n") finLigne();
    else cellule += c;
  }
  if (cellule !== "" || ligne.length > 0) finLigne();
  return lignes;
}

function lireExcel(octets: Uint8Array): string[][] {
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(octets, { type: "array" });
  } catch {
    throw new ErreurDepot("format_illisible");
  }
  const feuille = wb.Sheets[wb.SheetNames[0]];
  if (!feuille) throw new ErreurDepot("format_illisible");
  const brut = XLSX.utils.sheet_to_json<unknown[]>(feuille, { header: 1, raw: true, defval: "", blankrows: false });
  return brut.map((l) => l.map((v) => (v == null ? "" : String(v).trim())));
}

function assembler(lignes: string[][]): Tableau {
  const nonVides = lignes.filter((l) => l.some((c) => c !== ""));
  if (nonVides.length === 0) throw new ErreurDepot("vide");
  const entetes = nonVides[0];
  if (entetes.length < 2) throw new ErreurDepot("format_illisible");
  const donnees = nonVides.slice(1);
  if (donnees.length > LIGNES_MAX) throw new ErreurDepot("trop_volumineux");
  if (donnees.length === 0) throw new ErreurDepot("vide");
  const largeur = entetes.length;
  return {
    entetes,
    lignes: donnees.map((l) => Array.from({ length: largeur }, (_, i) => l[i] ?? "")),
  };
}

/** Lignes brutes du fichier (Excel ou texte), sans en déduire d'en-têtes. */
export function lireLignes(octets: Uint8Array, nomFichier: string): string[][] {
  if (octets.length > TAILLE_MAX_OCTETS) throw new ErreurDepot("trop_volumineux");
  if (/\.xlsx?$/i.test(nomFichier.trim())) return lireExcel(octets);
  const texte = decoderTexte(octets);
  if (ressembleABinaire(texte)) throw new ErreurDepot("format_illisible");
  return analyserCsv(texte, separateur(texte));
}

export function lireFichier(octets: Uint8Array, nomFichier: string): Tableau {
  return assembler(lireLignes(octets, nomFichier));
}
