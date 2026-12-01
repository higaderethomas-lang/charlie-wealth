import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { db } from "@/lib/db";
import { EXTRACTION_MODEL } from "@/lib/claude";
import { pdfToLines } from "@/lib/pdfText";
import {
  csvToText, extractDocumentTotal, extractPositions, extractNamedPositions,
  extractUnverifiedCodes, unrecognizedCodedLines, isValidIsin,
  looksLikeFeeDocument, reconcileTotal, rowsToText,
  mergePositions, mergeNamed, sanitizeAiPositions, sanitizeAiNamed,
  type ExtractedPosition, type NamedPosition,
  type ReleveApiPosition as RelevePosition, type ReleveContractMatch as ContractMatch,
} from "@/lib/releve";
import { resolveExternalFunds, type ExternalFund } from "@/lib/externalFund";
import { retroFallbackFrac } from "@/lib/remuneration";
import { feeFracToPct } from "@/lib/format";
import { dbFailure } from "@/lib/apiError";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// Analyse d'un relevé de situation PDF (onglet « Analyse de l'existant ») :
//   1. extraction du texte (pdfjs, reconstruction des lignes par ordonnée Y —
//      les invariants ISIN+montants vivent sur une même ligne visuelle) ;
//   2. extraction des positions (lib/releve, pur) ;
//   3. enrichissement catalogue (nom, TER, SRI) + RECONNAISSANCE DU CONTRAT :
//      les ISIN extraits sont confrontés au référencement UC↔contrat
//      (investissement_av_lux_eligibility) — le contrat dont l'univers couvre
//      le mieux le relevé est proposé en tête, avec son score de couverture.
// Le PDF n'est JAMAIS stocké (RGPD) : il est lu en mémoire puis oublié — seules
// les positions validées côté client ont une existence durable (URL/état local).

const MAX_PDF_BYTES = 15 * 1024 * 1024;
const MAX_ISINS = 200;
// Plafond de taille SPÉCIFIQUE à la lecture IA : le coût Vision croît avec le
// nombre de pages. Un relevé fait 2-10 pages (< ~2 Mo) ; au-delà on ne double
// PAS la lecture par l'IA (regex seule) — borne dure de dépense par appel.
// Réglable par env sans redéploiement de code.
const AI_MAX_BYTES = Number(process.env.RELEVE_AI_MAX_BYTES ?? 8_000_000);
/** Lignes lues par feuille d'un classeur, et feuilles lues au plus. */
const MAX_SHEET_ROWS = 5_000;
const MAX_SHEETS = 10;


/** Classeur Excel → texte lignes (toutes les feuilles, cellules brutes). */
async function workbookToLines(data: Uint8Array): Promise<string> {
  const XLSX = await import("xlsx");
  // Bornes de lecture : un relevé tient en quelques centaines de lignes sur
  // une ou deux feuilles. `sheetRows` arrête l'analyse de chaque feuille, le nombre de
  // feuilles est borné ensuite : un classeur forgé à des millions de cellules ne peut pas
  // tenir la fonction jusqu'à son délai.
  const wb = XLSX.read(data, { type: "array", sheetRows: MAX_SHEET_ROWS });
  const parts: string[] = [];
  for (const name of wb.SheetNames.slice(0, MAX_SHEETS)) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], {
      header: 1,
      raw: true,
      defval: "",
    }) as unknown[][];
    parts.push(rowsToText(rows));
  }
  return parts.join("\n");
}

/** CSV → texte lignes, avec repli d'encodage : les extranets français exportent
 *  souvent en windows-1252 (accents cassés en UTF-8 strict). */
function decodeCsv(data: Uint8Array): string {
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(data);
  const raw = utf8.includes("�")
    ? new TextDecoder("windows-1252").decode(data)
    : utf8;
  return csvToText(raw);
}

// Lecture IA d'un relevé (Claude Vision). Le modèle comprend la STRUCTURE que la
// regex ignore : la bonne colonne (valorisation, pas la VL ni les parts), les
// lignes éclatées sur plusieurs cellules, et surtout les PDF SCANNÉS (image) où
// la regex ne voit aucun texte. Sa sortie est ensuite validée par la clé Luhn
// (sanitizeAiPositions) puis fusionnée avec la regex.
const RELEVE_SYSTEM = `Tu es un expert en lecture de relevés de situation d'assurance-vie, de comptes-titres et de contrats de capitalisation français. On te fournit un relevé (parfois scanné). Extrais CHAQUE ligne de support/fonds détenu.

Retourne UNIQUEMENT un objet JSON valide :
{
  "positions": [ { "isin": string|null, "label": string|null, "amount": number|null } ],
  "total": number|null
}

Règles STRICTES :
- Une position = une ligne de support/fonds détenu. Extrais CHAQUE support valorisé, avec ou sans ISIN.
- "isin" = le code ISIN de la ligne (2 lettres pays + 10 caractères, ex: FR0010959676, LU1234567890, IE00B4L5Y983) s'il figure sur le relevé, SINON null. N'invente JAMAIS d'ISIN : si tu n'es pas certain d'un code, mets "isin": null et renseigne "label" (le nom du support sera rattaché ensuite par son nom).
- "label" = le nom du support tel qu'imprimé (ex: "Afer Actions Monde", "Fonds en euros", "Comgest Renaissance Europe"). TOUJOURS le renseigner — c'est lui qui permet de rattacher une ligne sans ISIN.
- "amount" = la VALORISATION en euros de la ligne (ce que vaut la position aujourd'hui). JAMAIS le nombre de parts, JAMAIS la valeur liquidative unitaire, JAMAIS un pourcentage (perf/frais), JAMAIS le versement initial. En cas de plusieurs colonnes chiffrées, prends la valeur/valorisation ACTUELLE.
- Convertis les montants français en nombre JS : "12 345,67 €" -> 12345.67 (point décimal, sans espace ni symbole monétaire).
- INCLUS les fonds en euros et supports garantis, même sans code ISIN (isin: null, label + amount).
- "total" = la valorisation totale du contrat imprimée sur le relevé (null si absente). Pas un total de frais, de versements ou de plus-values.
- N'extrais QUE les lignes de support : ignore l'état civil, l'adresse, les numéros de contrat/adhérent.
- Réponds en JSON pur, sans markdown, sans commentaire.`;

/** Extraction IA d'un PDF de relevé → positions validées + total. `null` si le
 *  service IA est indisponible (panne, clé, quota) : l'appelant retombe alors
 *  proprement sur la regex seule — jamais d'échec dur. */
async function extractPdfWithClaude(
  base64: string,
  accept: (code: string) => boolean,
): Promise<{ positions: ExtractedPosition[]; named: NamedPosition[]; total: number | null } | null> {
  try {
    const resp = await client.messages.create({
      model: EXTRACTION_MODEL,
      max_tokens: 4096,
      system: RELEVE_SYSTEM,
      messages: [
        {
          role: "user",
          content: [
            { type: "document", source: { type: "base64", media_type: "application/pdf", data: base64 } },
            { type: "text", text: "Extrais toutes les lignes de support de ce relevé et retourne le JSON." },
          ],
        },
      ],
    });
    const text = resp.content[0]?.type === "text" ? resp.content[0].text : "";
    const json = text.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim().match(/\{[\s\S]*\}/)?.[0];
    if (!json) return null;
    const parsed = JSON.parse(json) as { positions?: unknown; total?: unknown };
    const total =
      typeof parsed.total === "number" && Number.isFinite(parsed.total) && parsed.total > 0
        ? parsed.total
        : null;
    return {
      positions: sanitizeAiPositions(parsed.positions, accept),
      named: sanitizeAiNamed(parsed.positions, accept),
      total,
    };
  } catch (e) {
    console.error("[releve] extraction IA échouée (repli regex):", e);
    return null;
  }
}

// Seuil de confiance du rattachement PAR NOM (recherche floue en base) : en deçà,
// le meilleur candidat n'est pas assez proche pour l'attribuer automatiquement (on
// laisse la ligne non rattachée plutôt que de risquer un faux positif). 0,55 =
// bon compromis vu le barème d'inv_resolve_funds_by_name (nom exact = 1,0).
const NAME_MATCH_MIN = 0.55;
// Plafond de libellés soumis au résolveur par nom (borne de charge DB).
const MAX_NAMED = 80;

export async function POST(req: NextRequest): Promise<NextResponse> {
  // Anti-abus, EN AMONT de tout : un client non-navigateur (script d'aspiration)
  // est refusé avant la moindre lecture — a fortiori avant tout appel IA facturé.
  // Anti-burst : borne les rafales d'une même IP avant toute lecture/appel IA
  // (défense en profondeur, distincte du quota IA journalier).

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Requête multipart attendue" }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Fichier PDF requis (champ « file »)" }, { status: 400 });
  }
  if (file.size > MAX_PDF_BYTES) {
    return NextResponse.json({ error: "PDF trop volumineux (15 Mo max)" }, { status: 413 });
  }

  // Ingestion multi-format : PDF, classeur Excel (xlsx/xls) ou CSV — détection
  // par SIGNATURE de fichier (l'extension ment parfois), même pipeline ensuite.
  const buf = new Uint8Array(await file.arrayBuffer());
  const sig4 = buf.length >= 4 ? String.fromCharCode(...buf.slice(0, 4)) : "";
  const isPdf = sig4 === "%PDF";
  const isZip = sig4.startsWith("PK");                          // xlsx = zip
  const isOle = buf.length >= 4 && buf[0] === 0xd0 && buf[1] === 0xcf; // xls BIFF

  let text: string;
  try {
    if (isPdf) {
      text = await pdfToLines(buf);
    } else if (isZip || isOle) {
      text = await workbookToLines(buf);
    } else {
      text = decodeCsv(buf);
    }
  } catch (e) {
    // On loggue la cause réelle (le message générique côté client masquait, par
    // ex., un souci d'environnement pdfjs en serverless).
    console.error("[releve] extraction texte échouée:", e);
    return NextResponse.json(
      {
        error: isPdf
          ? "PDF illisible (protégé ou scanné ? L'OCR n'est pas géré en V1)"
          : "Fichier illisible : formats acceptés PDF, Excel (xlsx/xls) ou CSV",
      },
      { status: 422 },
    );
  }

  // Extraction déterministe (regex + clé Luhn) : gratuite, fiable sur les PDF
  // « texte » et les tableurs. Sert de base ET de filet de validation.
  //
  // Un code au FORMAT d'un ISIN dont la clé est fausse n'est plus écarté en
  // silence : 260 des 447 SCPI du catalogue sont enregistrées sous un tel code
  // (Corum Origin, entre autres). Il est reconnu s'il existe TEL QUEL en base ;
  // sinon sa ligne est rattachée par son nom, ou signalée « hors catalogue ».
  const codeCandidates = extractUnverifiedCodes(text).slice(0, MAX_ISINS);
  let knownCodes = new Set<string>();
  if (codeCandidates.length > 0) {
    const { data, error } = await db
      .from("investissement_funds")
      .select("isin")
      .in("isin", codeCandidates.map((c) => c.isin));
    if (error) return dbFailure("releve", error);
    knownCodes = new Set((data ?? []).map((r) => r.isin as string));
  }
  const acceptCode = (code: string) => isValidIsin(code) || knownCodes.has(code);
  const unknownCoded = unrecognizedCodedLines(codeCandidates, knownCodes);
  const regexPositions = extractPositions(text, acceptCode).slice(0, MAX_ISINS);
  // Total de valorisation imprimé sur le document (contrôle de cohérence UI).
  let documentTotal = extractDocumentTotal(text);

  // ── Cascade 100 % DÉTERMINISTE (0 token), l'IA seulement en dernier recours ──
  // Étape 1 : positions par ISIN (regexPositions, ci-dessus).
  // Étape 2 : positions PAR NOM — lignes sans ISIN (relevés listés par libellé,
  // fonds euros) rattachées au catalogue par recherche floue. Principal levier
  // pour capter les fonds qu'on « ratait » ; coûte 0 token.
  // Les lignes à code inconnu tentent aussi leur chance par le nom.
  const regexNamed: NamedPosition[] = [
    ...extractNamedPositions(text),
    ...unknownCoded
      .filter((c) => c.label)
      .map((c) => ({ label: c.label, amount: c.amount as number })),
  ];

  // Libellés rattachés par le DERNIER passage du résolveur : une ligne à code
  // inconnu qui n'y figure pas est signalée à l'utilisateur.
  let matchedLabels = new Set<string>();

  // Rattache un lot de libellés au catalogue (recherche floue par lot, 1 aller-
  // retour), au-dessus du seuil de confiance, en écartant les ISIN déjà captés.
  async function resolveNames(
    namedList: NamedPosition[],
    already: Set<string>,
  ): Promise<Map<string, { amount: number; confidence: number }>> {
    const out = new Map<string, { amount: number; confidence: number }>();
    matchedLabels = new Set<string>();
    if (namedList.length === 0) return out;
    const batch = namedList.slice(0, MAX_NAMED);
    const { data } = await db.rpc("inv_resolve_funds_by_name", { names: batch.map((n) => n.label) });
    const byQuery = new Map<string, { isin: string; score: number }>();
    for (const row of (data as { query: string; isin: string; score: number }[] | null) ?? []) {
      if (row.score >= NAME_MATCH_MIN) byQuery.set(row.query, { isin: row.isin, score: row.score });
    }
    for (const n of batch) {
      const hit = byQuery.get(n.label);
      if (hit) matchedLabels.add(n.label);
      if (!hit || already.has(hit.isin)) continue; // non résolu, ou déjà capté par son ISIN
      const prev = out.get(hit.isin);
      if (prev) prev.amount += n.amount;            // deux libellés → même fonds : on somme
      else out.set(hit.isin, { amount: n.amount, confidence: hit.score });
    }
    return out;
  }

  let extracted = regexPositions;
  let named: NamedPosition[] = regexNamed;
  let nameResolved = await resolveNames(named, new Set(extracted.map((p) => p.isin)));

  // Le juge de l'escalade IA = la réconciliation sur le total DÉTERMINISTE (ISIN
  // LUS + NOMS RÉSOLUS), pas la regex seule. Conséquence directe pour les coûts :
  // un relevé « par nom » désormais réconcilié à 0 token n'appelle PLUS l'IA.
  const detSum =
    extracted.reduce((s, p) => s + (p.amount ?? 0), 0) +
    Array.from(nameResolved.values()).reduce((s, r) => s + r.amount, 0);
  const rec = reconcileTotal(detSum, documentTotal);
  const deterministicComplete = rec !== null && rec.status === "ok";

  // IA en DERNIER RECOURS UNIQUEMENT : seulement si le déterministe n'a pas pu
  // PROUVER qu'il a tout lu (typiquement PDF scanné/illisible). Bornée par
  // RELEVE_AI_MAX_BYTES. Repli silencieux sur le déterministe si l'IA est indisponible.
  if (isPdf && !deterministicComplete && buf.length <= AI_MAX_BYTES) {
    {
      const ai = await extractPdfWithClaude(Buffer.from(buf).toString("base64"), acceptCode);
      if (ai) {
        // L'IA fait autorité sur le montant (comprend les colonnes), la regex
        // complète (montants manquants, ISIN qu'elle seule a vus). Union par ISIN.
        extracted = mergePositions(ai.positions, regexPositions).slice(0, MAX_ISINS);
        named = mergeNamed(ai.named, regexNamed);
        if (documentTotal === null) documentTotal = ai.total;
        // Ré-résolution des noms sur l'union (l'IA a pu ajouter des libellés).
        nameResolved = await resolveNames(named, new Set(extracted.map((p) => p.isin)));
      }
    }
  }

  // Rien capté du tout (ni ISIN, ni nom) → relevé scanné illisible ou hors format.
  if (extracted.length === 0 && nameResolved.size === 0 && unknownCoded.length === 0) {
    return NextResponse.json(
      {
        positions: [],
        matches: [],
        // Une erreur dit quoi faire. Celle-ci posait la question à la place du
        // conseiller (« format inattendu ? »), et portait un cadratin, que la
        // charte interdit dans l'UI.
        warning:
          "Aucun support détecté. Si le document est un scan, déposez un PDF texte, un Excel ou un CSV, " +
          "ou saisissez les supports à la main.",
      },
    );
  }

  // ISIN à enrichir = ceux LUS + ceux RÉSOLUS par nom.
  const isins = Array.from(new Set([...extracted.map((p) => p.isin), ...nameResolved.keys()]));

  // Enrichissement catalogue + candidats contrats, en parallèle.
  const [fundsRes, eligRes] = await Promise.all([
    db
      .from("investissement_funds")
      .select("isin, name, ter, sri, srri, ongoing_charges, retrocession_cgp, product_type, management_style, alpha_3y, alpha_5y, benchmark_is_category, benchmark_index")
      .in("isin", isins),
    db
      .from("investissement_av_lux_eligibility")
      .select("isin, company_name, contract_name")
      .in("isin", isins)
      .limit(20000),
  ]);
  if (fundsRes.error) return dbFailure("releve", fundsRes.error);

  const funds = new Map(
    (fundsRes.data ?? []).map((f) => [
      f.isin,
      {
        name: (f.name as string | null) ?? null,
        // TER stocké en fraction (0.018) → % pour l'affichage/diagnostic
        // (helper central, source de vérité unique de la conversion fraction↔%).
        ter: feeFracToPct(f.ter as number | null),
        sri: (f.sri ?? f.srri ?? null) as number | null,
        // Nature du véhicule : les frais d'une SCPI se prélèvent sur les loyers
        // et ne se moyennent pas avec des TER (cf. isTerExempt). Sans ce champ,
        // le parcours « Analyser » ne pouvait pas les écarter de sa moyenne.
        productType: (f.product_type as string | null) ?? null,
        // Repli de rétrocession (FRACTION/an) pour le calcul de rémunération
        // cabinet : valeur sourcée en base sinon estimation de place. Les frais
        // en base sont en fraction (pas de conversion, contrairement au TER %).
        retro: retroFallbackFrac(
          f.retrocession_cgp as number | null,
          (f.ongoing_charges ?? f.ter) as number | null,
          f.product_type as string | null,
          f.management_style as string | null,
        ),
        // R5 — écart au benchmark. 🛑 DÉJÀ en points de pourcentage en base
        // (médiane mesurée −1,09), contrairement au TER qui y est en fraction
        // et passe par `feeFracToPct` juste au-dessus. Aucune conversion ici :
        // en ajouter une diviserait l'alpha par cent, et le diagnostic
        // deviendrait silencieux sans jamais lever d'erreur.
        alpha3y: (f.alpha_3y ?? null) as number | null,
        alpha5y: (f.alpha_5y ?? null) as number | null,
        benchmarkIsCategory: (f.benchmark_is_category ?? null) as boolean | null,
        benchmarkIndex: (f.benchmark_index ?? null) as string | null,
      },
    ]),
  );

  // ── Cascade DÉTERMINISTE, 0 token — étape 3 : identité EXTERNE ─────────────
  // ISIN LUS sur le document mais ABSENTS du catalogue → on récupère au moins leur
  // NOM sur GECO (OPCVM FR) / justETF (ETF), en dernier avant la saisie manuelle,
  // et seulement après avoir épuisé la base. Caché → un ISIN déjà vu ne re-frappe
  // pas la source. Ces fonds restent « hors catalogue » (pas de métriques), mais
  // identifiés — et deviennent des seeds pour l'enrichissement offline.
  const unknownIsins = extracted.map((p) => p.isin).filter((i) => !funds.has(i));
  const external: Map<string, ExternalFund> = unknownIsins.length > 0
    ? await resolveExternalFunds(unknownIsins)
    : new Map();

  // Positions LUES par ISIN.
  const positions: RelevePosition[] = extracted.map((p) => {
    const f = funds.get(p.isin);
    if (f) {
      // Anonymisation : le nom OFFICIEL du catalogue remplace le libellé du relevé.
      return {
        ...p, label: "", known: true, name: f.name,
        ter: f.ter, sri: f.sri, retro: f.retro, productType: f.productType, matchedBy: "isin",
        alpha3y: f.alpha3y, alpha5y: f.alpha5y,
        benchmarkIsCategory: f.benchmarkIsCategory,
        benchmarkIndex: f.benchmarkIndex,
      };
    }
    const ext = external.get(p.isin);
    return {
      ...p,
      label: ext ? "" : p.label,
      known: false,
      name: ext?.name ?? (p.label || null),
      ter: null, sri: null, retro: null, productType: null,
      matchedBy: ext ? "external" : "none",
    };
  });

  // Positions RÉSOLUES PAR NOM (ISIN du catalogue absent du document → ajoutées).
  for (const [isin, r] of nameResolved) {
    const f = funds.get(isin);
    if (!f) continue; // par construction, un ISIN résolu par nom est au catalogue
    positions.push({
      isin, label: "", amount: r.amount, known: true,
      name: f.name, ter: f.ter, sri: f.sri, retro: f.retro, productType: f.productType,
      alpha3y: f.alpha3y, alpha5y: f.alpha5y,
      benchmarkIsCategory: f.benchmarkIsCategory,
      benchmarkIndex: f.benchmarkIndex,
      matchedBy: "name", confidence: Math.round(r.confidence * 100) / 100,
    });
  }

  // Lignes à code inconnu, ni en base ni rattachées par leur nom : elles sont
  // RENDUES « hors catalogue » (barrées, montant modifiable, dépôt du DIC
  // proposé), comme un ISIN valide inconnu. Elles étaient perdues sans un mot.
  const seen = new Set(positions.map((p) => p.isin));
  for (const c of unknownCoded) {
    if (seen.has(c.isin) || (c.label && matchedLabels.has(c.label))) continue;
    positions.push({
      isin: c.isin, label: c.label, amount: c.amount, known: false,
      name: c.label || null, ter: null, sri: null, retro: null, productType: null,
      matchedBy: "none",
    });
  }

  // Score par contrat : nb d'ISIN CONNUS du relevé présents dans son univers.
  const knownCount = positions.filter((p) => p.known).length;
  const perContract = new Map<string, { company: string; contract: string; set: Set<string> }>();
  for (const row of eligRes.data ?? []) {
    const key = `${row.company_name}::${row.contract_name}`;
    const entry = perContract.get(key) ?? {
      company: row.company_name as string,
      contract: row.contract_name as string,
      set: new Set<string>(),
    };
    entry.set.add(row.isin as string);
    perContract.set(key, entry);
  }
  const matches: ContractMatch[] = Array.from(perContract.values())
    .map((e) => ({
      company: e.company,
      contract: e.contract,
      matched: e.set.size,
      coverage: knownCount > 0 ? e.set.size / knownCount : 0,
    }))
    .sort((a, b) => b.coverage - a.coverage || b.matched - a.matched)
    .slice(0, 8);

  // Mauvais type de document : des supports mais aucun montant, c'est une
  // annexe de frais/performances, pas un relevé de situation.
  const warning = looksLikeFeeDocument(extracted)
    ? "Aucun montant détecté : ce document ressemble à une annexe de frais ou de performances. " +
      "Déposez le relevé de situation (celui qui valorise chaque support), ou saisissez les montants à la main."
    : undefined;

  // `matched` porte la qualité de lecture : un relevé lu avec 2 lignes reconnues
  // sur 30 est un échec de produit, pas un usage. Sans lui, le compteur dirait
  // « 40 relevés déposés » sans dire si l'outil a servi à quelque chose.
  return NextResponse.json({ positions, matches, knownCount, warning, documentTotal });
}
