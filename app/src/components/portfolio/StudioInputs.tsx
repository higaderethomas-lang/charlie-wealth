"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SESSION_KEY, type SelectedFund } from "@/components/SelectionProvider";
import { Card } from "@/components/ui/Card";
import { Btn } from "@/components/ui/Btn";
import { PromptBox } from "@/components/ui/PromptBox";
import { EXEMPLES_PORTEFEUILLE } from "@/lib/promptExamples";
import { ArrowRight } from "@/components/ui/icons";
import { Workbench, BlockHeader } from "@/components/ui/Workbench";
import { ClientProfileForm } from "@/components/profile/ClientProfileForm";
import { PortfolioSpecForm } from "@/components/portfolio/PortfolioSpecForm";
import { useUniverseOptions } from "@/components/portfolio/UniversePicker";
import { usePortfolioStudio } from "@/components/portfolio/PortfolioStudioContext";
import { LienDeposerFonds } from "@/components/screener/BaseVideEtat";
import { BASE_VIDE_PORTEFEUILLE } from "@/lib/baseVide";
import { ChoixContrat } from "@/components/portfolio/ChoixContrat";
import { capitalize, decodeHtml } from "@/lib/format";
import {
  contractShortLabel,
  contractsFromQuery,
  isSpecActive,
  resolveContractNames,
  resolveInsurerNames,
  type PortfolioSpec,
} from "@/lib/portfolioSpec";

// Onglet Portefeuille : l'atelier de construction. La forme (titre, zone de
// demande, blocs à mt-10) vient de `Workbench`, le gabarit partagé des cinq
// onglets de travail — cet écran en a été la référence, il ne la redéfinit plus.
//
// Dessous, deux blocs de même poids et indépendants : le profil client (pour QUI
// on construit) et le portefeuille (CE QU'ON construit). On peut n'en remplir
// qu'un, l'autre, les deux, ou aucun — tout dire dans la zone de texte suffit,
// elle remplit les deux blocs et lance la construction.
//
// « Construire » est présent dans CHACUN des trois blocs, en tête : on lance
// depuis là où on vient de régler, sans redescendre en pied de page.

export function StudioInputs() {
  const router = useRouter();
  const {
    spec, setSpec, resetSpec, resetAll, hasWork, cabinet, cabinetPolicy, profile, gamme, perimetre,
    included, setIncluded, includeFund, unreferencedIsins, source, linesIsins,
    onProfileChange, profilePatch,
    brief, setBrief, briefBusy, briefError, briefNotice, runBrief,
    busy, errorMsg, compute, hydrated,
  } = usePortfolioStudio();

  const universe = useUniverseOptions();

  // Import des fonds sélectionnés au screener : la barre de sélection redirige
  // vers /portefeuille/construire?isins=… . On lit ces ISIN une seule fois au
  // montage, on les impose au portefeuille (nom récupéré depuis la sélection
  // stockée, repli sur l'ISIN), puis on nettoie l'URL pour qu'un rafraîchissement
  // ne réimporte pas. Lecture directe du sessionStorage (et non du contexte de
  // sélection) : les noms sont dispo tout de suite, sans dépendre de l'ordre de
  // montage des effets.
  const importedRef = useRef(false);
  useEffect(() => {
    if (importedRef.current) return;
    importedRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const raw = params.get("isins");
    if (!raw) return;
    const isins = raw.split(",").map((s) => s.trim()).filter(Boolean);
    if (isins.length) {
      let nameByIsin = new Map<string, string>();
      try {
        const saved = sessionStorage.getItem(SESSION_KEY);
        if (saved) {
          const list = JSON.parse(saved) as SelectedFund[];
          nameByIsin = new Map(list.map((f) => [f.isin, f.name]));
        }
      } catch {}
      // `true` : ces supports viennent d'une navigation explicite, ils
      // survivent à la table rase d'une demande écrite (cf. includeFund).
      isins.forEach((isin) => includeFund(isin, nameByIsin.get(isin) ?? isin, true));
    }
    params.delete("isins");
    const qs = params.toString();
    window.history.replaceState(null, "", window.location.pathname + (qs ? `?${qs}` : ""));
  }, [includeFund]);

  // Contrats DISTRIBUÉS seulement : un partenariat suspendu garde sa convention
  // dans « Mon cabinet » mais n'a plus à être proposé ici.
  const cabinetKeys = new Set(cabinet.contracts.filter((c) => c.active).map((c) => c.key));
  const preferredKeys = new Set(
    cabinet.contracts.filter((c) => c.active && c.preferred).map((c) => c.key),
  );

  // Au moins un support imposé n'est pas référencé dans le contrat courant :
  // la génération est bloquée tant qu'il n'est pas retiré.
  const hasUnreferenced = included.some((f) => unreferencedIsins.has(f.isin));

  /**
   * Noms d'assureurs et de contrats cités dans la demande → clés du référentiel.
   * Le modèle rend ce qu'il a lu (« chez Generali ») ; seul l'écran connaît la
   * base. Un nom qui ne correspond à rien est abandonné : mieux vaut un univers
   * libre qu'un contrat inventé.
   */
  const resolveSpec = useCallback(
    (s: Partial<PortfolioSpec>): Partial<PortfolioSpec> => {
      const out = { ...s };
      if (s.insurers) out.insurers = resolveInsurerNames(s.insurers, universe.insurers);
      if (s.contracts) {
        out.contracts = resolveContractNames(
          s.contracts,
          universe.contracts,
          out.insurers ?? spec.insurers,
        );
        // Un contrat cité sans son assureur : on remonte l'assureur pour que le
        // bloc Portefeuille affiche le contrat là où le conseiller ira le chercher.
        const owners = out.contracts.map((k) => k.split("::")[0] ?? "").filter(Boolean);
        out.insurers = [...new Set([...(out.insurers ?? spec.insurers), ...owners])];
      }
      return out;
    },
    [universe.insurers, universe.contracts, spec.insurers],
  );

  /**
   * Demande écrite ailleurs : /portefeuille?q=<phrase> (landing).
   * On la remet dans la zone de texte, on en tire le profil et les réglages,
   * et on s'arrête là : le CGP voit ce qui a été compris avant de construire.
   *
   * Comme toute demande, elle fait table rase avant de remplir (cf.
   * lib/dossier) : le conseiller n'a même pas vu cet écran, y retrouver les
   * réglages d'un autre sujet lui montrerait un dossier qu'il n'a pas écrit.
   *
   * On attend que l'univers soit chargé. Les noms cités (« chez Generali »)
   * ne se rattachent au référentiel qu'une fois les listes en main : partir
   * avant, c'est perdre l'assureur en silence. Une erreur de chargement ne
   * bloque pas — le reste de la demande vaut mieux que rien.
   */
  const briefFromUrl = useRef(false);
  useEffect(() => {
    if (briefFromUrl.current || universe.status === "loading") return;
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q")?.trim();
    briefFromUrl.current = true;
    if (!q) return;
    setBrief(q);
    // L'adresse est nettoyée avant l'appel : un rechargement ne doit pas
    // rejouer l'analyse d'une phrase déjà lue.
    params.delete("q");
    const qs = params.toString();
    window.history.replaceState(null, "", window.location.pathname + (qs ? `?${qs}` : ""));
    void runBrief(q, resolveSpec, false);
  }, [universe.status, setBrief, runBrief, resolveSpec]);

  /**
   * Contrat choisi ailleurs : /portefeuille?contracts=<Assureur::Contrat> (fiche
   * contrat, « Construire un portefeuille »). On retient ce contrat comme
   * univers, et lui seul : le reste du dossier (profil, réglages, supports
   * imposés) reste en place, ce lien n'est pas une demande et ne fait pas table
   * rase (cf. lib/dossier).
   *
   * On attend deux choses. La restauration du portefeuille en cache
   * (`hydrated`) : elle réécrit les réglages au montage et effacerait le contrat
   * posé avant elle. Le référentiel : seule une clé qu'il connaît est retenue,
   * un contrat inconnu laisse l'univers tel qu'il était. S'il n'a pas pu se
   * charger (erreur, ou liste vide quand la base ne répond pas), on se fie au
   * lien, que la fiche n'émet que pour un contrat existant.
   *
   * Le contrat repris est DIT sous la zone de demande, tant qu'il est l'univers
   * retenu : la section Univers est repliée, et on ne pré-remplit jamais en
   * silence.
   */
  const contractsFromUrl = useRef(false);
  const [contratsRepris, setContratsRepris] = useState<string[]>([]);
  useEffect(() => {
    if (contractsFromUrl.current || !hydrated || universe.status === "loading") return;
    contractsFromUrl.current = true;
    const params = new URLSearchParams(window.location.search);
    if (!params.has("contracts")) return;
    const keys = contractsFromQuery(window.location.search);
    params.delete("contracts");
    const qs = params.toString();
    window.history.replaceState(null, "", window.location.pathname + (qs ? `?${qs}` : ""));
    const known =
      universe.status === "ready" && universe.contracts.length > 0
        ? keys.filter((k) => universe.contracts.some((c) => c.key === k))
        : keys;
    if (known.length === 0) return;
    const insurers = [...new Set(known.map((k) => k.split("::")[0] ?? "").filter(Boolean))];
    setSpec({ insurers, contracts: known });
    setContratsRepris(known);
  }, [hydrated, universe.status, universe.contracts, setSpec]);
  const contratsReprisActifs =
    contratsRepris.length > 0 &&
    contratsRepris.length === spec.contracts.length &&
    contratsRepris.every((k) => spec.contracts.includes(k));

  // 🛑 LE MUR N'EST PLUS SIGNALÉ ICI. Il l'est par l'écran de RÉSULTAT, une fois le
  // portefeuille peint (cf. `StudioResults`).
  //
  // Signalé depuis cet écran, il s'ouvrirait sur les RÉGLAGES : la fenêtre monterait dans
  // le même tick que `router.push`, donc avant que la route résultat ait fini de charger,
  // et réclamerait des coordonnées devant un formulaire vide. Le voile étant flouté et non
  // opaque, ce qu'il y a derrière EST l'argument : il faut donc que ce soit le résultat.
  async function generate() {
    if (hasUnreferenced) return; // garde : le bouton est déjà désactivé
    const ok = await compute();
    if (!ok) return;
    router.push("/portefeuille/resultat");
  }

  async function generateFromBrief() {
    if (hasUnreferenced) return;
    const ok = await runBrief(brief, resolveSpec);
    if (!ok) return;
    router.push("/portefeuille/resultat");
  }

  const specActive = isSpecActive(spec);

  // Même bouton dans les deux blocs de réglages : une seule action, un seul
  // objet, quelle que soit la hauteur à laquelle on décide de lancer.
  //
  // Le LIBELLÉ reste « Construire » partout (verbe canonique, cf. design.md) mais
  // le nom accessible dit d'où l'on lance : trois boutons homonymes qui se
  // suivent dans l'ordre de tabulation ne s'annonceraient sinon que « Construire,
  // bouton », trois fois, sans moyen de les distinguer.
  // `outline` : l'accent appartient au bouton de la zone de demande. Ces
  // raccourcis lancent le même calcul depuis plus bas dans la page, ils n'ont
  // pas à le disputer (design.md §4, « jamais deux `primary` côte à côte »).
  const construire = (depuis: string) => (
    <Btn
      variant="outline"
      size="md"
      loading={busy}
      disabled={hasUnreferenced}
      onClick={() => void generate()}
      aria-label={`Construire le portefeuille depuis ${depuis}`}
    >
      Construire
      <ArrowRight size={15} />
    </Btn>
  );

  return (
    <Workbench
      word="portefeuille"
      /* Proposé dès que l'atelier porte quelque chose. Revenir des résultats
         pour corriger un réglage et relancer ne demande AUCUN geste : tout est
         encore là. C'est repartir de zéro qui en demande un. */
      onReset={hasWork ? resetAll : undefined}
      /* La demande en plein texte : ce qu'on y écrit remplit les deux blocs
         ci-dessous et construit dans la foulée. */
      prompt={
        <PromptBox
          value={brief}
          onChange={setBrief}
          onSubmit={generateFromBrief}
          busy={briefBusy || busy}
          disabled={hasUnreferenced}
          action="Construire"
          ariaLabel="Décrire le client et le portefeuille"
          actionAriaLabel="Construire le portefeuille depuis la demande"
          placeholder={EXEMPLES_PORTEFEUILLE}
        />
      }
      under={
        /* 🛑 Région vivante, montée EN PERMANENCE (même vide) : ces deux
           messages n'apparaissent qu'après le clic, et un lecteur d'écran
           n'annonce que ce qui change DANS une région déjà présente. Sans elle,
           un 5xx passager laissait l'écran muet pour qui ne regarde pas sous la
           zone de demande, et le bouton passait pour mort. */
        <div aria-live="polite">
          {briefError && (
            <p role="alert" className="text-meta text-danger mt-3">
              {briefError}{" "}
              {/* La porte de sortie : une panne de lecture est presque toujours
                  passagère, et relancer coûte un clic. Sans ce bouton, la
                  phrase ne laissait qu'une consigne à exécuter à la main. */}
              <button
                type="button"
                onClick={() => void generateFromBrief()}
                disabled={briefBusy || busy}
                className="underline text-danger hover:text-ink transition-colors disabled:opacity-50"
              >
                Réessayer
              </button>
            </p>
          )}
          {/* Lecture faite sans le modèle : les blocs SONT remplis, il n'y a rien
              d'alarmant à signaler — ton neutre, pas le rouge d'un échec. */}
          {briefNotice && <p className="text-meta text-muted mt-3">{briefNotice}</p>}
          {contratsReprisActifs && (
            <p className="text-meta text-muted mt-3">
              Univers repris de la fiche contrat&nbsp;:{" "}
              {contratsRepris
                .map((k) => `${capitalize(decodeHtml(contractShortLabel(k)))} (${decodeHtml(k.split("::")[0] ?? "")})`)
                .join(", ")}
              .
            </p>
          )}
        </div>
      }
    >
        {/* Contrat : dans quoi on construit. Premier choix de l'atelier. */}
        <Card className="px-5 py-5">
          <ChoixContrat
            gamme={gamme}
            choisis={spec.contracts}
            perimetre={perimetre}
            onChange={(cles) =>
              setSpec({
                contracts: cles,
                insurers: [...new Set(cles.map((k) => k.split("::")[0] ?? "").filter(Boolean))],
              })
            }
          />
        </Card>

        {/* Profil client — pour qui on construit. */}
        <Card className="px-5 py-5">
          <BlockHeader title="Profil client">{construire("le profil client")}</BlockHeader>
          <ClientProfileForm onChange={onProfileChange} patch={profilePatch} />
        </Card>

        {/* Portefeuille — ce qu'on construit, indépendamment du client. */}
        <Card className="px-5 py-5">
          <BlockHeader title="Portefeuille">
            {specActive && (
              <button
                type="button"
                onClick={resetSpec}
                className="tap-32 text-label font-medium text-muted hover:text-ink transition-colors"
              >
                Effacer
              </button>
            )}
            {construire("les réglages du portefeuille")}
          </BlockHeader>

          <PortfolioSpecForm
            spec={spec}
            setSpec={setSpec}
            universe={universe}
            cabinetInsurers={[...new Set([...cabinet.insurers, ...gamme.map((g) => g.assureur)])]}
            cabinetKeys={new Set([...cabinetKeys, ...gamme.map((g) => g.cle)])}
            preferredKeys={preferredKeys}
            cabinetPolicy={cabinetPolicy}
            included={included}
            onIncludeFund={includeFund}
            onRemoveIncluded={(isin) => setIncluded((prev) => prev.filter((x) => x.isin !== isin))}
            unreferencedIsins={unreferencedIsins}
            demoUniverse={source === "demo"}
            linesIsins={linesIsins}
            inherited={{
              esg: profile.esg,
              terMax: profile.max_ter,
              exclusions: profile.exclusions,
              management: profile.management,
              geographies: profile.geographies,
            }}
          />

          {hasUnreferenced && (
            <p className="text-meta text-danger mt-5">
              ⓘ Retirez les supports non référencés dans le contrat pour construire le portefeuille.
            </p>
          )}
        </Card>

        {errorMsg && (
          <Card className="px-5 py-3">
            {/* Même raison que la région vivante de la zone de demande : ce
                message n'existe qu'après un clic, il doit s'annoncer. */}
            <span role="alert" className="text-meta text-danger">ⓘ {errorMsg}</span>
            {errorMsg === BASE_VIDE_PORTEFEUILLE && <LienDeposerFonds className="ml-3" />}
          </Card>
        )}
    </Workbench>
  );
}
