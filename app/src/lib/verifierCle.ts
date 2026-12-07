// Vérifie une clé Anthropic par un appel minimal. Isolé pour être simulé dans les tests.
import Anthropic from "@anthropic-ai/sdk";

export async function verifierCleAnthropic(cle: string): Promise<boolean> {
  try {
    await new Anthropic({ apiKey: cle, maxRetries: 0, timeout: 15_000 }).models.list({ limit: 1 });
    return true;
  } catch (e) {
    const statut = (e as { status?: number }).status;
    if (statut === 401 || statut === 403) return false;
    // Réseau ou service indisponible : on ne peut pas conclure, on laisse l'erreur remonter.
    throw e;
  }
}
