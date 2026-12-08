// Vérifie une clé IA par un appel minimal chez son fournisseur. Isolé pour être simulé dans les tests.
import Anthropic from "@anthropic-ai/sdk";
import { fournisseurDeCle, URL_API } from "@/lib/ia/fournisseurs";

/**
 * true : clé acceptée. false : clé refusée (401 ou 403). Réseau ou service
 * indisponible : on ne peut pas conclure, l'erreur remonte.
 */
export async function verifierCle(cle: string): Promise<boolean> {
  const f = fournisseurDeCle(cle);
  if (f === "anthropic") {
    try {
      await new Anthropic({ apiKey: cle, maxRetries: 0, timeout: 15_000 }).models.list({ limit: 1 });
      return true;
    } catch (e) {
      const statut = (e as { status?: number }).status;
      if (statut === 401 || statut === 403) return false;
      throw e;
    }
  }
  const res = await fetch(`${URL_API[f]}/models`, {
    headers: { Authorization: `Bearer ${cle}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (res.ok) return true;
  if (res.status === 401 || res.status === 403) return false;
  throw new Error(`Vérification impossible (${res.status})`);
}
