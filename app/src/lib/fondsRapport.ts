import { db } from "@/lib/db";
import { buildFondsDeck } from "@/lib/fondsPptx";
import { annualizeForType, annualizeCumul } from "@/lib/format";
import { fetchNavSeries, fetchCompositionByFund } from "@/lib/pdf/pdfData";
import { loadCharlieLogo, type DeckBranding } from "@/lib/pptx/serverBranding";

// Fabrication du rapport de fonds à partir des seuls ISIN. SOURCE UNIQUE.
//
// POURQUOI CE MODULE EXISTE. Cette mécanique vivait entièrement dans
// `app/api/rapport/pptx/route.ts`, mêlée à la garde de débit, à la télémétrie et à la
// réponse HTTP. Elle était donc inatteignable ailleurs, et c'est la raison pour laquelle
// un résultat de type `recherche` partait par mail SANS pièce jointe : le seul chemin qui
// savait fabriquer ce document était une route HTTP qu'on ne pouvait pas appeler depuis
// un travail planifié.
//
// Extraite ici, elle sert les deux appelants : la route, qui garde ce qui lui appartient
// (débit, journal, en-têtes), et `lib/resultatDeck`, qui refabrique le document promis à
// l'écran au moment de l'envoi du mail.
//
// 🛑 CE CHEMIN REJOUE DE VRAIES REQUÊTES. Contrairement aux decks de frais et
// d'allocation, qui repartent d'une présentation déjà calculée et stockée, le rapport de
// fonds réinterroge la base à chaque fabrication : fiche, cinq ans de VL, composition.
// Un fonds dont les données ont changé entre l'écran et le mail donnera donc un document
// LÉGÈREMENT différent de celui téléchargé. C'est assumé — stocker la présentation d'un
// rapport de fonds reviendrait à recopier les fiches complètes de vingt fonds dans une
// ligne de base.

/** Plafond partagé avec la route : un rapport porte au plus vingt fiches. */
export const MAX_ISINS = 20;

/**
 * Fabrique le deck. Rend `null` quand aucun ISIN ne correspond, ce qui laisse chaque
 * appelant décider : la route répond 404, l'envoi part avec le lien seul.
 *
 * Ne journalise rien et ne rend aucune réponse HTTP : ce qui relève du transport reste
 * chez l'appelant.
 */
export async function fabriquerRapportFonds(
  isinsRaw: string[],
  branding: DeckBranding,
): Promise<{ deck: Awaited<ReturnType<typeof buildFondsDeck>>; count: number } | null> {
  const isins = isinsRaw.map((s) => String(s).trim()).filter(Boolean).slice(0, MAX_ISINS);
  if (isins.length < 1) return null;

  const { data: funds, error } = await db
    .from("investissement_funds")
    .select("*")
    .in("isin", isins);

  if (error || !funds?.length) return null;

  // Conserver l'ordre de sélection + annualiser les perfs cumulées 3y/5y.
  //
  // 🛑 LES QUATRE LIGNES VONT ENSEMBLE. Le fonds et son indice de référence doivent être
  // annualisés de la même façon, sinon l'écart de réplication affiché sur la slide compare
  // un taux annuel à un cumul sur trois ans. Deux d'entre elles ont été oubliées à la
  // première écriture de ce module : `tsc` ne dit rien (les champs restent des nombres),
  // et le deck se serait fabriqué sans erreur avec un benchmark trois fois trop fort.
  const ordered = isins
    .map((isin) => funds.find((f) => f.isin === isin))
    .filter(Boolean)
    .map((f) => ({
      ...f,
      performance_3y: annualizeForType(f!.performance_3y, 3, f!.product_type),
      performance_5y: annualizeForType(f!.performance_5y, 5, f!.product_type),
      benchmark_perf_3y: annualizeCumul(f!.benchmark_perf_3y, 3),
      benchmark_perf_5y: annualizeCumul(f!.benchmark_perf_5y, 5),
    }));

  if (!ordered.length) return null;

  const orderedIsins = ordered.map((f) => f!.isin as string);
  const [series, composition] = await Promise.all([
    fetchNavSeries(orderedIsins, 5),
    fetchCompositionByFund(orderedIsins),
  ]);

  const logo = branding.logo ?? (await loadCharlieLogo());
  const deck = buildFondsDeck(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ordered as any,
    series,
    composition,
    logo,
    branding.accent ?? undefined,
    branding.orgName ?? undefined,
  );

  return { deck, count: ordered.length };
}
