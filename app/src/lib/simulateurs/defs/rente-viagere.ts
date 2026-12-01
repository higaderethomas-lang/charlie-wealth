// Rente viagère : convertir un capital en revenu à vie, ou garder la main ?
//
// La question que pose tout client au moment de liquider un PER ou un contrat
// de retraite, et à laquelle le marché répond par un taux de conversion sans
// jamais dire ce qu'il vaut. Ce simulateur donne les trois chiffres qui
// décident :
//   • la rente NETTE d'impôt, seule comparable au besoin de revenu ;
//   • le POINT MORT — l'âge auquel les arrérages perçus rattrapent le capital
//     abandonné, et donc l'âge à partir duquel l'assureur perd son pari ;
//   • l'écart entre le taux de l'assureur et le taux qu'une simple table de
//     mortalité justifierait, qui chiffre sa marge.
//
// 🛑 Une rente n'est pas un placement, c'est une ASSURANCE contre le risque de
// vivre longtemps. La comparer à un décumul sur la seule espérance de vie
// moyenne fait toujours perdre la rente : ce qu'elle achète, c'est justement de
// ne pas dépendre de cette moyenne. Le simulateur chiffre les deux et le dit,
// il ne tranche pas à la place du conseiller.
//
// 100 % déterministe.

import type { SimulateurDef, CalcValues, CalcDiagnostic } from "../types";
import { eur, pct, num, str, bool } from "../types";
import { PS_TAUX_MOBILIER } from "../fiscal";

/**
 * Fraction IMPOSABLE d'une rente viagère à titre onéreux (art. 158-6 CGI).
 *
 * 🛑 Elle se fige l'année d'entrée en service de la rente et demeure ensuite
 * INVARIABLE : un crédirentier qui liquide à 65 ans reste à 40 % jusqu'à son
 * décès, même à 95 ans (BOI-RSA-PENS-30-20). Différer la liquidation d'un an
 * pour franchir un palier vaut donc pour toute la vie de la rente — c'est le
 * seul levier fiscal réel sur ce produit.
 */
export function fractionImposableRente(ageEntree: number): number {
  if (ageEntree < 50) return 0.7;
  if (ageEntree < 60) return 0.5;
  if (ageEntree < 70) return 0.4;
  return 0.3;
}

/** Prochain palier d'âge du barème 158-6, ou null au-delà du dernier. */
export function prochainPalierRente(age: number): number | null {
  for (const seuil of [50, 60, 70]) if (age < seuil) return seuil;
  return null;
}

/**
 * Espérance de vie résiduelle, en années, à un âge donné.
 *
 * Ordres de grandeur des tables de mortalité de la population française, par
 * pas de cinq ans et interpolés entre deux bornes. Les assureurs retiennent des
 * tables PROSPECTIVES (TGH05 / TGF05), sensiblement plus longues : le taux de
 * conversion théorique calculé ici est donc un MAJORANT de ce qu'ils servent,
 * et l'écart mesuré n'est pas une marge nette mais un ordre de grandeur — dit
 * en note plutôt que présenté comme un audit tarifaire.
 */
const ESPERANCE: Record<"h" | "f", Record<number, number>> = {
  h: { 55: 27.2, 60: 23.3, 65: 19.4, 70: 15.9, 75: 12.4, 80: 9.2, 85: 6.5, 90: 4.4 },
  f: { 55: 31.6, 60: 27.7, 65: 23.6, 70: 19.8, 75: 15.7, 80: 11.8, 85: 8.4, 90: 5.6 },
};

export function esperanceVie(age: number, sexe: "h" | "f"): number {
  const table = ESPERANCE[sexe];
  const bornes = Object.keys(table).map(Number).sort((a, b) => a - b);
  const min = bornes[0];
  const max = bornes[bornes.length - 1];
  if (age <= min) return table[min] + (min - age);
  if (age >= max) return Math.max(1, table[max] - (age - max) * 0.5);
  const bas = bornes.filter((b) => b <= age).pop()!;
  const haut = bornes.find((b) => b > age)!;
  const t = (age - bas) / (haut - bas);
  return table[bas] + t * (table[haut] - table[bas]);
}

/**
 * Taux de conversion THÉORIQUE d'un capital en rente annuelle : l'inverse d'une
 * annuité viagère servie pendant l'espérance de vie résiduelle, le capital
 * restant placé au `tauxTechnique`.
 *
 * Une réversion se paie : servir la rente jusqu'au second décès allonge la
 * durée de service, donc abaisse le taux. On l'approxime en majorant la durée
 * de la moitié de l'écart d'espérance entre les deux têtes — grossier, et dit
 * comme tel, mais toujours plus juste que d'ignorer la réversion.
 */
export function tauxConversionTheorique(params: {
  age: number;
  sexe: "h" | "f";
  tauxTechnique: number;
  reversion: number; // fraction, 0 si aucune
  ageConjoint?: number;
  sexeConjoint?: "h" | "f";
}): number {
  const { age, sexe, tauxTechnique, reversion } = params;
  let duree = esperanceVie(age, sexe);
  if (reversion > 0 && params.ageConjoint != null && params.sexeConjoint) {
    const dureeConjoint = esperanceVie(params.ageConjoint, params.sexeConjoint);
    if (dureeConjoint > duree) duree += (dureeConjoint - duree) * reversion;
  }
  if (duree <= 0) return 0;
  if (Math.abs(tauxTechnique) < 1e-9) return 1 / duree;
  // Taux d'une annuité : r / (1 − (1+r)^−n).
  return tauxTechnique / (1 - Math.pow(1 + tauxTechnique, -duree));
}

export interface RenteResult {
  renteBrute: number;
  fractionImposable: number;
  baseImposable: number;
  ir: number;
  ps: number;
  renteNette: number;
  /** Années d'arrérages BRUTS nécessaires pour retrouver le capital. */
  pointMortBrut: number;
  /** Idem, sur les arrérages NETS d'impôt : le seul qui compte pour le client. */
  pointMortNet: number;
  tauxConversionRetenu: number;
}

export function calculerRente(params: {
  capital: number;
  tauxConversion: number;
  ageEntree: number;
  tmi: number;
}): RenteResult {
  const { capital, tauxConversion, ageEntree, tmi } = params;
  const renteBrute = capital * tauxConversion;
  const fractionImposable = fractionImposableRente(ageEntree);
  const baseImposable = renteBrute * fractionImposable;
  const ir = baseImposable * tmi;
  // Prélèvements sociaux assis sur la seule FRACTION IMPOSABLE, jamais sur
  // l'arrérage entier : c'est la particularité du régime des rentes à titre
  // onéreux, et l'erreur la plus fréquente des simulateurs de place.
  const ps = baseImposable * PS_TAUX_MOBILIER;
  const renteNette = renteBrute - ir - ps;

  return {
    renteBrute,
    fractionImposable,
    baseImposable,
    ir,
    ps,
    renteNette,
    pointMortBrut: renteBrute > 0 ? capital / renteBrute : Infinity,
    pointMortNet: renteNette > 0 ? capital / renteNette : Infinity,
    tauxConversionRetenu: tauxConversion,
  };
}

function compute(v: CalcValues) {
  const capital = num(v, "capital");
  const age = num(v, "age");
  const sexe = (str(v, "sexe") || "h") as "h" | "f";
  const tmi = num(v, "tmi") / 100;
  const tauxSaisi = num(v, "taux_conversion") / 100;
  const tauxTechnique = num(v, "taux_technique") / 100;
  const avecReversion = bool(v, "reversion");
  const tauxReversion = avecReversion ? num(v, "taux_reversion") / 100 : 0;
  const ageConjoint = num(v, "age_conjoint");
  const sexeConjoint = sexe === "h" ? "f" : "h";

  const theorique = tauxConversionTheorique({
    age, sexe, tauxTechnique, reversion: tauxReversion,
    ageConjoint: avecReversion ? ageConjoint : undefined,
    sexeConjoint: avecReversion ? sexeConjoint : undefined,
  });
  // Le taux de l'assureur prime dès qu'il est renseigné : c'est le chiffre du
  // contrat, pas une hypothèse. Sans lui, on retient le taux théorique et on
  // le dit.
  const taux = tauxSaisi > 0 ? tauxSaisi : theorique;
  const tauxEstime = tauxSaisi <= 0;

  const r = calculerRente({ capital, tauxConversion: taux, ageEntree: age, tmi });
  const esperance = esperanceVie(age, sexe);
  const agePointMort = age + r.pointMortNet;
  const fraction = r.fractionImposable;
  const palier = prochainPalierRente(age);

  // Ce que le capital servirait en décumul programmé, à durée égale à
  // l'espérance de vie : la vraie alternative à la rente, et le seul terme de
  // comparaison honnête.
  const retraitAnnuel = esperance > 0
    ? (Math.abs(tauxTechnique) < 1e-9
        ? capital / esperance
        : (capital * tauxTechnique) / (1 - Math.pow(1 + tauxTechnique, -esperance)))
    : 0;
  const ecartRente = r.renteBrute - retraitAnnuel;

  const diagnostics: CalcDiagnostic[] = [
    {
      label: `${eur(r.renteNette / 12)} nets par mois, à vie.`,
      detail: `${eur(r.renteBrute)} de rente annuelle brute, dont ${pct(fraction * 100)} seulement sont imposables : ${eur(r.ir + r.ps)} d'impôt et de prélèvements sociaux par an. Le capital de ${eur(capital)} est définitivement aliéné en contrepartie.`,
      tone: "ok",
    },
    ...(Number.isFinite(agePointMort)
      ? [{
          label: `Le capital est récupéré à ${Math.round(agePointMort)} ans.`,
          detail: `Il faut ${Math.round(r.pointMortNet * 10) / 10} ans d'arrérages nets pour retrouver les ${eur(capital)} abandonnés. L'espérance de vie à ${age} ans étant d'environ ${Math.round(esperance)} ans, l'opération devient gagnante ${agePointMort < age + esperance ? "AVANT" : "APRÈS"} cette échéance.`,
          tone: (agePointMort < age + esperance ? "ok" : "warn") as CalcDiagnostic["tone"],
        }]
      : []),
  ];

  if (palier != null) {
    const fractionApres = fractionImposableRente(palier);
    if (fractionApres < fraction) {
      const renteApres = calculerRente({ capital, tauxConversion: taux, ageEntree: palier, tmi });
      diagnostics.push({
        label: `Attendre ${palier} ans figerait la fraction imposable à ${pct(fractionApres * 100)}.`,
        detail: `Elle est de ${pct(fraction * 100)} aujourd'hui, et elle ne bouge plus une fois la rente en service : le palier se verrouille à vie. Le gain serait de ${eur(renteApres.renteNette - r.renteNette)} nets par an, à taux de conversion inchangé, et l'assureur servira de toute façon un taux plus élevé à un rentier plus âgé.`,
        tone: "warn",
      });
    }
  }

  if (tauxEstime) {
    diagnostics.push({
      label: `Taux de conversion estimé à ${pct(taux * 100)}, faute de proposition.`,
      detail: `Calculé sur une espérance de vie d'environ ${Math.round(esperance)} ans et un taux technique de ${pct(tauxTechnique * 100)}. Les assureurs retiennent des tables prospectives plus longues : leur taux réel sera plus bas. C'est le chiffre à leur demander avant toute décision.`,
      tone: "warn",
    });
  } else if (theorique > 0) {
    const ecartTaux = ((taux - theorique) / theorique) * 100;
    diagnostics.push({
      label: ecartTaux < -5
        ? `Le taux proposé est ${pct(Math.abs(ecartTaux))} sous le taux théorique.`
        : "Le taux proposé se tient face au taux théorique.",
      detail: `${pct(taux * 100)} proposés contre ${pct(theorique * 100)} qu'une espérance de vie de ${Math.round(esperance)} ans et un taux technique de ${pct(tauxTechnique * 100)} justifieraient. L'écart couvre les chargements, la prudence de la table prospective et la marge : il n'est pas anormal, il se négocie ou se met en concurrence.`,
      tone: ecartTaux < -15 ? "warn" : "ok",
    });
  }

  if (retraitAnnuel > 0) {
    diagnostics.push({
      label: ecartRente >= 0
        ? `La rente sert ${eur(ecartRente)} de plus par an qu'un retrait programmé.`
        : `Un retrait programmé servirait ${eur(-ecartRente)} de plus par an.`,
      detail: `Un décumul du même capital sur ${Math.round(esperance)} ans à ${pct(tauxTechnique * 100)} donnerait ${eur(retraitAnnuel)} par an, mais s'ÉPUISE à cette échéance et laisse le solde aux héritiers en cas de décès prématuré. La rente, elle, ne s'arrête jamais et ne laisse rien. C'est un arbitrage entre longévité et transmission, pas un calcul de rendement.`,
      tone: "warn",
    });
  }

  if (avecReversion) {
    diagnostics.push({
      label: `La réversion à ${pct(tauxReversion * 100)} abaisse la rente.`,
      detail: `Servir la rente jusqu'au second décès allonge la durée d'engagement de l'assureur, qui la répercute sur le taux. C'est le prix de la protection du conjoint : à comparer au coût d'une prévoyance équivalente.`,
      tone: "ok",
    });
  }

  diagnostics.push({
    label: "Le capital est aliéné, la décision est irréversible.",
    detail: `Une fois la rente en service, les ${eur(capital)} ne peuvent plus être ni rachetés, ni transmis, ni mobilisés pour un imprévu. C'est ce que la rente achète : la certitude d'un revenu à vie. Ne convertir qu'une PART du capital laisse les deux portes ouvertes.`,
    tone: "bad",
  });

  return {
    kpis: [
      { label: "Rente nette mensuelle", value: eur(r.renteNette / 12), tone: "ok" as const },
      { label: "Rente brute annuelle", value: eur(r.renteBrute) },
      { label: "Taux de conversion", value: pct(taux * 100), tone: tauxEstime ? ("warn" as const) : undefined },
      { label: "Fraction imposable", value: pct(fraction * 100) },
      { label: "Impôt annuel", value: eur(r.ir + r.ps), tone: "bad" as const },
      {
        label: "Capital récupéré à",
        // Sans capital ni rente, le point mort est infini : il n'y a rien à
        // récupérer. On le dit, plutôt que d'imprimer « Infinity ans » sur un
        // document remis au client.
        value: Number.isFinite(agePointMort) ? `${Math.round(agePointMort)} ans` : "n.c.",
      },
    ],
    diagnostics,
    charts: [
      {
        type: "waterfall" as const,
        title: "De la rente brute à la rente nette",
        start: { label: "Rente brute", value: r.renteBrute },
        items: [
          { label: `Impôt sur le revenu (${pct(tmi * 100)})`, value: -r.ir },
          { label: `Prélèvements sociaux (${pct(PS_TAUX_MOBILIER * 100)})`, value: -r.ps },
        ],
        endLabel: "Rente nette",
      },
      {
        type: "progress" as const,
        title: "Le point mort face à l'espérance de vie",
        max: esperance,
        maxLabel: "Espérance de vie",
        items: [
          { label: "Années pour récupérer le capital (net)", value: Math.min(r.pointMortNet, esperance * 2) },
          { label: "Années d'arrérages bruts nécessaires", value: Math.min(r.pointMortBrut, esperance * 2) },
        ],
      },
    ],
    tables: [
      {
        title: "Rente ou retrait programmé",
        columns: ["Solution", "Revenu annuel brut", "Durée", "Au décès"],
        rows: [
          [
            "Rente viagère",
            eur(r.renteBrute),
            "À vie",
            avecReversion ? `Réversion à ${pct(tauxReversion * 100)}` : "Rien",
          ],
          [
            "Retrait programmé",
            eur(retraitAnnuel),
            `${Math.round(esperance)} ans, puis épuisé`,
            "Solde transmis",
          ],
        ],
        total: ["Écart annuel", eur(Math.abs(ecartRente)), "", ecartRente >= 0 ? "En faveur de la rente" : "En faveur du retrait"],
      },
      {
        title: "Fraction imposable selon l'âge d'entrée en service (art. 158-6 CGI)",
        columns: ["Âge au premier versement", "Fraction imposable"],
        rows: [
          ["Moins de 50 ans", "70 %"],
          ["De 50 à 59 ans", "50 %"],
          ["De 60 à 69 ans", "40 %"],
          ["70 ans et plus", "30 %"],
        ],
        total: [`Retenu à ${age} ans`, pct(fraction * 100)],
      },
    ],
    notes: [
      `Fraction imposable figée à ${pct(fraction * 100)} par l'âge au premier versement (${age} ans) : elle demeure invariable jusqu'au décès (BOI-RSA-PENS-30-20).`,
      `Impôt sur le revenu et prélèvements sociaux (${pct(PS_TAUX_MOBILIER * 100)}) assis sur la seule fraction imposable, jamais sur l'arrérage entier.`,
      tauxEstime
        ? `Taux de conversion ESTIMÉ à partir d'une espérance de vie d'environ ${Math.round(esperance)} ans et d'un taux technique de ${pct(tauxTechnique * 100)}. Les assureurs appliquent des tables prospectives (TGH05 / TGF05), plus longues : le taux réellement proposé sera inférieur.`
        : `Taux de conversion de ${pct(taux * 100)} tel que proposé. Le taux théorique de comparaison (${pct(theorique * 100)}) repose sur une table de population, plus courte qu'une table prospective d'assureur : l'écart n'est pas une marge nette.`,
      "Rente supposée constante : une rente revalorisée démarre plus bas et rattrape ensuite. Hors frais d'arrérages (0,5 à 3 % selon les contrats).",
      "Régime des rentes viagères à titre ONÉREUX. Une rente issue de versements PER déduits relève du régime des pensions (barème après abattement de 10 %), plus lourd : le simulateur PER traite ce cas.",
    ],
    // Aucune grandeur produite : l'âge d'entrée en service d'une rente n'est la
    // grandeur d'aucun autre simulateur, et le capital converti est aliéné, donc il ne devient le capital de départ de rien. Déclarer un
    // report ici ferait voyager une valeur qui n'a pas le même sens à l'arrivée.
    refs: ["Art. 158-6 CGI", "BOI-RSA-PENS-30-20"],
  };
}

const def: SimulateurDef = {
  id: "rente-viagere",
  title: "Rente viagère : convertir un capital",
  description:
    "Convertit un capital en rente à vie : rente nette après fiscalité des rentes à titre onéreux, âge de récupération du capital, comparaison avec un retrait programmé et avec le taux théorique.",
  category: "retraite",
  aliases: [
    "rente viagère",
    "convertir en rente",
    "sortie en rente",
    "capital ou rente",
    "taux de conversion",
    "revenu à vie",
    "arrérages",
    "rente à titre onéreux",
    "158-6",
    "combien de rente pour",
  ],
  related: ["retraite-deficit", "per-economie-impot", "epargne-capitalisation"],
  fields: [
    { key: "capital", semantic: "capital_initial", label: "Capital à convertir", type: "eur", default: 300_000, min: 0 },
    { key: "age", label: "Âge à la mise en service", type: "int", default: 65, min: 40, max: 95, help: "Fige la fraction imposable à vie (art. 158-6 CGI)." },
    {
      key: "sexe",
      label: "Table de mortalité",
      type: "enum",
      default: "h",
      options: [
        { value: "h", label: "Homme" },
        { value: "f", label: "Femme" },
      ],
      help: "Sert à estimer l'espérance de vie ; les tarifs d'assurance sont unisexes depuis 2012.",
    },
    {
      key: "taux_conversion",
      label: "Taux de conversion proposé",
      type: "pct",
      default: 0,
      min: 0,
      max: 20,
      required: false,
      help: "Rente annuelle pour 100 € de capital, tel qu'annoncé par l'assureur. Laisser vide pour une estimation.",
    },
    {
      key: "tmi",
      semantic: "tmi_pct",
      label: "Tranche marginale (TMI)",
      type: "pct",
      default: 30,
      min: 0,
      max: 100,
      help: "Appliquée à la seule fraction imposable de la rente.",
    },
    {
      key: "taux_technique",
      label: "Taux technique",
      type: "pct",
      default: 1,
      required: false,
      help: "Rendement retenu sur le capital pendant le service de la rente. Sert au taux théorique et au retrait programmé comparé.",
    },
    {
      key: "reversion",
      label: "Réversion au conjoint",
      type: "bool",
      default: false,
      required: false,
    },
    {
      key: "taux_reversion",
      label: "Taux de réversion",
      type: "pct",
      default: 60,
      min: 0,
      max: 100,
      required: false,
      showIf: (v) => v.reversion === true,
    },
    {
      key: "age_conjoint",
      label: "Âge du conjoint",
      type: "int",
      default: 63,
      min: 40,
      max: 95,
      required: false,
      showIf: (v) => v.reversion === true,
    },
  ],
  compute,
};

export default def;
