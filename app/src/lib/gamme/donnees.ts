// La gamme produit du cabinet : les contrats qu'il distribue et la liste d'UC remise
// par l'assureur pour chacun. Une liste déposée remplace celle du catalogue public
// (vue `investissement_eligibilite_effective`, migration 005) ; le catalogue n'est jamais modifié.
import type { PGlite } from "@electric-sql/pglite";
import { refreshDerived } from "@/lib/db/engine";
import { normaliserNom } from "./noms";

export type OrigineGamme = "catalogue" | "referentiel" | "manuel";

export type ContratGamme = {
  cle: string;
  assureur: string;
  contrat: string;
  origine: OrigineGamme;
  listeFichier: string | null;
  listeLe: string | null;
  /** Nombre d'UC de la liste déposée (0 sans liste déposée). */
  ucListe: number;
  /** UC de la liste présentes dans les données financières. */
  ucTrouvees: number;
  nonTrouvees: string[];
};

export type Proposition = {
  assureur: string;
  contrat: string;
  cle: string;
  source: "catalogue" | "referentiel";
  /** Assureur « probable » dans le référentiel : à confirmer par le CGP. */
  aConfirmer: boolean;
};

const cleDe = (assureur: string, contrat: string) => `${assureur}::${contrat}`;
const parNom = (a: { assureur: string; contrat: string }, b: { assureur: string; contrat: string }) =>
  a.assureur.localeCompare(b.assureur, "fr") || a.contrat.localeCompare(b.contrat, "fr");

type LigneGamme = {
  cle: string;
  assureur: string;
  contrat: string;
  origine: OrigineGamme;
  liste_fichier: string | null;
  liste_le: string | Date | null;
  non_trouvees: string[] | null;
  uc_liste: number;
};

const SELECT_GAMME = `
  SELECT g.cle, g.assureur, g.contrat, g.origine, g.liste_fichier, g.liste_le,
         (SELECT count(*)::int FROM gamme_supports s WHERE s.cle = g.cle) AS uc_liste,
         (SELECT array_agg(s.isin ORDER BY s.isin) FROM gamme_supports s
           WHERE s.cle = g.cle
             AND NOT EXISTS (SELECT 1 FROM investissement_funds f WHERE f.isin = s.isin)) AS non_trouvees
    FROM gamme_contrats g`;

function versContrat(r: LigneGamme): ContratGamme {
  const deposee = r.liste_fichier !== null;
  const nonTrouvees = deposee ? (r.non_trouvees ?? []) : [];
  const ucListe = deposee ? r.uc_liste : 0;
  return {
    cle: r.cle,
    assureur: r.assureur,
    contrat: r.contrat,
    origine: r.origine,
    listeFichier: r.liste_fichier,
    listeLe: r.liste_le === null ? null : new Date(r.liste_le).toISOString(),
    ucListe,
    ucTrouvees: ucListe - nonTrouvees.length,
    nonTrouvees,
  };
}

export async function listerGamme(pg: PGlite): Promise<ContratGamme[]> {
  const { rows } = await pg.query<LigneGamme>(SELECT_GAMME);
  return rows.map(versContrat).sort(parNom);
}

export async function lireContratGamme(pg: PGlite, cle: string): Promise<ContratGamme | null> {
  const { rows } = await pg.query<LigneGamme>(`${SELECT_GAMME} WHERE g.cle = $1`, [cle]);
  return rows[0] ? versContrat(rows[0]) : null;
}

/**
 * Contrats proposés à l'ajout : ceux du catalogue public, puis ceux du référentiel dont
 * l'assureur est « sûr » ou « probable ». Un même contrat (noms comparés sans casse,
 * accents ni espaces) n'apparaît qu'une fois, sous son nom du catalogue ; un assureur du
 * référentiel déjà connu du catalogue en reprend le nom.
 */
export async function listerPropositions(pg: PGlite): Promise<Proposition[]> {
  const catalogue = (
    await pg.query<{ assureur: string; contrat: string }>(
      `SELECT DISTINCT company_name AS assureur, contract_name AS contrat
         FROM investissement_av_lux_eligibility
        WHERE company_name IS NOT NULL AND company_name <> 'Assureur inconnu'
          AND contract_name IS NOT NULL AND contract_name <> company_name`,
    )
  ).rows;
  const referentiel = (
    await pg.query<{ assureur: string; contrat: string; confiance: string }>(
      `SELECT btrim(assureur) AS assureur, btrim(contrat) AS contrat, confiance
         FROM gamme_referentiel_contrats
        WHERE confiance IN ('sûr', 'probable') AND assureur IS NOT NULL AND btrim(assureur) <> ''`,
    )
  ).rows;

  const nomsAssureurs = new Map<string, string>();
  for (const c of catalogue) if (!nomsAssureurs.has(normaliserNom(c.assureur))) nomsAssureurs.set(normaliserNom(c.assureur), c.assureur);

  const vus = new Set<string>();
  const sortie: Proposition[] = [];
  const ajouter = (assureur: string, contrat: string, source: Proposition["source"], aConfirmer: boolean) => {
    const k = `${normaliserNom(assureur)}|${normaliserNom(contrat)}`;
    if (vus.has(k)) return;
    vus.add(k);
    sortie.push({ assureur, contrat, cle: cleDe(assureur, contrat), source, aConfirmer });
  };
  for (const c of catalogue) ajouter(c.assureur, c.contrat, "catalogue", false);
  for (const r of referentiel) {
    const assureur = nomsAssureurs.get(normaliserNom(r.assureur)) ?? r.assureur;
    ajouter(assureur, r.contrat, "referentiel", r.confiance === "probable");
  }
  return sortie.sort(parNom);
}

/**
 * Ajoute un contrat à la gamme. Un ajout à la main d'un contrat déjà proposé (catalogue
 * ou référentiel) n'écrit rien et renvoie la proposition, pour éviter les doublons ; le
 * nom d'assureur saisi reprend le nom connu s'il correspond.
 */
export async function ajouterContrat(
  pg: PGlite,
  e: { assureur: string; contrat: string; origine: OrigineGamme },
): Promise<{ cle: string } | { existe: Proposition }> {
  let assureur = e.assureur.trim().replace(/\s+/g, " ");
  const contrat = e.contrat.trim().replace(/\s+/g, " ");
  if (!assureur || !contrat) throw new Error("Assureur et contrat sont obligatoires.");

  if (e.origine === "manuel") {
    const propositions = await listerPropositions(pg);
    const meme = propositions.find(
      (p) => normaliserNom(p.assureur) === normaliserNom(assureur) && normaliserNom(p.contrat) === normaliserNom(contrat),
    );
    if (meme) return { existe: meme };
    const connu = propositions.find((p) => normaliserNom(p.assureur) === normaliserNom(assureur));
    if (connu) assureur = connu.assureur;
  }

  const cle = cleDe(assureur, contrat);
  await pg.query(
    `INSERT INTO gamme_contrats (cle, assureur, contrat, origine) VALUES ($1, $2, $3, $4)
     ON CONFLICT (cle) DO NOTHING`,
    [cle, assureur, contrat, e.origine],
  );
  await refreshDerived(pg);
  return { cle };
}

export async function retirerContrat(pg: PGlite, cle: string): Promise<void> {
  await pg.query("DELETE FROM gamme_contrats WHERE cle = $1", [cle]);
  await refreshDerived(pg);
}

export async function revenirAuCatalogue(pg: PGlite, cle: string): Promise<void> {
  await pg.transaction(async (tx) => {
    await tx.query("DELETE FROM gamme_supports WHERE cle = $1", [cle]);
    await tx.query("UPDATE gamme_contrats SET liste_fichier = NULL, liste_le = NULL WHERE cle = $1", [cle]);
  });
  await refreshDerived(pg);
}

/** Remplace la liste d'UC du contrat par celle de l'assureur (ISIN déjà normalisés). */
export async function enregistrerListe(pg: PGlite, cle: string, isins: string[], nomFichier: string): Promise<void> {
  await pg.transaction(async (tx) => {
    await tx.query("DELETE FROM gamme_supports WHERE cle = $1", [cle]);
    if (isins.length)
      await tx.query(
        "INSERT INTO gamme_supports (cle, isin) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING",
        [cle, isins],
      );
    await tx.query("UPDATE gamme_contrats SET liste_fichier = $2, liste_le = now() WHERE cle = $1", [cle, nomFichier]);
  });
  await refreshDerived(pg);
}
