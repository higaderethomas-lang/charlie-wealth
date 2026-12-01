// Bilan patrimonial 360° : synthèse de découverte. Agrège l'actif par grande
// classe, retranche le passif, donne le patrimoine net, la structure détaillée
// poste par poste et les ratios de diagnostic. Le « chapeau » qui oriente vers
// les autres simulateurs. 100 % déterministe.
//
// 🛑 L'impôt sur la fortune immobilière est hors périmètre : aucun indicateur,
// diagnostic, jauge, note ni référence ne s'y rapporte. Ne pas en ajouter.
//
// Principe de restitution : le CGP saisit neuf postes, il doit en revoir neuf.
// Une synthèse qui ne rend que « immobilier / financier » jette la granularité
// qu'on vient de lui demander, et ne vaut pas le temps de saisie.

import type { SimulateurDef, CalcValues, CalcDiagnostic } from "../types";
import { eur, pct, num } from "../types";

// Repères de diagnostic. Ordres de grandeur de place, pas des normes : ils
// servent à ouvrir la conversation, et sont annoncés comme tels en notes.
const ENDETTEMENT_ELEVE = 0.5;
const ENDETTEMENT_CONFORTABLE = 0.3;
const LIQUIDITE_FAIBLE = 0.03;
const LIQUIDITE_DORMANTE = 0.25;
const CONCENTRATION_FORTE = 0.7;

function part(x: number, total: number): number {
  return total > 0 ? (x / total) * 100 : 0;
}

function compute(v: CalcValues) {
  const rp = num(v, "residence_principale");
  const immoLocatif = num(v, "immobilier_locatif");
  const scpi = num(v, "scpi");
  const liquidites = num(v, "liquidites");
  const assuranceVie = num(v, "assurance_vie");
  const valeursMobilieres = num(v, "valeurs_mobilieres");
  const per = num(v, "epargne_retraite");
  const autres = num(v, "autres_actifs");
  const passifs = num(v, "passifs");

  const immo = rp + immoLocatif + scpi;
  const financier = liquidites + assuranceVie + valeursMobilieres + per;
  const actifBrut = immo + financier + autres;
  const patrimoineNet = actifBrut - passifs;
  const endettement = actifBrut > 0 ? passifs / actifBrut : 0;
  const partLiquide = actifBrut > 0 ? liquidites / actifBrut : 0;
  const partImmo = actifBrut > 0 ? immo / actifBrut : 0;
  // Régression 2026-08-10 : le passif dépassant l'actif (dettes sans actif
  // renseigné, ou actif très inférieur aux dettes) n'était pas traité comme un
  // cas à part. Avec un actif brut nul, `endettement` retombait à 0 par la
  // division protégée, et déclenchait à tort la branche « capacité disponible ».
  // Avec un actif non nul mais très inférieur au passif, le taux affichait un
  // pourcentage à six chiffres, correct mais illisible. Le patrimoine net
  // négatif est le signal pertinent dans les deux cas : on le traite à part,
  // sans essayer de faire parler un ratio qui n'a plus de sens économique.
  const insolvable = patrimoineNet < 0;

  // Détail poste par poste : tout ce que le CGP a saisi, groupé par masse.
  const postes = [
    { label: "Résidence principale", value: rp, groupe: "Immobilier" },
    { label: "Immobilier locatif", value: immoLocatif, groupe: "Immobilier" },
    { label: "SCPI / pierre papier", value: scpi, groupe: "Immobilier" },
    { label: "Liquidités", value: liquidites, groupe: "Financier" },
    { label: "Assurance-vie", value: assuranceVie, groupe: "Financier" },
    { label: "Valeurs mobilières", value: valeursMobilieres, groupe: "Financier" },
    { label: "Épargne retraite (PER)", value: per, groupe: "Financier" },
    { label: "Autres actifs", value: autres, groupe: "Autres" },
  ].filter((p) => p.value > 0);

  const repartition = [
    { label: "Immobilier", value: immo },
    { label: "Financier", value: financier },
    { label: "Autres", value: autres },
  ].filter((r) => r.value > 0);

  // Détail de la poche financière : le réflexe du conseiller après la vue
  // globale — où dort l'épargne, qu'est-ce qui est déjà investi.
  const repartitionFinancier = [
    { label: "Liquidités", value: liquidites },
    { label: "Assurance-vie", value: assuranceVie },
    { label: "Valeurs mobilières", value: valeursMobilieres },
    { label: "Épargne retraite", value: per },
  ].filter((r) => r.value > 0);

  // ── Diagnostic ────────────────────────────────────────────────────────────
  const diagnostics: CalcDiagnostic[] = [];

  if (actifBrut > 0 && partImmo > CONCENTRATION_FORTE) {
    diagnostics.push({
      label: "Patrimoine concentré sur l'immobilier.",
      detail: `${pct(partImmo * 100)} de l'actif brut. Diversifier vers des actifs financiers liquides réduit l'exposition au marché local et facilite les arbitrages.`,
      tone: "warn",
    });
  } else if (financier > 0 && immo > 0) {
    diagnostics.push({
      label: "Répartition équilibrée entre pierre et financier.",
      detail: `${pct(partImmo * 100)} d'immobilier pour ${pct(part(financier, actifBrut))} de financier.`,
      tone: "ok",
    });
  }

  if (actifBrut > 0 && partLiquide < LIQUIDITE_FAIBLE) {
    diagnostics.push({
      label: "Épargne de précaution mince.",
      detail: `${eur(liquidites)} de liquidités, soit ${pct(partLiquide * 100)} du patrimoine. Un imprévu obligerait à arbitrer dans l'urgence.`,
      tone: "bad",
    });
  } else if (partLiquide > LIQUIDITE_DORMANTE) {
    diagnostics.push({
      label: "Liquidités importantes, peu rémunérées.",
      detail: `${eur(liquidites)} restent sur des supports courts. Une partie peut rejoindre une enveloppe capitalisante sans toucher au matelas de sécurité.`,
      tone: "warn",
    });
  }

  if (insolvable) {
    diagnostics.push({
      label: "Le passif dépasse l'actif.",
      detail: `${eur(passifs)} de dettes pour ${eur(actifBrut)} d'actif : patrimoine net de ${eur(patrimoineNet)}. Le désendettement prime sur tout nouvel investissement.`,
      tone: "bad",
    });
  } else if (passifs > 0) {
    const eleve = endettement > ENDETTEMENT_ELEVE;
    diagnostics.push({
      label: eleve
        ? "Endettement élevé."
        : endettement < ENDETTEMENT_CONFORTABLE
          ? "Capacité d'endettement disponible."
          : "Endettement maîtrisé.",
      detail: eleve
        ? `${eur(passifs)} de dettes pour ${eur(actifBrut)} d'actif. Le désendettement prime sur un nouvel investissement.`
        : `${eur(passifs)} de dettes pour ${eur(actifBrut)} d'actif. L'effet de levier reste mobilisable pour un projet locatif.`,
      tone: eleve ? "warn" : "ok",
    });
  }

  if (per === 0) {
    diagnostics.push({
      label: "Aucune épargne retraite dédiée.",
      detail:
        "Un PER ouvrirait une déduction du revenu imposable, d'autant plus utile que la tranche marginale est haute.",
      tone: "warn",
    });
  }

  return {
    kpis: [
      {
        label: "Patrimoine net",
        value: eur(patrimoineNet),
        tone: insolvable ? ("bad" as const) : undefined,
},
      {
        label: "Actif brut",
        value: eur(actifBrut),
      },
      {
        label: "Taux d'endettement",
        // Un pourcentage n'a plus de sens de lecture une fois le passif
        // supérieur à l'actif (ratio à six chiffres, ou 0 % par division
        // protégée si l'actif est nul) : le patrimoine net négatif est le
        // signal qui compte, on l'affiche à la place.
        value: insolvable ? "Passif > actif" : pct(endettement * 100),
        tone:
          insolvable || endettement > ENDETTEMENT_ELEVE
            ? ("bad" as const)
            : endettement > ENDETTEMENT_CONFORTABLE
              ? ("warn" as const)
              : undefined,
},
      {
        label: "Part immobilière",
        value: pct(partImmo * 100),
        tone: partImmo > CONCENTRATION_FORTE ? ("warn" as const) : undefined,
      },
      {
        label: "Épargne disponible",
        value: eur(liquidites),
        tone:
          partLiquide < LIQUIDITE_FAIBLE
            ? ("bad" as const)
            : partLiquide > LIQUIDITE_DORMANTE
              ? ("warn" as const)
              : ("ok" as const),
      },
    ],
    diagnostics,
    charts: [
      ...(repartition.length > 0
        ? [{ type: "donut" as const, title: "Grandes masses", items: repartition }]
        : []),
      // Le détail financier n'apparaît que s'il apporte une lecture (2 poches
      // au moins) : un camembert à une part ne dit rien de plus que son titre.
      ...(repartitionFinancier.length >= 2
        ? [{ type: "donut" as const, title: "Détail du patrimoine financier", items: repartitionFinancier }]
        : []),
      ...(postes.length > 0
        ? [
            {
              type: "progress" as const,
              title: "Détail par poste",
              items: postes.map((p) => ({ label: p.label, value: p.value })),
            },
          ]
        : []),
    ],
    tables: [
      {
        title: "Actif et passif, poste par poste",
        columns: ["Poste", "Catégorie", "Montant", "Part de l'actif"],
        rows: [
          ...postes.map((p) => [p.label, p.groupe, eur(p.value), pct(part(p.value, actifBrut))]),
          ...(passifs > 0
            ? [["Dettes en cours", "Passif", `− ${eur(passifs)}`, `− ${pct(part(passifs, actifBrut))}`]]
            : []),
        ],
        total: ["Patrimoine net", "", eur(patrimoineNet), ""],
      },
    ],
    // Notes en style télégraphique : ce sont des réserves techniques, pas un
    // commentaire. Le commentaire vit dans les diagnostics.
    notes: [
      "Repères de diagnostic indicatifs, pas des normes réglementaires.",
      "Synthèse de découverte, à affiner par enveloppe.",
    ],
    // La donnée circule : l'épargne MOBILISABLE (liquidités + valeurs mobilières
    // — l'assurance-vie et le PER restent où ils sont, les sortir a un coût)
    // devient le capital de départ des simulateurs suivants et le montant que
    // « Aller plus loin » emmène vers le comparateur d'enveloppes. Le bilan est
    // la première étape du déroulé CGP : sans ce chiffre, elle ne mène nulle part.
    produced: {
      capital_initial: liquidites + valeursMobilieres,
    },
  };
}

const def: SimulateurDef = {
  id: "bilan-patrimonial",
  title: "Bilan patrimonial",
  description:
    "Synthèse du patrimoine : actif par grande classe, passif, patrimoine net et répartition.",
  category: "patrimoine",
  aliases: [
    "bilan patrimonial",
    "patrimoine net",
    "vue 360",
    "actif passif",
    "situation patrimoniale",
    "combien vaut mon patrimoine",
    "répartition patrimoine",
  ],
  related: ["comparateur-enveloppes", "retraite-deficit"],
  fields: [
    { key: "residence_principale", default: 400_000, label: "Résidence principale", type: "eur", required: false, min: 0 },
    { key: "immobilier_locatif", label: "Immobilier locatif", type: "eur", default: 250_000, required: false, min: 0 },
    { key: "scpi", label: "SCPI / pierre papier", type: "eur", default: 0, required: false, min: 0 },
    { key: "liquidites", default: 30_000, label: "Liquidités (livrets, comptes)", type: "eur", required: false, min: 0 },
    { key: "assurance_vie", default: 150_000, label: "Assurance-vie", type: "eur", required: false, min: 0 },
    { key: "valeurs_mobilieres", default: 80_000, label: "Valeurs mobilières (PEA, compte-titres)", type: "eur", required: false, min: 0 },
    { key: "epargne_retraite", default: 0, label: "Épargne retraite (PER)", type: "eur", required: false, min: 0 },
    { key: "autres_actifs", label: "Autres actifs", type: "eur", default: 0, required: false, min: 0 },
    { key: "passifs", default: 180_000, label: "Passifs (crédits restant dus)", type: "eur", required: false, min: 0 },
  ],
  // Chaque ligne peut légitimement valoir zéro — « pas d'assurance-vie », « pas
  // de dettes ». Mais un bilan dont TOUT vaut zéro affichait « Patrimoine net :
  // 0 € » sur un écran auquel personne n'avait touché : rien d'inventé, mais un
  // résultat sur un dossier inexistant.
  incomplet(v: CalcValues) {
    const postes = [
      "residence_principale", "immobilier_locatif", "scpi", "liquidites",
      "assurance_vie", "valeurs_mobilieres", "epargne_retraite", "autres_actifs",
      "passifs",
    ];
    const total = postes.reduce((a, k) => a + Math.abs(num(v, k)), 0);
    return total > 0 ? null : "Renseignez au moins un poste du patrimoine.";
  },
  compute,
};

export default def;
