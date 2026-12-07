// Les réglages ne s'ouvrent que depuis l'ordinateur où l'outil est installé.
const HOTES_LOCAUX = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

function hoteLocal(hote: string): boolean {
  return HOTES_LOCAUX.has(hote.toLowerCase());
}

function hoteDeEntete(valeur: string): string | null {
  try {
    return new URL(`http://${valeur}`).hostname;
  } catch {
    return null;
  }
}

export function estOrigineLocale(req: Request): boolean {
  let hoteUrl: string;
  try {
    hoteUrl = new URL(req.url).hostname;
  } catch {
    return false;
  }
  if (!hoteLocal(hoteUrl)) return false;

  const host = req.headers.get("host");
  if (host !== null) {
    const h = hoteDeEntete(host);
    if (h === null || !hoteLocal(h)) return false;
  }

  const origin = req.headers.get("origin");
  if (origin !== null) {
    try {
      if (!hoteLocal(new URL(origin).hostname)) return false;
    } catch {
      return false;
    }
  }
  return true;
}

export const REPONSE_ORIGINE_REFUSEE = {
  code: "origine_refusee",
  message: "Ces réglages ne s'ouvrent que depuis cet ordinateur.",
} as const;
