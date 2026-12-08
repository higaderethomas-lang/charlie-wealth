// Passer du portefeuille détenu (relevés analysés) au portefeuille proposé :
// pour chaque support, le montant détenu, le montant visé, et le mouvement à
// passer. L'encours total est celui du client : on réalloue ce qu'il détient,
// sans apport ni retrait.

export type Detenu = { isin: string; name: string; amount: number };
export type Propose = { isin: string; name: string; weight: number }; // weight en % (0-100)

export type Sens = "vendre" | "reduire" | "conserver" | "renforcer" | "acheter";
export type LigneArbitrage = {
  isin: string;
  nom: string;
  actuel: number;
  cible: number;
  mouvement: number; // > 0 achat, < 0 vente
  sens: Sens;
};

/** En dessous de ce mouvement, la ligne est conservée telle quelle (frais d'arbitrage pour rien). */
export function seuilMouvement(total: number): number {
  return Math.max(50, total * 0.005);
}

const ORDRE: Record<Sens, number> = { vendre: 0, reduire: 1, renforcer: 2, acheter: 3, conserver: 4 };

export function arbitrages(detenus: Detenu[], proposes: Propose[]): {
  lignes: LigneArbitrage[];
  total: number;
  ventes: number;
  achats: number;
} {
  const total = detenus.reduce((s, d) => s + (Number.isFinite(d.amount) && d.amount > 0 ? d.amount : 0), 0);
  const sommePoids = proposes.reduce((s, p) => s + (p.weight > 0 ? p.weight : 0), 0);
  const parIsin = new Map<string, { nom: string; actuel: number; cible: number }>();
  for (const d of detenus) {
    if (!(d.amount > 0)) continue;
    const l = parIsin.get(d.isin) ?? { nom: d.name, actuel: 0, cible: 0 };
    l.actuel += d.amount;
    parIsin.set(d.isin, l);
  }
  if (sommePoids > 0) {
    for (const p of proposes) {
      if (!(p.weight > 0)) continue;
      const l = parIsin.get(p.isin) ?? { nom: p.name, actuel: 0, cible: 0 };
      // Poids renormalisés : un portefeuille proposé arrondi peut faire 99,9 %.
      l.cible += (total * p.weight) / sommePoids;
      parIsin.set(p.isin, l);
    }
  }
  const seuil = seuilMouvement(total);
  const lignes: LigneArbitrage[] = [...parIsin.entries()].map(([isin, l]) => {
    const actuel = Math.round(l.actuel);
    const cible = Math.round(l.cible);
    const mouvement = cible - actuel;
    let sens: Sens;
    if (Math.abs(mouvement) < seuil) sens = "conserver";
    else if (cible === 0) sens = "vendre";
    else if (actuel === 0) sens = "acheter";
    else sens = mouvement < 0 ? "reduire" : "renforcer";
    return { isin, nom: l.nom, actuel, cible, mouvement: sens === "conserver" ? 0 : mouvement, sens };
  });
  lignes.sort((a, b) => ORDRE[a.sens] - ORDRE[b.sens] || Math.abs(b.mouvement) - Math.abs(a.mouvement) || b.actuel - a.actuel);
  const ventes = -lignes.filter((l) => l.mouvement < 0).reduce((s, l) => s + l.mouvement, 0);
  const achats = lignes.filter((l) => l.mouvement > 0).reduce((s, l) => s + l.mouvement, 0);
  return { lignes, total: Math.round(total), ventes, achats };
}

export const LIBELLES_SENS: Record<Sens, string> = {
  vendre: "Vendre",
  reduire: "Réduire",
  conserver: "Conserver",
  renforcer: "Renforcer",
  acheter: "Acheter",
};
