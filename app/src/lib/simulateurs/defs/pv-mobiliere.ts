// Plus-values mobilières & dividendes : arbitrage PFU vs option barème
// (art. 200 A CGI). Le PFU vaut 31,4 % depuis la LFSS 2026 (12,8 % d'IR +
// 18,6 % de PS), et non plus 30 % : le calcul l'avait suivi, les libellés non.
// Le barème gagne surtout à TMI basse (0 / 11 %) ou avec
// l'abattement de 40 % sur dividendes / l'abattement pour durée (titres pré-2018).
// Barèmes et logique dans fiscal.ts. 100 % déterministe.

import type { SimulateurDef, CalcValues, CalcDiagnostic } from "../types";
import { eur, pct, num, str, bool } from "../types";
import { pfuVsBareme, abattementDureeMobiliere } from "../fiscal";

function compute(v: CalcValues) {
  const montant = num(v, "montant");
  const type = (str(v, "type") || "pv") as "pv" | "dividende";
  const tmi = num(v, "tmi") / 100;
  const titresPre2018 = bool(v, "titres_pre_2018");
  const dureeDetention = num(v, "duree_detention");

  const abattementDuree =
    type === "pv" && titresPre2018 ? abattementDureeMobiliere(dureeDetention) : 0;
  const r = pfuVsBareme({ montant, type, tmi, abattementDuree });

  const gainNetPfu = montant - r.pfu;
  const gainNetBareme = montant - r.bareme;

  const notes = [
    `PFU : ${eur(montant)} × 31,4 % (12,8 % d'IR + 18,6 % de prélèvements sociaux, taux relevé au 1ᵉʳ janvier 2026) = ${eur(r.pfu)}.`,
    type === "dividende"
      ? `Barème : abattement de 40 % sur le dividende, IR à ${pct(tmi * 100)} + PS 18,6 %, moins la CSG déductible (${eur(r.detailBareme.csgEconomie)}).`
      : `Barème : IR à ${pct(tmi * 100)}${abattementDuree > 0 ? ` après abattement de ${pct(abattementDuree * 100)} pour durée de détention` : ""} + PS 18,6 %, moins la CSG déductible.`,
    "L'option barème est GLOBALE (elle s'applique à tous les revenus de capitaux de l'année).",
    "Prélèvements sociaux dus dans les deux cas ; l'abattement pour durée ne réduit que l'IR (titres acquis avant 2018).",
    "Prélèvements sociaux à 18,6 % depuis le 1ᵉʳ janvier 2026 (CSG portée à 10,6 %). L'assurance-vie, elle, reste à 17,2 % : à performance égale, l'écart de 1,4 point joue en sa faveur.",
  ];

  const impotRetenu = r.meilleur === "pfu" ? r.pfu : r.bareme;
  const netRetenu = montant - impotRetenu;
  const tauxReel = montant > 0 ? (impotRetenu / montant) * 100 : 0;

  const diagnostics: CalcDiagnostic[] = [
    {
      label: r.meilleur === "pfu" ? "Le PFU est plus avantageux." : "L'option barème est plus avantageuse.",
      detail: `${eur(r.ecart)} d'écart entre les deux régimes. Le client conserve ${eur(netRetenu)} sur ${eur(montant)}, soit un prélèvement réel de ${pct(tauxReel)}.`,
      tone: "ok",
    },
    {
      label: "L'option barème engage toute l'année.",
      detail: "Elle s'applique à l'ensemble des revenus de capitaux mobiliers du foyer, pas à cette seule opération. L'arbitrage se fait sur le total, une fois tous les revenus connus.",
      tone: "warn",
    },
  ];

  if (type === "dividende") {
    diagnostics.push({
      label: "L'abattement de 40 % ne joue qu'au barème.",
      detail: `Il réduit l'assiette d'IR de ${eur(montant * 0.4)}, sans effet sur les prélèvements sociaux, dus sur la totalité dans les deux cas.`,
      tone: "ok",
    });
  }

  if (abattementDuree > 0) {
    diagnostics.push({
      label: `Abattement de ${pct(abattementDuree * 100)} pour durée de détention.`,
      detail: `Réservé aux titres acquis avant 2018 et à l'option barème : il réduit l'IR de ${eur(montant * abattementDuree * tmi)}, jamais les prélèvements sociaux.`,
      tone: "ok",
    });
  }

  if (tmi <= 0.11) {
    diagnostics.push({
      label: "TMI basse : le barème mérite l'examen.",
      detail: `À ${pct(tmi * 100)}, l'imposition au barème passe souvent sous le taux forfaitaire de 12,8 % du PFU.`,
      tone: "ok",
    });
  }

  return {
    kpis: [
      {
        label: "Régime le plus favorable",
        value: r.meilleur === "pfu" ? "PFU" : "Barème",
        tone: "ok" as const,
      },
      {
        label: "Impôt à payer",
        value: eur(impotRetenu),
      },
      {
        label: "Net conservé",
        value: eur(netRetenu),
        tone: "ok" as const,
      },
      {
        label: "Impôt au PFU (31,4 %)",
        value: eur(r.pfu),
        tone: r.meilleur === "pfu" ? ("ok" as const) : ("bad" as const),
      },
      {
        label: "Impôt au barème",
        value: eur(r.bareme),
        tone: r.meilleur === "bareme" ? ("ok" as const) : ("bad" as const),
      },
    ],
    diagnostics,
    charts: [
      {
        type: "bar" as const,
        title: "Montant net après impôt",
        items: [
          { label: "PFU", value: gainNetPfu },
          { label: "Barème", value: gainNetBareme },
        ],
      },
      {
        type: "progress" as const,
        title: "Impôt comparé, par régime",
        items: [
          { label: "PFU (31,4 %)", value: r.pfu },
          { label: "Option barème", value: r.bareme },
        ],
      },
    ],
    tables: [
      {
        title: "Comparaison des deux régimes",
        columns: ["Régime", "Impôt", "Net conservé", "Taux réel"],
        rows: [
          ["PFU (31,4 %)", eur(r.pfu), eur(gainNetPfu), pct(montant > 0 ? (r.pfu / montant) * 100 : 0)],
          ["Option barème", eur(r.bareme), eur(gainNetBareme), pct(montant > 0 ? (r.bareme / montant) * 100 : 0)],
        ],
        total: [r.meilleur === "pfu" ? "PFU retenu" : "Barème retenu", eur(impotRetenu), eur(netRetenu), pct(tauxReel)],
      },
    ],
    notes,
    refs: ["Art. 200 A CGI", "Art. 158 CGI"],
  };
}

const def: SimulateurDef = {
  id: "pv-mobiliere",
  title: "Plus-values mobilières : PFU ou barème",
  description:
    "Arbitrage entre le prélèvement forfaitaire unique (31,4 %) et l'option barème pour une plus-value de cession ou un dividende, selon la tranche marginale.",
  category: "fiscalite",
  aliases: [
    "plus-value mobilière",
    "PFU",
    "flat tax",
    "dividende fiscalité",
    "barème ou PFU",
    "cession de titres",
    "prélèvement forfaitaire unique",
  ],
  related: ["impot-revenu"],
  fields: [
    { key: "montant", label: "Montant de la plus-value / du dividende", type: "eur", default: 20_000, min: 0 },
    {
      key: "type",
      label: "Nature",
      type: "enum",
      default: "pv",
      options: [
        { value: "pv", label: "Plus-value de cession" },
        { value: "dividende", label: "Dividende" },
      ],
    },
    {
      key: "tmi",
      semantic: "tmi_pct",
      label: "Tranche marginale (TMI)",
      type: "pct",
      default: 30,
      min: 0,
      max: 100,
      help: "Taux de la tranche la plus haute du foyer (voir le simulateur IR).",
    },
    {
      key: "titres_pre_2018",
      label: "Titres acquis avant 2018",
      type: "bool",
      default: false,
      showIf: (v) => v.type === "pv",
      help: "Ouvre l'abattement pour durée de détention (option barème).",
    },
    {
      key: "duree_detention",
      label: "Durée de détention (années)",
      type: "int",
      min: 0,
      max: 40,
      showIf: (v) => v.type === "pv" && v.titres_pre_2018 === true,
      help: "Abattement de 50 % de 2 à 8 ans, 65 % au-delà.",
    },
  ],
  compute,
};

export default def;
