import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fmtYears } from "@/lib/format";

// Garde structurel plutôt que test de rendu.
//
// Le point décimal anglais revient facilement : graphique de VL (« +75.1% »), carte
// composition (« 4.9% »), infobulles (« 123.4 »), Sharpe (« 1.64 »). Chaque fois, un
// nombre au point décimal atterrit à quelques centimètres d'un « +22,4 % » de la même
// carte.
//
// Corriger les occurrences une par une ne tient pas : un test de rendu par
// composant n'attrape que le composant qu'on a pensé à tester, et le défaut
// revient par le suivant. Ce test vérifie la RÈGLE sur toute la surface UI :
// tout `toFixed` qui produit du texte affiché doit passer par un formateur
// français (`nf`/`nf1`/`nf2`/`pct`) ou convertir explicitement le séparateur.
//
// Ajouter une entrée à `TOLERES` est un acte délibéré : il faut dire pourquoi
// ce `toFixed`-là ne produit pas de texte lu par un humain.

const RACINE = join(__dirname, "..");

// `toFixed` légitimes : ils ne rendent pas de nombre à l'écran.
const TOLERES: { fichier: string; raison: string }[] = [
  {
    fichier: "components/screener/SelectionBar.tsx",
    raison:
      "export CSV, pas un écran : l'en-tête et le séparateur du fichier sont un " +
      "contrat avec le tableur de l'utilisateur, pas de la copie d'interface.",
  },
  {
    fichier: "components/portfolio/MarkowitzChart.tsx",
    raison: "coordonnées d'un chemin SVG (attribut `d`), jamais lues comme un nombre.",
  },
  {
    fichier: "components/portfolio/StudioResults.tsx",
    raison: "toFixed(0) : entier par construction, aucune décimale donc aucun séparateur.",
  },
  {
    fichier: "components/fund/NavChart.tsx",
    raison:
      "parseFloat(x.toFixed(2)) : arrondi NUMÉRIQUE d'une série avant tracé, " +
      "le rendu passe ensuite par les formateurs.",
  },
  {
    fichier: "lib/optimizer.ts",
    raison:
      "deux toFixed(0) sur des pourcentages de plafond (« relevé à 25% ») : " +
      "entiers par construction, donc aucun séparateur décimal à franciser.",
  },
];

function fichiersUi(dossier: string, acc: string[] = []): string[] {
  for (const entree of readdirSync(dossier)) {
    const chemin = join(dossier, entree);
    if (statSync(chemin).isDirectory()) {
      if (entree === "test" || entree === "node_modules") continue;
      fichiersUi(chemin, acc);
    } else if (/\.tsx?$/.test(entree) && !/\.test\.tsx?$/.test(entree)) {
      acc.push(chemin);
    }
  }
  return acc;
}

describe("séparateur décimal français dans toute l'interface", () => {
  it("n'affiche aucun nombre formaté par toFixed sans conversion", () => {
    const tolere = new Set(TOLERES.map((t) => t.fichier));
    const fautifs: string[] = [];

    // `lib/` est balayé aussi, pas seulement `components/` et `app/` : les
    // générateurs de documents y vivent, et un « 1.07 % » dans un deck PowerPoint
    // remis au client jurerait avec les « 22,4 % » du même deck.
    for (const chemin of fichiersUi(join(RACINE, "components"))
      .concat(fichiersUi(join(RACINE, "app")))
      .concat(fichiersUi(join(RACINE, "lib")))) {
      const relatif = chemin.slice(RACINE.length + 1);
      if (tolere.has(relatif)) continue;

      const lignes = readFileSync(chemin, "utf8").split("\n");
      lignes.forEach((ligne, i) => {
        const code = ligne.replace(/\/\/.*$/, "").replace(/\{?\/\*.*?\*\/\}?/g, "");
        if (!code.includes(".toFixed(")) return;
        if (code.includes('replace(".", ",")')) return; // conversion explicite
        fautifs.push(`${relatif}:${i + 1} → ${ligne.trim()}`);
      });
    }

    expect(fautifs, `toFixed non converti (utiliser nf/nf1/nf2/pct) :\n${fautifs.join("\n")}`)
      .toEqual([]);
  });

  it("formate l'ancienneté par fmtYears, pas par interpolation brute", () => {
    // `${v} ans` écrivait « 11.8 ans » dans la modale de comparaison et le
    // tiroir d'aperçu — la valeur sort de la base en flottant. Cas non couvert
    // par le balayage ci-dessus : il n'y a pas de `toFixed`, juste un nombre
    // jeté dans un gabarit. Les trois écrans passent maintenant par fmtYears.
    // ` ` : espace fine insécable, convention typographique du produit
    // (six occurrences dans lib/format.ts). Écrite en échappement ici — le
    // caractère brut est invisible dans le source et se perd à la relecture.
    expect(fmtYears(11.8)).toBe("11,8\u202fans");
    expect(fmtYears(12)).toBe("12,0\u202fans");
    expect(fmtYears(null)).toBeNull();

    for (const fichier of [
      "components/screener/ComparisonModal.tsx",
      "components/screener/FundPreviewDrawer.tsx",
      "app/(app)/fonds/[isin]/FundSheetClient.tsx",
    ]) {
      const source = readFileSync(join(RACINE, fichier), "utf8");
      expect(source, `${fichier} doit passer par fmtYears`).toContain("fmtYears");
      expect(source, `${fichier} interpole encore l'ancienneté à la main`)
        .not.toMatch(/\$\{[^}]*track_record_years[^}]*\}\s*ans/);
    }
  });

  it("garde la liste des tolérés justifiée et à jour", () => {
    // Un fichier toléré qui n'a plus de toFixed doit sortir de la liste,
    // sinon elle couvre à terme des cas qu'elle n'a jamais examinés.
    for (const { fichier, raison } of TOLERES) {
      const source = readFileSync(join(RACINE, fichier), "utf8");
      expect(source, `${fichier} n'a plus de toFixed : le retirer de TOLERES`)
        .toContain(".toFixed(");
      expect(raison.length).toBeGreaterThan(30);
    }
  });
});
