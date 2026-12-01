import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { CorrelationCard } from "@/components/portfolio/CorrelationCard";

// Le verdict de diversification ne se lit pas sur les corrélations MESURÉES seules :
// sur quatre assureurs, il affichait « Bien diversifié » QUATRE fois sur quatre (moyennes de 0,047 à 0,269). Un indicateur qui dit toujours la
// même chose n'informe pas.
//
// Cause : un Pearson estimé sur trois ans de relevés hebdomadaires ressort trop
// bas. 0,047 entre cinq fonds actions/diversifiés est financièrement
// indéfendable — le réel tourne entre 0,3 et 0,7. Avec les estimateurs
// robustes, le moteur ne s'en sert d'ailleurs pas pour la covariance : il les rétrécit vers les priors de classe.
//
// Correctif : le verdict lit la corrélation RETENUE par le moteur. Les seuils
// 0,3 / 0,6 ne bougent pas — ce sont des repères financiers lisibles, c'était
// l'estimation qui était biaisée, pas l'échelle. Effet mesuré : Generali Vie
// (0,167 → 0,315) et Suravenir (0,269 → 0,392) passent en « Correcte ».
//
// 🛑 Le parcours « analyser » n'a pas de shrinkage disponible : sans la prop, on
// retombe volontairement sur la mesurée (comportement d'origine préservé).

const noms = ["Fonds A", "Fonds B", "Fonds C"];
// Moyenne mesurée volontairement basse (0,10) : seule la prop doit décider.
const matrice = [
  [1, 0.1, 0.1],
  [0.1, 1, 0.1],
  [0.1, 0.1, 1],
];

describe("verdict de diversification", () => {
  it("se lit sur la corrélation robuste quand elle est fournie", () => {
    // 0,42 robuste > seuil 0,3 → « Correcte », alors que la mesurée (0,10)
    // aurait dit « Bien diversifié ».
    const { container } = render(
      <CorrelationCard names={noms} matrix={matrice} robustAverage={0.42} />,
    );
    expect(container.textContent).toContain("Correcte");
    expect(container.textContent).not.toContain("Bien diversifié");
  });

  it("affiche la moyenne robuste, celle qui justifie le verdict", () => {
    const { container } = render(
      <CorrelationCard names={noms} matrix={matrice} robustAverage={0.42} />,
    );
    expect(container.textContent).toContain("0,42");
  });

  // La note de méthode sous la matrice (« Corrélations mesurées sur l'historique
  // commun… ») n'est pas affichée : un paragraphe explicatif sous un tableau déjà
  // replié, que le principe 2 interdit. Elle n'apparaît dans AUCUN des deux cas, écart marqué compris.
  it("ne commente plus la matrice, quel que soit l'écart", () => {
    const ecartMarque = render(
      <CorrelationCard names={noms} matrix={matrice} robustAverage={0.42} />,
    );
    expect(ecartMarque.container.textContent).not.toContain("mesurées");
    // Le verdict et le chiffre qui le porte restent affichés, eux.
    expect(ecartMarque.container.textContent).toContain("0,42");
    ecartMarque.unmount();

    const ecartInvisible = render(
      <CorrelationCard names={noms} matrix={matrice} robustAverage={0.14} />,
    );
    expect(ecartInvisible.container.textContent).not.toContain("mesurées");
    expect(ecartInvisible.container.textContent).toContain("Bien diversifié");
  });

  it("retombe sur la corrélation mesurée quand aucune robuste n'est fournie", () => {
    // Parcours « analyser » : comportement d'origine, inchangé.
    const { container } = render(<CorrelationCard names={noms} matrix={matrice} />);
    expect(container.textContent).toContain("Bien diversifié");
    expect(container.textContent).toContain("0,10");
  });

  it("garde le verdict le plus sévère au-delà de 0,6", () => {
    const { container } = render(
      <CorrelationCard names={noms} matrix={matrice} robustAverage={0.75} />,
    );
    expect(container.textContent).toContain("Concentration élevée");
  });

  it("ne casse pas quand la robuste est nulle (aucun historique commun)", () => {
    const { container } = render(
      <CorrelationCard names={noms} matrix={matrice} robustAverage={null} />,
    );
    expect(container.textContent).toContain("Bien diversifié");
  });
});
