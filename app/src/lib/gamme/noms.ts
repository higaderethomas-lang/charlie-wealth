/** Forme comparable d'un nom d'assureur ou de contrat : sans accents, casse, espaces ni ponctuation. */
export function normaliserNom(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}
