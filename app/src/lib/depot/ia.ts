// Correspondance des colonnes et classement des catégories par l'IA.
// L'IA ne reçoit que les en-têtes et 10 lignes d'exemple ; c'est le code qui applique ensuite la correspondance.
// Le client est injecté : les tests n'appellent jamais le réseau.
import { clientIa } from "@/lib/cleIa";
import { EXTRACTION_MODEL } from "@/lib/claude";
import { CHAMPS_CIBLES, validerCorrespondance, type Correspondance } from "./correspondance";
import { CLASSES_ACTIFS, REGIONS, CATEGORIES, type Classement } from "./categories";
import type { Tableau } from "./lecture";

export type ClientMessages = {
  messages: {
    create(
      p: unknown,
      opts?: { signal?: AbortSignal },
    ): Promise<{ content: Array<{ type: string; text?: string; input?: unknown }> }>;
  };
};

export type CodeErreurIa = "sans_cle" | "delai" | "reponse_invalide" | "refus_api";

export class ErreurIa extends Error {
  readonly code: CodeErreurIa;
  constructor(code: CodeErreurIa, raison?: string, cause?: unknown) {
    const messages: Record<CodeErreurIa, string> = {
      sans_cle: "Aucune clé IA enregistrée. Ajoutez-la dans Réglages.",
      delai: "La lecture par l'IA a pris trop de temps. Réessayez.",
      reponse_invalide: `L'IA n'a pas su lire ce fichier : ${raison ?? "réponse inexploitable."}`,
      refus_api: `L'IA a refusé la demande : ${raison ?? "erreur inconnue."}`,
    };
    super(messages[code], cause === undefined ? undefined : { cause });
    this.name = "ErreurIa";
    this.code = code;
  }
}

/** Client Anthropic de la clé enregistrée, ou ErreurIa("sans_cle"). */
export async function clientOuErreur(): Promise<ClientMessages> {
  const c = await clientIa();
  if (!c) throw new ErreurIa("sans_cle");
  return c as unknown as ClientMessages;
}

const DELAI_MS = 60_000;
const NB_LIGNES_EXEMPLE = 10;
const MAX_CATEGORIES_PAR_APPEL = 500;

/** Appel avec délai de 60 s : signal d'annulation, et course contre un minuteur si le client l'ignore. */
async function appeler(client: ClientMessages, params: unknown, nom: string): Promise<unknown> {
  const ctrl = new AbortController();
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  const delai = new Promise<never>((_, rejeter) => {
    minuteur = setTimeout(() => {
      ctrl.abort();
      rejeter(new ErreurIa("delai"));
    }, DELAI_MS);
  });
  try {
    const reponse = await Promise.race([client.messages.create(params, { signal: ctrl.signal }), delai]);
    const bloc = reponse.content?.find((b) => b.type === "tool_use");
    if (!bloc || bloc.input === undefined) {
      throw new ErreurIa("reponse_invalide", `aucune réponse structurée (${nom}).`);
    }
    return bloc.input;
  } catch (e) {
    if (e instanceof ErreurIa) throw e;
    if (ctrl.signal.aborted) throw new ErreurIa("delai");
    throw new ErreurIa("refus_api", e instanceof Error ? e.message : String(e), e);
  } finally {
    clearTimeout(minuteur);
  }
}

function celluleCompacte(v: string): string {
  const s = String(v ?? "").replace(/[\t\r\n]+/g, " ").trim();
  return s.length > 80 ? s.slice(0, 80) + "..." : s;
}

function descriptionChamps(): string {
  return CHAMPS_CIBLES.map((c) => {
    const d = c as { champ: string; libelle: string; type: string; unite?: string; periode?: number };
    const unite = d.unite ? `, unité en base : ${d.unite}` : "";
    const per = d.periode ? `, période ${d.periode} an(s)` : "";
    return `- ${d.champ} : ${d.libelle} (type ${d.type}${unite}${per})`;
  }).join("\n");
}

const PROMPT_SYSTEME = `Tu aides un conseiller en gestion de patrimoine à importer un export de fonds dans un format inconnu.
On te donne les en-têtes et au plus ${NB_LIGNES_EXEMPLE} lignes d'exemple. Tu rends, via l'outil, la correspondance entre colonnes du fichier et champs cibles.

Champs cibles :
${descriptionChamps()}

Pour chaque colonne que tu reconnais, donne champ, colonne (nom exact de l'en-tête), source.
Valeurs possibles de source (liste fermée) :
- fraction : valeur numérique où 0.0123 signifie 1,23 %
- pourcent : valeur numérique où 1.23 signifie 1,23 %
- nombre : nombre brut sans unité (ratio de Sharpe)
- texte, entier, booleen, sfdr, date, labels
Règles :
- Pour un champ numérique avec unité (performances, volatilités, pertes maximales, frais), source vaut fraction ou pourcent ; déduis-la en regardant les valeurs d'exemple (des valeurs comme 0.12 ou 0.015 sont des fractions, 12.5 ou 1.5 sont des pourcentages) et l'en-tête (un signe % indique plutôt un pourcentage).
- Performances et volatilités peuvent être exprimées en fraction ou en pourcentage : décide sur les valeurs.
- Pour les performances à 3 et 5 ans, indique forme : "cumulee" ou "annualisee" selon l'en-tête et les valeurs.
- Une colonne qui ne correspond à aucun champ est simplement omise ; n'invente aucune colonne.
- Les champs isin et name sont obligatoires.
- Si une colonne porte la date des données, renseigne dateDonnees.colonne.
- Le champ origine vaut "ia".`;

const OUTIL_CORRESPONDANCE = {
  name: "rendre_correspondance",
  description: "Rend la correspondance entre les colonnes du fichier et les champs de la base.",
  input_schema: {
    type: "object",
    properties: {
      origine: { type: "string", enum: ["ia"] },
      lignes: {
        type: "array",
        items: {
          type: "object",
          properties: {
            champ: { type: "string", enum: CHAMPS_CIBLES.map((c) => c.champ) },
            colonne: { type: "string" },
            source: {
              type: "string",
              enum: ["fraction", "pourcent", "nombre", "texte", "entier", "booleen", "sfdr", "date", "labels"],
            },
            forme: { type: "string", enum: ["cumulee", "annualisee"] },
          },
          required: ["champ", "colonne", "source"],
        },
      },
      dateDonnees: { type: "object", properties: { colonne: { type: "string" } }, required: ["colonne"] },
    },
    required: ["origine", "lignes"],
  },
};

export async function proposerCorrespondance(t: Tableau, client: ClientMessages): Promise<Correspondance> {
  const echantillon = t.lignes.slice(0, NB_LIGNES_EXEMPLE);
  const table = [t.entetes, ...echantillon].map((l) => l.map(celluleCompacte).join(" | ")).join("\n");
  const entree = await appeler(
    client,
    {
      model: EXTRACTION_MODEL,
      max_tokens: 4000,
      system: PROMPT_SYSTEME,
      tools: [OUTIL_CORRESPONDANCE],
      tool_choice: { type: "tool", name: OUTIL_CORRESPONDANCE.name },
      messages: [
        {
          role: "user",
          content: `En-têtes et ${echantillon.length} lignes d'exemple (séparateur « | ») :\n${table}`,
        },
      ],
    },
    "correspondance",
  );
  try {
    const brute = typeof entree === "object" && entree !== null ? entree : {};
    return validerCorrespondance({ ...brute, origine: "ia" }, t.entetes);
  } catch (e) {
    throw new ErreurIa("reponse_invalide", e instanceof Error ? e.message : String(e), e);
  }
}

const VALEURS = {
  asset_class_broad: Object.values(CLASSES_ACTIFS) as string[],
  region_normalized: Object.values(REGIONS) as string[],
  category_normalized: Object.values(CATEGORIES) as string[],
};

const OUTIL_CLASSEMENT = {
  name: "rendre_classement",
  description: "Rend le classement de chaque catégorie dans le vocabulaire de la base.",
  input_schema: {
    type: "object",
    properties: {
      classements: {
        type: "array",
        items: {
          type: "object",
          properties: {
            categorie: { type: "string" },
            asset_class_broad: { type: "string", enum: VALEURS.asset_class_broad },
            region_normalized: { type: "string", enum: VALEURS.region_normalized },
            category_normalized: { type: "string", enum: VALEURS.category_normalized },
          },
          required: ["categorie"],
        },
      },
    },
    required: ["classements"],
  },
};

const PROMPT_CLASSEMENT = `Tu classes des catégories de fonds d'investissement dans un vocabulaire fermé.
Pour chaque catégorie, donne asset_class_broad, region_normalized et category_normalized, en n'utilisant que les valeurs autorisées par l'outil. Omet un champ dont tu n'es pas sûr (ne devine pas). Recopie la catégorie à l'identique dans "categorie".`;

export async function classerCategories(
  categories: string[],
  client: ClientMessages,
): Promise<Record<string, Classement>> {
  const distinctes = [...new Set(categories.map((c) => (c ?? "").trim()).filter((c) => c !== ""))];
  const out: Record<string, Classement> = {};
  for (let i = 0; i < distinctes.length; i += MAX_CATEGORIES_PAR_APPEL) {
    const lot = distinctes.slice(i, i + MAX_CATEGORIES_PAR_APPEL);
    const entree = (await appeler(
      client,
      {
        model: EXTRACTION_MODEL,
        max_tokens: 4000,
        system: PROMPT_CLASSEMENT,
        tools: [OUTIL_CLASSEMENT],
        tool_choice: { type: "tool", name: OUTIL_CLASSEMENT.name },
        messages: [{ role: "user", content: `Catégories à classer :\n${JSON.stringify(lot)}` }],
      },
      "classement",
    )) as { classements?: unknown };
    if (!Array.isArray(entree?.classements)) {
      throw new ErreurIa("reponse_invalide", "le classement des catégories est illisible.");
    }
    const permises = new Set(lot);
    for (const r of entree.classements as Array<Record<string, unknown>>) {
      if (!r || typeof r.categorie !== "string" || !permises.has(r.categorie)) continue;
      const c: Classement = {};
      for (const k of ["asset_class_broad", "region_normalized", "category_normalized"] as const) {
        const v = r[k];
        if (typeof v === "string" && VALEURS[k].includes(v)) c[k] = v;
      }
      out[r.categorie] = c;
    }
  }
  return out;
}

const NB_LIGNES_COLONNE_ISIN = 5;

const OUTIL_COLONNE_ISIN = {
  name: "designer_colonne_isin",
  description: "Désigne la colonne qui contient les codes ISIN des fonds.",
  input_schema: {
    type: "object",
    properties: {
      colonne: {
        type: ["integer", "null"],
        description: "Index (à partir de 0) de la colonne des ISIN, ou null s'il n'y en a pas.",
      },
    },
    required: ["colonne"],
  },
};

/**
 * Liste d'UC d'un assureur dont aucune colonne ne se reconnaît d'elle-même : l'IA désigne
 * la colonne des ISIN. Seuls les en-têtes et 5 lignes partent ; null si elle n'en voit pas.
 */
export async function designerColonneIsin(t: Tableau, client: ClientMessages): Promise<number | null> {
  const echantillon = t.lignes.slice(0, NB_LIGNES_COLONNE_ISIN);
  const table = [t.entetes.map((e, i) => `${i}: ${e}`), ...echantillon]
    .map((l) => l.map(celluleCompacte).join(" | "))
    .join("\n");
  const entree = await appeler(
    client,
    {
      model: EXTRACTION_MODEL,
      max_tokens: 200,
      system:
        "Tu aides un conseiller en gestion de patrimoine à lire la liste des unités de compte d'un contrat d'assurance vie. Désigne la colonne qui contient les codes ISIN (12 caractères, deux lettres puis neuf caractères et un chiffre).",
      tools: [OUTIL_COLONNE_ISIN],
      tool_choice: { type: "tool", name: OUTIL_COLONNE_ISIN.name },
      messages: [
        {
          role: "user",
          content: `En-têtes numérotés et ${echantillon.length} lignes d'exemple (séparateur « | ») :\n${table}`,
        },
      ],
    },
    "colonne ISIN",
  );
  const colonne = (entree as { colonne?: unknown } | null)?.colonne;
  if (colonne === null) return null;
  if (typeof colonne !== "number" || !Number.isInteger(colonne) || colonne < 0 || colonne >= t.entetes.length) {
    throw new ErreurIa("reponse_invalide", "colonne d'ISIN hors du tableau.");
  }
  return colonne;
}
