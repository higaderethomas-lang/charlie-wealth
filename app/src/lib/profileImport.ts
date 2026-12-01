// ─── Import d'un profil client depuis un fichier ─────────────────────────────
// Helpers partagés entre la page Profil client (/matching) et la zone de dépôt
// de la landing. Lecture du fichier (PDF base64 / Excel / texte)
// puis appel à /api/parse-profile qui en extrait un profil structuré via LLM.

import { type RichClientProfile } from "./clientProfile";

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function readAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsText(file, "UTF-8");
  });
}

async function readExcelAsText(file: File): Promise<string> {
  const XLSX = await import("xlsx");
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: "array" });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_csv(sheet);
}

async function readDocxAsText(file: File): Promise<string> {
  // Build NAVIGATEUR de mammoth (le build par défaut suppose Node/fs). extractRawText
  // renvoie le texte brut du .docx (transcripts, notes de rendez-vous, comptes rendus).
  const m = await import("mammoth/mammoth.browser");
  const mammoth = m.default ?? m;
  const { value } = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  return value;
}

/**
 * Transforme un fichier en corps de requête pour /api/parse-profile selon son
 * extension (PDF → document base64, Excel → CSV texte, Word .docx → texte, sinon
 * texte brut). Le .doc binaire legacy n'est pas lisible proprement → repli texte brut.
 */
export async function fileToParseBody(file: File): Promise<Record<string, string>> {
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (ext === "pdf") {
    return { file_base64: await readAsBase64(file), file_type: "application/pdf" };
  }
  if (ext === "xlsx" || ext === "xls") {
    return { text: await readExcelAsText(file) };
  }
  if (ext === "docx") {
    return { text: await readDocxAsText(file) };
  }
  // .doc binaire legacy non supporté proprement → tentative de lecture texte brut.
  return { text: await readAsText(file) };
}

/**
 * Lit PLUSIEURS fichiers et renvoie le profil AGRÉGÉ extrait par /api/parse-profile
 * (un seul appel, les documents sont fusionnés côté modèle). `res` est exposé pour
 * gérer un éventuel 429 (quota IA) via handledRateLimit. `extracted` est null si la
 * réponse n'est pas OK (l'appelant laisse alors la saisie manuelle).
 */
export async function parseProfileFromFiles(
  files: File[],
): Promise<{ res: Response; extracted: Partial<RichClientProfile> | null }> {
  const documents = await Promise.all(files.map((f) => fileToParseBody(f)));
  const res = await fetch("/api/parse-profile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ documents }),
  });
  const extracted = res.ok ? ((await res.json()) as Partial<RichClientProfile>) : null;
  return { res, extracted };
}
