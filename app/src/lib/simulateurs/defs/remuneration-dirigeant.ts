// Rémunération du dirigeant : salaire ou dividendes ?
//
// L'arbitrage annuel de tout chef d'entreprise, et celui où les raccourcis
// coûtent le plus cher. Le simulateur part d'un BUDGET DISPONIBLE dans la
// société — le résultat avant rémunération du dirigeant — et dit ce qui arrive
// réellement sur le compte personnel dans chaque branche.
//
// Trois pièges que ce simulateur existe pour éviter :
//   • comparer un salaire BRUT à un dividende NET. La rémunération se compare à
//     coût entreprise égal, jamais à montant nominal égal ;
//   • oublier que les dividendes supportent l'IS EN AMONT. Un dividende de
//     100 € a déjà coûté 133 € de résultat à 25 % d'IS, avant tout PFU ;
//   • ignorer le seuil des 10 % en SARL. La fraction de dividendes qui excède
//     10 % du capital, des primes d'émission et du compte courant d'associé
//     supporte les cotisations TNS, pas le prélèvement forfaitaire : c'est ce
//     qui rend l'arbitrage radicalement différent d'une SAS.
//
// Ce que le simulateur ne dit PAS, et qui se décide à côté : la rémunération
// ouvre des droits (retraite, prévoyance, chômage pour certains statuts), le
// dividende n'en ouvre aucun. Un net supérieur n'est pas nécessairement un
// meilleur choix.
//
// 100 % déterministe. Taux de cotisations paramétrables : ils varient trop d'un
// dossier à l'autre pour être figés.

import type { SimulateurDef, CalcValues, CalcDiagnostic } from "../types";
import { eur, pct, num, str } from "../types";
import { PFU_IR, PS_TAUX_MOBILIER, computeIR, nombreParts, DEFAULT_MILLESIME, type Millesime, type SituationFamiliale } from "../fiscal";

/** Taux réduit d'IS des PME, et sa limite de bénéfice (art. 219 I-b CGI). */
const IS_TAUX_REDUIT = 0.15;
export const IS_PLAFOND_REDUIT = 42_500;
const IS_TAUX_NORMAL = 0.25;

/** Statut social du dirigeant : il commande tout le reste. */
export type StatutDirigeant = "assimile" | "tns";

/** Impôt sur les sociétés dû sur un bénéfice, taux réduit PME compris. */
export function impotSocietes(benefice: number, tauxReduitEligible: boolean): number {
  const b = Math.max(0, benefice);
  if (!tauxReduitEligible) return b * IS_TAUX_NORMAL;
  const reduit = Math.min(b, IS_PLAFOND_REDUIT);
  return reduit * IS_TAUX_REDUIT + Math.max(0, b - reduit) * IS_TAUX_NORMAL;
}

export interface BrancheResult {
  nom: string;
  /** Coût total pour l'entreprise (rémunération + charges, ou bénéfice distribué). */
  coutEntreprise: number;
  /** Cotisations sociales, patronales et personnelles confondues. */
  cotisations: number;
  /** Impôt sur les sociétés supporté en amont. */
  is: number;
  /** Impôt sur le revenu et prélèvements sociaux personnels. */
  impotPersonnel: number;
  /** Ce qui arrive réellement sur le compte du dirigeant. */
  net: number;
  /** Part du budget qui parvient au dirigeant. */
  rendement: number;
}

/**
 * Branche RÉMUNÉRATION : le budget finance un salaire et ses charges.
 *
 * La rémunération et ses cotisations sont DÉDUCTIBLES : la société ne paie
 * aucun IS sur cette part. C'est l'avantage structurel du salaire, et il est
 * souvent oublié dans les comparaisons de comptoir.
 *
 * `tauxCharges` exprime les cotisations en fraction du net versé : 0,80 signifie
 * qu'un net de 100 coûte 180 à l'entreprise.
 */
export function brancheRemuneration(params: {
  budget: number;
  tauxCharges: number;
  autresRevenus: number;
  parts: number;
  partsBase: number;
  millesime: Millesime;
}): BrancheResult {
  const { budget, tauxCharges, autresRevenus, parts, partsBase, millesime } = params;
  // budget = net + cotisations = net × (1 + tauxCharges)
  const net = budget / (1 + tauxCharges);
  const cotisations = budget - net;

  // Le revenu imposable d'un salarié s'entend après abattement de 10 % ; on
  // l'applique ici pour ne pas surtaxer la branche rémunération face aux
  // dividendes, qui n'y ont pas droit.
  const imposable = net * 0.9;
  const irBase = computeIR(autresRevenus, parts, partsBase, millesime).impot;
  const ir = Math.max(0, computeIR(autresRevenus + imposable, parts, partsBase, millesime).impot - irBase);

  return {
    nom: "Rémunération",
    coutEntreprise: budget,
    cotisations,
    is: 0,
    impotPersonnel: ir,
    net: net - ir,
    rendement: budget > 0 ? (net - ir) / budget : 0,
  };
}

/**
 * Branche DIVIDENDES : le budget devient un bénéfice, taxé à l'IS, puis
 * distribué.
 *
 * En SARL à gérance majoritaire, la fraction du dividende excédant 10 % du
 * capital social, des primes d'émission et des sommes en compte courant supporte
 * les COTISATIONS TNS ; seul le solde relève du prélèvement forfaitaire. C'est
 * la règle qui distingue le plus une SARL d'une SAS, et l'oublier fait
 * recommander les dividendes là où ils sont les plus chers.
 */
export function brancheDividendes(params: {
  budget: number;
  statut: StatutDirigeant;
  tauxCotisationsTns: number;
  assietteSeuil10: number;
  tauxReduitEligible: boolean;
}): BrancheResult {
  const { budget, statut, tauxCotisationsTns, assietteSeuil10, tauxReduitEligible } = params;

  const is = impotSocietes(budget, tauxReduitEligible);
  const distribuable = budget - is;

  let cotisations = 0;
  let baseForfaitaire = distribuable;
  if (statut === "tns") {
    const seuil = assietteSeuil10 * 0.1;
    const partCotisee = Math.max(0, distribuable - seuil);
    // Les cotisations sont dues sur la fraction excédentaire, et se prélèvent
    // sur le dividende lui-même.
    cotisations = partCotisee * tauxCotisationsTns;
    baseForfaitaire = distribuable - cotisations;
  }

  const impotPersonnel = baseForfaitaire * (PFU_IR + PS_TAUX_MOBILIER);
  const net = baseForfaitaire - impotPersonnel;

  return {
    nom: "Dividendes",
    coutEntreprise: budget,
    cotisations,
    is,
    impotPersonnel,
    net,
    rendement: budget > 0 ? net / budget : 0,
  };
}

function compute(v: CalcValues) {
  const budget = num(v, "budget");
  const statut = (str(v, "statut") || "assimile") as StatutDirigeant;
  const tauxCharges = num(v, "taux_charges") / 100;
  const tauxCotisationsTns = num(v, "taux_cotisations_tns") / 100;
  const capitalEtCca = num(v, "capital_et_cca");
  const tauxReduitEligible = str(v, "is_reduit") !== "non";
  const autresRevenus = num(v, "autres_revenus");
  const situation = (str(v, "situation") || "seul") as SituationFamiliale;
  const enfants = num(v, "enfants");
  const millesime = (num(v, "millesime") || DEFAULT_MILLESIME) as Millesime;

  const { parts, partsBase } = nombreParts(situation, enfants);
  const chargesRem = statut === "tns" ? tauxCotisationsTns : tauxCharges;

  const remuneration = brancheRemuneration({
    budget, tauxCharges: chargesRem, autresRevenus, parts, partsBase, millesime,
  });
  const dividendes = brancheDividendes({
    budget, statut, tauxCotisationsTns, assietteSeuil10: capitalEtCca, tauxReduitEligible,
  });

  const meilleur = remuneration.net >= dividendes.net ? remuneration : dividendes;
  const autre = meilleur === remuneration ? dividendes : remuneration;
  const ecart = meilleur.net - autre.net;

  const seuil10 = capitalEtCca * 0.1;
  const distribuable = budget - dividendes.is;
  const partCotisee = statut === "tns" ? Math.max(0, distribuable - seuil10) : 0;

  const diagnostics: CalcDiagnostic[] = [
    {
      label: `${meilleur.nom} : ${eur(ecart)} de plus dans la poche.`,
      detail: `Sur ${eur(budget)} de budget, la rémunération laisse ${eur(remuneration.net)} nets et les dividendes ${eur(dividendes.net)}. Rapporté au budget, le dirigeant conserve ${pct(meilleur.rendement * 100)} contre ${pct(autre.rendement * 100)}.`,
      tone: "ok",
    },
    {
      label: "Un dividende a déjà payé l'impôt sur les sociétés.",
      detail: `${eur(dividendes.is)} d'IS sont prélevés avant toute distribution${tauxReduitEligible ? `, dont le taux réduit de 15 % jusqu'à ${eur(IS_PLAFOND_REDUIT)} de bénéfice` : " au taux normal de 25 %"}. C'est ce que la comparaison de comptoir oublie : le PFU de 31,4 % ne s'applique qu'à ce qui reste.`,
      tone: "warn",
    },
  ];

  if (statut === "tns") {
    if (partCotisee > 0) {
      diagnostics.push({
        label: `${eur(partCotisee)} de dividendes passent aux cotisations TNS.`,
        detail: `En gérance majoritaire, la fraction excédant 10 % du capital, des primes d'émission et du compte courant, soit ${eur(seuil10)} ici, est assimilée à de la rémunération et supporte ${pct(tauxCotisationsTns * 100)} de cotisations, avant le prélèvement forfaitaire. Renforcer le capital ou alimenter le compte courant relève ce seuil.`,
        tone: "bad",
      });
    } else {
      diagnostics.push({
        label: `Les dividendes restent sous le seuil de ${eur(seuil10)}.`,
        detail: `10 % du capital, des primes d'émission et du compte courant d'associé. Sous ce plafond, le dividende échappe aux cotisations TNS et ne supporte que le prélèvement forfaitaire : c'est la zone où il est le plus efficace.`,
        tone: "ok",
      });
    }
  } else {
    diagnostics.push({
      label: "En SAS, le dividende échappe aux cotisations sociales.",
      detail: "Le président assimilé salarié ne cotise pas sur ses dividendes, quel que soit leur montant : c'est l'écart structurel avec une gérance majoritaire de SARL. En contrepartie, ses charges sur rémunération sont sensiblement plus lourdes.",
      tone: "ok",
    });
  }

  diagnostics.push({
    label: "Le net ne dit pas tout : le dividende n'ouvre aucun droit.",
    detail: `La rémunération valide des trimestres, alimente la retraite complémentaire et ouvre la prévoyance. ${eur(remuneration.cotisations)} de cotisations ne sont pas un impôt perdu : une part achète des droits. Un arbitrage qui ne regarde que le net immédiat transfère la charge sur la retraite du dirigeant.`,
    tone: "warn",
  });

  const tmiApres = computeIR(autresRevenus + remuneration.net * 0.9, parts, partsBase, millesime).tmi;
  if (tmiApres >= 0.41) {
    diagnostics.push({
      label: `La rémunération porte le foyer à ${pct(tmiApres * 100)} de tranche marginale.`,
      detail: "À ce niveau, chaque euro de rémunération supplémentaire est amputé des cotisations puis du barème. Un versement sur un PER, déductible, ou un panachage avec du dividende méritent d'être chiffrés.",
      tone: "warn",
    });
  }

  return {
    kpis: [
      { label: "À privilégier", value: meilleur.nom, tone: "ok" as const },
      { label: "Écart net", value: eur(ecart) },
      { label: "Net en rémunération", value: eur(remuneration.net), tone: meilleur === remuneration ? ("ok" as const) : undefined },
      { label: "Net en dividendes", value: eur(dividendes.net), tone: meilleur === dividendes ? ("ok" as const) : undefined },
      { label: "Part du budget conservée", value: pct(meilleur.rendement * 100) },
      { label: "Impôt sur les sociétés", value: eur(dividendes.is), tone: "bad" as const },
    ],
    diagnostics,
    charts: [
      {
        type: "bar" as const,
        title: "Ce que le dirigeant touche, à budget égal",
        items: [
          { label: "Rémunération", value: remuneration.net },
          { label: "Dividendes", value: dividendes.net },
        ],
      },
      {
        type: "waterfall" as const,
        title: "Dividendes : du budget au net perçu",
        start: { label: "Budget", value: budget },
        items: [
          { label: "Impôt sur les sociétés", value: -dividendes.is },
          ...(dividendes.cotisations > 0 ? [{ label: "Cotisations TNS", value: -dividendes.cotisations }] : []),
          { label: "Prélèvement forfaitaire", value: -dividendes.impotPersonnel },
        ],
        endLabel: "Net perçu",
      },
      {
        type: "waterfall" as const,
        title: "Rémunération : du budget au net perçu",
        start: { label: "Budget", value: budget },
        items: [
          { label: "Cotisations sociales", value: -remuneration.cotisations },
          { label: "Impôt sur le revenu", value: -remuneration.impotPersonnel },
        ],
        endLabel: "Net perçu",
      },
    ],
    tables: [
      {
        title: "Les deux branches, à budget entreprise égal",
        columns: ["Poste", "Rémunération", "Dividendes"],
        rows: [
          ["Budget disponible", eur(budget), eur(budget)],
          ["Impôt sur les sociétés", eur(0), `− ${eur(dividendes.is)}`],
          ["Cotisations sociales", `− ${eur(remuneration.cotisations)}`, `− ${eur(dividendes.cotisations)}`],
          ["Impôt personnel", `− ${eur(remuneration.impotPersonnel)}`, `− ${eur(dividendes.impotPersonnel)}`],
          ["Part du budget conservée", pct(remuneration.rendement * 100), pct(dividendes.rendement * 100)],
        ],
        total: ["Net perçu", eur(remuneration.net), eur(dividendes.net)],
      },
    ],
    notes: [
      `Budget de ${eur(budget)} : le résultat disponible AVANT rémunération du dirigeant. Les deux branches partent du même montant, seule leur affectation change.`,
      statut === "tns"
        ? `Gérance majoritaire : cotisations TNS de ${pct(tauxCotisationsTns * 100)}, et dividendes cotisés au-delà de 10 % du capital, des primes d'émission et du compte courant (${eur(seuil10)} ici).`
        : `Président assimilé salarié : charges de ${pct(tauxCharges * 100)} du net versé, dividendes non soumis à cotisations.`,
      `Impôt sur les sociétés ${tauxReduitEligible ? `au taux réduit de 15 % jusqu'à ${eur(IS_PLAFOND_REDUIT)} de bénéfice, puis 25 %` : "au taux normal de 25 %"}.`,
      "Taux de cotisations paramétrables : ils dépendent du niveau de rémunération, de la caisse et des garanties souscrites. Les défauts sont des ordres de grandeur, à ajuster sur le dossier réel.",
      "Rémunération imposée après abattement de 10 % ; dividendes au prélèvement forfaitaire unique (option barème non simulée).",
      "Hors CEHR, hors dispositifs d'épargne salariale et hors versements PER déductibles, qui modifient l'arbitrage.",
    ],
    refs: ["Art. 219 CGI", "Art. L131-6 code de la sécurité sociale", "Art. 200 A CGI"],
    produced: { revenu_imposable: autresRevenus + remuneration.net * 0.9 },
  };
}

const def: SimulateurDef = {
  id: "remuneration-dirigeant",
  title: "Dirigeant : rémunération ou dividendes",
  description:
    "À budget d'entreprise égal, compare ce que le dirigeant touche net en rémunération et en dividendes, cotisations, impôt sur les sociétés et prélèvement forfaitaire compris. SAS ou gérance majoritaire de SARL.",
  category: "fiscalite",
  aliases: [
    "rémunération du dirigeant",
    "salaire ou dividendes",
    "dividendes ou salaire",
    "se rémunérer",
    "gérant majoritaire",
    "président de SAS",
    "dividendes SARL",
    "seuil des 10 %",
    "cotisations TNS dividendes",
    "comment se payer",
    "optimiser sa rémunération",
  ],
  related: ["cession-entreprise", "per-economie-impot", "impot-revenu"],
  fields: [
    {
      key: "budget",
      label: "Budget disponible dans la société",
      type: "eur",
      default: 150_000,
      min: 0,
      help: "Résultat avant rémunération du dirigeant : ce qu'il y a à répartir.",
    },
    {
      key: "statut",
      label: "Statut du dirigeant",
      type: "enum",
      default: "assimile",
      options: [
        { value: "assimile", label: "Président de SAS / SASU (assimilé salarié)" },
        { value: "tns", label: "Gérant majoritaire de SARL / EURL (TNS)" },
      ],
      help: "Commande le régime des cotisations, et l'existence du seuil des 10 % sur les dividendes.",
    },
    {
      key: "taux_charges",
      label: "Charges sociales sur rémunération",
      type: "pct",
      default: 80,
      min: 0,
      max: 200,
      help: "En pourcentage du NET versé : 80 % signifie qu'un net de 100 € coûte 180 € à l'entreprise.",
      showIf: (v) => (v.statut ?? "assimile") === "assimile",
    },
    {
      key: "taux_cotisations_tns",
      label: "Cotisations TNS",
      type: "pct",
      default: 45,
      min: 0,
      max: 100,
      help: "En pourcentage du revenu net. S'applique aussi aux dividendes au-delà du seuil des 10 %.",
    },
    {
      key: "capital_et_cca",
      label: "Capital, primes d'émission et compte courant",
      type: "eur",
      default: 10_000,
      min: 0,
      help: "Base du seuil des 10 % au-delà duquel les dividendes sont cotisés en gérance majoritaire.",
      showIf: (v) => v.statut === "tns",
    },
    {
      key: "is_reduit",
      label: "Éligible au taux réduit d'IS",
      type: "enum",
      default: "oui",
      required: false,
      options: [
        { value: "oui", label: "Oui (PME, capital libéré détenu à 75 % par des personnes physiques)" },
        { value: "non", label: "Non, taux normal de 25 %" },
      ],
    },
    {
      key: "autres_revenus",
      semantic: "revenu_imposable",
      label: "Autres revenus imposables du foyer",
      type: "eur",
      default: 0,
      min: 0,
      required: false,
      help: "Servent à situer la tranche atteinte par la rémunération.",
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
      key: "millesime",
      label: "Année d'imposition",
      type: "enum",
      default: String(DEFAULT_MILLESIME),
      required: false,
      options: [
        { value: "2026", label: "2026 (revenus 2025)" },
        { value: "2025", label: "2025 (revenus 2024)" },
      ],
    },
  ],
  compute,
};

export default def;
