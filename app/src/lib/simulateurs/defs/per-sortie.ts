// PER : la sortie. Le pendant de « PER : économie d'impôt », qui ne traitait que
// l'entrée — et laissait donc le conseiller vendre un avantage sans jamais
// chiffrer sa contrepartie.
//
// 🛑 LE PIÈGE DU PER EST À LA SORTIE, PAS À L'ENTRÉE. La part correspondant aux
// versements déduits est réintégrée au revenu imposable de l'année : sortir
// 200 000 € en une fois propulse le foyer dans la tranche à 45 % et peut
// rendre l'opération PERDANTE par rapport à une assurance-vie. Fractionner sur
// plusieurs années est presque toujours le bon conseil, et c'est exactement ce
// que ce simulateur montre.
//
// Trois régimes distincts s'appliquent à trois poches du même contrat :
//   • versements DÉDUITS, sortis en capital → barème, SANS abattement de 10 %,
//     et sans prélèvements sociaux ;
//   • versements NON déduits, sortis en capital → exonérés d'impôt sur le revenu ;
//   • GAINS, dans les deux cas → PFU (12,8 % + 18,6 % de prélèvements sociaux).
// En rente, tout bascule : régime des pensions si les versements ont été
// déduits, régime des rentes à titre onéreux sinon.
//
// 100 % déterministe.

import type { SimulateurDef, CalcValues, CalcDiagnostic } from "../types";
import { eur, pct, num, str } from "../types";
import {
  computeIR,
  nombreParts,
  abattementPensions,
  PFU_IR,
  PS_TAUX_MOBILIER,
  PS_RENTE_RETRAITE,
  DEFAULT_MILLESIME,
  millesimeBareme,
  noteBaremeProvisoire,
  optionsAnneeImposition,
  type Millesime,
  type SituationFamiliale,
} from "../fiscal";
import { fractionImposableRente, tauxConversionTheorique } from "./rente-viagere";

export interface SortieResult {
  nom: string;
  /** Impôt total sur toute l'opération, toutes années confondues. */
  impotTotal: number;
  net: number;
  /** Taux d'imposition rapporté au capital sorti. */
  tauxEffectif: number;
  /** Détail : impôt sur le revenu et prélèvements sociaux. */
  ir: number;
  ps: number;
}

/**
 * Sortie en CAPITAL, étalée sur `annees` exercices.
 *
 * L'impôt sur la part déduite se calcule PAR DIFFÉRENCE sur le barème, année
 * par année : c'est la seule façon de capter le franchissement de tranche que
 * provoque une sortie massive. Un simple « part déduite × TMI » afficherait le
 * même coût pour une sortie en une fois et pour un étalement sur dix ans, alors
 * que c'est précisément là que se joue la décision.
 */
export function sortieCapital(params: {
  partDeduite: number;
  partNonDeduite: number;
  gains: number;
  autresRevenus: number;
  parts: number;
  partsBase: number;
  annees: number;
  millesime: Millesime;
}): SortieResult {
  const { partDeduite, partNonDeduite, gains, autresRevenus, parts, partsBase, annees, millesime } = params;
  const n = Math.max(1, Math.round(annees));

  const irBase = computeIR(autresRevenus, parts, partsBase, millesime).impot;
  const parAn = partDeduite / n;
  const irAvecSortie = computeIR(autresRevenus + parAn, parts, partsBase, millesime).impot;
  // Surcoût d'impôt d'UNE année de sortie, multiplié par le nombre d'années.
  const ir = Math.max(0, irAvecSortie - irBase) * n;

  // Les gains suivent le PFU, quelle que soit la durée d'étalement : forfaitaire,
  // il ne connaît pas de tranche et n'a donc rien à gagner au fractionnement.
  const irGains = gains * PFU_IR;
  const ps = gains * PS_TAUX_MOBILIER;

  const capital = partDeduite + partNonDeduite + gains;
  const impotTotal = ir + irGains + ps;
  return {
    nom: n === 1 ? "Capital en une fois" : `Capital étalé sur ${n} ans`,
    impotTotal,
    net: capital - impotTotal,
    tauxEffectif: capital > 0 ? impotTotal / capital : 0,
    ir: ir + irGains,
    ps,
  };
}

/**
 * Sortie en RENTE viagère.
 *
 * Deux régimes selon l'origine des versements, appliqués chacun à sa poche :
 * les versements déduits donnent une rente imposée comme une PENSION (barème
 * après abattement de 10 %, prélèvements sociaux à 10,1 % de revenus de
 * remplacement) ; les versements non déduits et les gains relèvent des rentes à
 * titre ONÉREUX (fraction imposable selon l'âge, prélèvements du capital).
 *
 * L'impôt est celui d'UNE année de rente, puis rapporté à la durée de service :
 * une rente ne se compare à un capital que sur toute sa durée.
 */
export function sortieRente(params: {
  partDeduite: number;
  partNonDeduite: number;
  gains: number;
  autresRevenus: number;
  parts: number;
  partsBase: number;
  tauxConversion: number;
  age: number;
  dureeService: number;
  millesime: Millesime;
}): SortieResult & { renteBrute: number; renteNette: number } {
  const {
    partDeduite, partNonDeduite, gains, autresRevenus, parts, partsBase,
    tauxConversion, age, dureeService, millesime,
  } = params;

  const capital = partDeduite + partNonDeduite + gains;
  const renteBrute = capital * tauxConversion;
  const partPension = capital > 0 ? partDeduite / capital : 0;
  const rentePension = renteBrute * partPension;
  const renteOnereuse = renteBrute - rentePension;

  // Poche « pension » : abattement de 10 % plafonné, puis barème par différence.
  const abattement = abattementPensions(rentePension, millesime);
  const baseP = Math.max(0, rentePension - abattement);
  const irBase = computeIR(autresRevenus, parts, partsBase, millesime).impot;
  const irP = Math.max(0, computeIR(autresRevenus + baseP, parts, partsBase, millesime).impot - irBase);
  const psP = rentePension * PS_RENTE_RETRAITE;

  // Poche « titre onéreux » : fraction imposable selon l'âge d'entrée en service.
  const fraction = fractionImposableRente(age);
  const baseO = renteOnereuse * fraction;
  const irO = Math.max(0, computeIR(autresRevenus + baseP + baseO, parts, partsBase, millesime).impot - irBase - irP);
  const psO = baseO * PS_TAUX_MOBILIER;

  const impotAnnuel = irP + psP + irO + psO;
  const annees = Math.max(1, dureeService);
  return {
    nom: "Rente viagère",
    impotTotal: impotAnnuel * annees,
    net: renteBrute * annees - impotAnnuel * annees,
    tauxEffectif: renteBrute > 0 ? impotAnnuel / renteBrute : 0,
    ir: (irP + irO) * annees,
    ps: (psP + psO) * annees,
    renteBrute,
    renteNette: renteBrute - impotAnnuel,
  };
}

function compute(v: CalcValues) {
  const capital = num(v, "capital");
  const partVersements = num(v, "versements");
  const deduits = str(v, "deduits") !== "non";
  const autresRevenus = num(v, "autres_revenus");
  const situation = (str(v, "situation") || "seul") as SituationFamiliale;
  const enfants = num(v, "enfants");
  const etalement = num(v, "etalement");
  const age = num(v, "age");
  const anneeImposition = num(v, "millesime") || DEFAULT_MILLESIME;
  const millesime = millesimeBareme(anneeImposition);
  const provisoire = noteBaremeProvisoire(anneeImposition);

  const { parts, partsBase } = nombreParts(situation, enfants);
  // Les versements ne peuvent pas dépasser le capital : le reste est du gain.
  const versements = Math.min(partVersements, capital);
  const gains = Math.max(0, capital - versements);
  const partDeduite = deduits ? versements : 0;
  const partNonDeduite = deduits ? 0 : versements;

  const commun = { partDeduite, partNonDeduite, gains, autresRevenus, parts, partsBase, millesime };
  const uneFois = sortieCapital({ ...commun, annees: 1 });
  const etale = sortieCapital({ ...commun, annees: etalement });

  // Taux de conversion et durée de service estimés sur la même table que le
  // simulateur de rente viagère : les deux écrans doivent s'accorder.
  const tauxConversion = tauxConversionTheorique({ age, sexe: "h", tauxTechnique: 0.01, reversion: 0 });
  const dureeService = tauxConversion > 0 ? 1 / tauxConversion : 20;
  const rente = sortieRente({ ...commun, tauxConversion, age, dureeService });

  const options: SortieResult[] = [uneFois, ...(etalement > 1 ? [etale] : []), rente];
  const meilleur = options.reduce((a, b) => (b.impotTotal < a.impotTotal ? b : a));
  const gainEtalement = uneFois.impotTotal - etale.impotTotal;

  // La tranche atteinte selon le mode de sortie : c'est le chiffre qui explique
  // tout, et il ne se lit dans aucun montant d'impôt.
  const tmiSansSortie = computeIR(autresRevenus, parts, partsBase, millesime).tmi;
  const tmiUneFois = computeIR(autresRevenus + partDeduite, parts, partsBase, millesime).tmi;
  const tmiEtale = computeIR(autresRevenus + partDeduite / Math.max(1, etalement), parts, partsBase, millesime).tmi;

  const diagnostics: CalcDiagnostic[] = [];

  if (!deduits) {
    diagnostics.push({
      label: "Versements non déduits : le capital sort en franchise d'impôt.",
      detail: `Les ${eur(partNonDeduite)} versés ressortent sans impôt sur le revenu ; seuls les ${eur(gains)} de gains supportent le prélèvement forfaitaire. C'est le bon choix quand la déduction à l'entrée n'apportait rien, faute d'être imposable.`,
      tone: "ok",
    });
  } else if (tmiUneFois > tmiSansSortie) {
    diagnostics.push({
      label: `Sortir en une fois fait passer le foyer de ${pct(tmiSansSortie * 100)} à ${pct(tmiUneFois * 100)}.`,
      detail: `Les ${eur(partDeduite)} de versements déduits sont réintégrés au revenu de l'année. C'est le piège du PER : l'avantage obtenu à l'entrée se rembourse à un taux plus élevé qu'il n'a été accordé, et l'opération peut devenir perdante.`,
      tone: "bad",
    });
  }

  if (gainEtalement > 0 && etalement > 1) {
    diagnostics.push({
      label: `Étaler sur ${etalement} ans économise ${eur(gainEtalement)}.`,
      detail: `La tranche atteinte tombe de ${pct(tmiUneFois * 100)} à ${pct(tmiEtale * 100)}. Le PER autorise des rachats partiels libres après la retraite : rien n'oblige à tout sortir la même année, et c'est le premier levier de la sortie.`,
      tone: "ok",
    });
  }

  diagnostics.push({
    label: "Les gains ne profitent jamais de l'étalement.",
    detail: `${eur(gains)} de plus-value suivent le prélèvement forfaitaire (${pct((PFU_IR + PS_TAUX_MOBILIER) * 100)}), soit ${eur(gains * (PFU_IR + PS_TAUX_MOBILIER))}. Forfaitaire, il ne connaît pas de tranche : seule la part des versements gagne à être fractionnée.`,
    tone: "warn",
  });

  if (deduits) {
    diagnostics.push({
      label: `La rente est imposée comme une pension, à ${pct(PS_RENTE_RETRAITE * 100)} de prélèvements sociaux.`,
      detail: `Barème après abattement de 10 %, et non 18,6 % de prélèvements du capital : la rente issue de versements déduits relève des revenus de remplacement. Elle sert ${eur(rente.renteNette / 12)} nets par mois, à vie, contre un capital disponible immédiatement.`,
      tone: "ok",
    });
  }

  diagnostics.push({
    label: `${meilleur.nom} : l'option la moins taxée sur ce dossier.`,
    detail: `${eur(meilleur.impotTotal)} d'impôt contre ${eur(options.reduce((a, b) => (b.impotTotal > a.impotTotal ? b : a)).impotTotal)} pour la plus coûteuse. La rente s'apprécie ici sur ${Math.round(dureeService)} ans de service : elle ne se compare à un capital que sur toute sa durée, et son avantage tient à la longévité, pas à la fiscalité.`,
    tone: "ok",
  });

  return {
    kpis: [
      { label: "Impôt, sortie en une fois", value: eur(uneFois.impotTotal), tone: "bad" as const },
      ...(etalement > 1
        ? [{ label: `Impôt, étalé sur ${etalement} ans`, value: eur(etale.impotTotal), tone: "ok" as const }]
        : []),
      { label: "Économie de l'étalement", value: eur(Math.max(0, gainEtalement)), tone: "ok" as const },
      { label: "Net perçu, une fois", value: eur(uneFois.net) },
      { label: "Rente nette mensuelle", value: eur(rente.renteNette / 12) },
      { label: "Taux effectif, une fois", value: pct(uneFois.tauxEffectif * 100) },
    ],
    diagnostics,
    charts: [
      {
        type: "bar" as const,
        title: "Impôt total selon le mode de sortie",
        items: options.map((o) => ({ label: o.nom, value: o.impotTotal })),
      },
      {
        type: "waterfall" as const,
        title: "Sortie en une fois : du capital au net",
        start: { label: "Capital du PER", value: capital },
        items: [
          ...(uneFois.ir > 0 ? [{ label: "Impôt sur le revenu", value: -uneFois.ir }] : []),
          ...(uneFois.ps > 0 ? [{ label: "Prélèvements sociaux", value: -uneFois.ps }] : []),
        ],
        endLabel: "Net perçu",
      },
    ],
    tables: [
      {
        title: "Comparaison des modes de sortie",
        columns: ["Mode de sortie", "Impôt sur le revenu", "Prélèvements sociaux", "Impôt total", "Taux effectif"],
        rows: options.map((o) => [
          o.nom,
          eur(o.ir),
          eur(o.ps),
          eur(o.impotTotal),
          pct(o.tauxEffectif * 100),
        ]),
        total: [`${meilleur.nom} retenu`, "", "", eur(meilleur.impotTotal), ""],
      },
      {
        title: "Les trois poches du contrat, trois régimes",
        columns: ["Poche", "Montant", "Régime à la sortie en capital"],
        rows: [
          [
            deduits ? "Versements déduits" : "Versements non déduits",
            eur(versements),
            deduits ? "Barème, sans abattement de 10 %, sans prélèvements sociaux" : "Exonérés d'impôt sur le revenu",
          ],
          ["Gains", eur(gains), `Prélèvement forfaitaire (${pct((PFU_IR + PS_TAUX_MOBILIER) * 100)})`],
        ],
        total: ["Capital total", eur(capital), ""],
      },
    ],
    notes: [
      `Capital de ${eur(capital)}, dont ${eur(versements)} de versements et ${eur(gains)} de gains.`,
      ...(provisoire ? [provisoire] : []),
      deduits
        ? "Versements DÉDUITS à l'entrée : la part correspondante est réintégrée au revenu imposable de l'année de sortie, au barème et sans l'abattement de 10 % des pensions."
        : "Versements NON déduits à l'entrée : la part correspondante sort en franchise d'impôt sur le revenu.",
      `Gains imposés au prélèvement forfaitaire de ${pct((PFU_IR + PS_TAUX_MOBILIER) * 100)} (12,8 % d'impôt et 18,6 % de prélèvements sociaux depuis 2026), sans bénéfice de l'étalement.`,
      `Rente évaluée sur un taux de conversion estimé de ${pct(tauxConversion * 100)} et ${Math.round(dureeService)} ans de service. Le simulateur « Rente viagère » traite ce volet en détail, taux de l'assureur compris.`,
      "Sortie en capital fractionnée : le PER autorise des rachats partiels libres une fois la retraite liquidée. L'impôt d'une année est ici supposé identique aux suivantes, à revenus constants.",
      "Hors cas de déblocage anticipé (acquisition de la résidence principale, accidents de la vie), qui obéissent à des règles propres.",
    ],
    refs: ["Art. 158-5 CGI", "Art. 200 A CGI", "Art. L224-1 s. code monétaire et financier"],
    produced: { capital_initial: uneFois.net, tmi_pct: tmiEtale * 100 },
  };
}

const def: SimulateurDef = {
  id: "per-sortie",
  title: "PER : sortie en capital ou en rente",
  description:
    "Fiscalité de la sortie d'un PER : capital en une fois, capital étalé sur plusieurs années ou rente viagère. Chiffre l'effet de tranche d'une sortie massive et l'économie d'un fractionnement.",
  category: "retraite",
  aliases: [
    "sortie PER",
    "débloquer son PER",
    "récupérer son PER",
    "PER capital ou rente",
    "fiscalité sortie PER",
    "liquider son PER",
    "sortir son plan épargne retraite",
    "rachat PER",
  ],
  related: ["per-economie-impot", "rente-viagere", "retraite-deficit", "impot-revenu"],
  fields: [
    { key: "capital", label: "Capital acquis sur le PER", type: "eur", default: 200_000, min: 0 },
    {
      key: "versements",
      label: "Dont versements (hors gains)",
      type: "eur",
      default: 150_000,
      min: 0,
      help: "La différence avec le capital constitue les gains, imposés au prélèvement forfaitaire.",
    },
    {
      key: "deduits",
      label: "Les versements ont-ils été déduits ?",
      type: "enum",
      default: "oui",
      options: [
        { value: "oui", label: "Oui, déduits du revenu imposable" },
        { value: "non", label: "Non, sans déduction à l'entrée" },
      ],
      help: "Commande tout le régime de sortie : c'est la question à poser en premier.",
    },
    {
      key: "autres_revenus",
      semantic: "revenu_imposable",
      label: "Autres revenus imposables de l'année",
      type: "eur",
      default: 30_000,
      min: 0,
      help: "Pensions et revenus du foyer hors PER. Servent à situer la tranche atteinte.",
    },
    {
      key: "situation",
      label: "Situation",
      type: "enum",
      default: "couple",
      options: [
        { value: "seul", label: "Célibataire / divorcé / veuf" },
        { value: "couple", label: "Marié / pacsé (imposition commune)" },
      ],
    },
    { key: "enfants", semantic: "enfants_a_charge", label: "Enfants à charge", type: "int", default: 0, min: 0, max: 12, required: false },
    {
      key: "etalement",
      label: "Étalement de la sortie (années)",
      type: "int",
      default: 5,
      min: 1,
      max: 20,
      help: "Nombre d'exercices sur lesquels répartir les rachats partiels.",
    },
    {
      key: "age",
      label: "Âge à la liquidation",
      type: "int",
      default: 64,
      min: 55,
      max: 90,
      help: "Fige la fraction imposable de la part en rente issue de versements non déduits.",
    },
    {
      key: "millesime",
      label: "Année d'imposition",
      type: "enum",
      default: String(DEFAULT_MILLESIME),
      required: false,
      options: optionsAnneeImposition(),
    },
  ],
  compute,
};

export default def;
