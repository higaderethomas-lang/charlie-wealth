// Convertit le référentiel de contrats (xlsx : Contrat, Assureur, Confiance, Source,
// Note) en migration TSV au format texte de COPY, compressée :
//   node scripts/convertirReferentielContrats.mjs <fichier.xlsx> [--remplacer <nom>]
// `--remplacer` : un nom à ne pas publier (fournisseur de données) ; il est remplacé
// par « CHARLIE » dans toutes les cellules, adresses comprises.
// → db/migrations/006_gamme_referentiel_contrats.tsv.gz
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const require = createRequire(import.meta.url);
const XLSX = require("xlsx");

const source = process.argv[2];
const i = process.argv.indexOf("--remplacer");
const aRemplacer = i > 0 ? process.argv[i + 1] : null;
const echappe = (m) => m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const masquer = (t) => {
  if (!aRemplacer) return t;
  const mot = echappe(aRemplacer);
  return t
    .replace(new RegExp(`https?://\\S*${mot}\\S*`, "gi"), "CHARLIE")
    .replace(new RegExp(mot, "gi"), "CHARLIE");
};
if (!source) {
  console.error("Usage : node scripts/convertirReferentielContrats.mjs <fichier.xlsx>");
  process.exit(1);
}
const wb = XLSX.readFile(source);
const lignes = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: null });
const [entetes, ...corps] = lignes;
const attendues = ["Contrat", "Assureur", "Confiance", "Source", "Note"];
if (attendues.some((c, i) => entetes[i] !== c)) {
  console.error(`Colonnes attendues : ${attendues.join(", ")}`);
  process.exit(1);
}

const cellule = (v) => {
  if (v === null || v === undefined || String(v).trim() === "") return "\\N";
  return masquer(String(v).trim())
    .replace(/\\/g, "\\\\")
    .replace(/\t/g, "\\t")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r");
};

const sortie = ["contrat\tassureur\tconfiance\tsource\tnote"];
for (const l of corps) {
  if (!l || l[0] === null || String(l[0]).trim() === "") continue;
  sortie.push([0, 1, 2, 3, 4].map((i) => cellule(l[i])).join("\t"));
}
const cible = new URL("../db/migrations/006_gamme_referentiel_contrats.tsv.gz", import.meta.url);
writeFileSync(cible, gzipSync(sortie.join("\n") + "\n"));
console.log(`${sortie.length - 1} contrats écrits dans ${cible.pathname}`);
