// Sujets hors périmètre du catalogue.
//
// Ne pas implémenter de simulateur ni de calcul sur ces sujets : IFI, droits de
// donation ou de succession, transmission, démembrement, quasi-usufruit et
// dispositifs associés. Une demande qui en parle n'ouvre aucun simulateur, n'en
// propose aucun et ne part pas au modèle : l'écran répond sobrement que le sujet
// n'est pas couvert.
//
// Les mots ne servent qu'à ÉCARTER la demande. Aucun module ne s'en sert pour
// calculer quoi que ce soit.

/** Minuscules, sans accent ni ponctuation (même forme que `match.normalize`). */
function aplatir(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Expressions entières, comparées sur la phrase aplatie et encadrée d'espaces. */
const EXPRESSIONS: readonly string[] = [
  // Impôt sur la fortune
  "ifi", "isf", "impot sur la fortune", "impot sur la fortune immobiliere",
  // Donation
  "donation", "donations", "donataire", "donataires", "donateur", "donateurs",
  "don manuel", "dons manuels", "donner",
  "je donne", "il donne", "elle donne", "on donne", "ils donnent", "elles donnent",
  "nous donnons", "vous donnez",
  // Succession et transmission
  "succession", "successions", "successoral", "successorale", "successoraux",
  "heritier", "heritiers", "heritiere", "heritieres", "leguer", "legue", "legs",
  "testament", "transmission", "transmissions", "transmettre",
  "dmtg", "droits de mutation", "titre gratuit", "clause beneficiaire",
  "dernier vivant", "regime matrimonial", "regimes matrimoniaux",
  "communaute universelle",
  // Démembrement de transmission
  "demembrement", "quasi usufruit", "usufruitier", "usufruitiere", "usufruit viager",
  "reserve d usufruit", "article 669", "art 669",
  // Dispositifs associés
  "dutreil", "preciput", "mecenat", "774 bis", "790 g", "990 i", "757 b",
];

/** La demande porte-t-elle sur un sujet que le catalogue ne chiffre pas ? */
export function horsCatalogue(text: string): boolean {
  const padded = ` ${aplatir(text)} `;
  return EXPRESSIONS.some((m) => padded.includes(` ${m} `));
}

/** Réponse de l'écran à une telle demande : sobre, sans nommer le sujet. */
export const NOTE_HORS_CATALOGUE =
  "Ce sujet n'est pas couvert par les simulateurs. Choisissez ci-dessous.";
