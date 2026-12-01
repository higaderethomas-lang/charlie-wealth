"use client";

import { Chip } from "@/components/ui/Chip";
import { Select } from "@/components/ui/Select";
import { X } from "@/components/ui/icons";
import { SectionCard, FieldGroup, ChipRow, formInputCls } from "@/components/ui/FormSection";
import { FundAdder } from "@/components/portfolio/FundAdder";
import { UniversePicker, type UniverseOptions } from "@/components/portfolio/UniversePicker";
import { shortName } from "@/components/portfolio/PortfolioStudioContext";
import { SAMPLE_UNIVERSE } from "@/lib/sampleUniverse";
import {
  SPEC_CLASSES,
  SPEC_GEO_ZONES,
  SPEC_EXCLUSIONS,
  type PortfolioSpec,
  type SpecEsg,
  type ManagementStyle,
} from "@/lib/portfolioSpec";
import type { AssetClass } from "@/lib/optimizer";

// Bloc « Portefeuille » de l'atelier : le cahier des charges de ce qu'on
// construit, à parité avec le profil client. Même forme (sections repliables,
// mêmes primitives) parce que ce sont deux moitiés du même écran, pas un
// formulaire principal et son annexe de réglages.
//
// Tout ce qui est laissé vide est HÉRITÉ du profil client (cf. lib/portfolioSpec) :
// c'est ce qui permet de construire un portefeuille modèle sans dossier client,
// un portefeuille pour un client sans toucher aux réglages, ou les deux.

const SRI_STEPS = [1, 2, 3, 4, 5, 6, 7];
const HORIZON_STEPS = [1, 3, 5, 8, 10, 15, 20];
const TER_STEPS = [0.3, 0.5, 1, 1.5, 2];
const ESG_OPTIONS: { value: SpecEsg; label: string }[] = [
  { value: "indifferent", label: "Indifférent" },
  { value: "art8", label: "Art. 8+" },
  { value: "art9", label: "Art. 9" },
  { value: "labelise", label: "Labellisé" },
];
const STYLE_OPTIONS: { value: ManagementStyle; label: string }[] = [
  { value: "actif", label: "Gestion active" },
  { value: "passif", label: "Indicielle (ETF)" },
];

/** Préférences du PROFIL CLIENT susceptibles d'être héritées par un champ
    vide du portefeuille (règle « portefeuille prime, vide hérite »). */
export interface InheritedPrefs {
  esg?: string | null;
  terMax?: number | null;
  exclusions?: string[] | null;
  management?: string | null;
  geographies?: string[] | null;
}

/**
 * Ce que chaque champ VIDE du portefeuille hérite du profil client, en libellés
 * affichables. Un héritage silencieux laisserait une préférence posée des
 * semaines plus tôt (formulaire, brief, document analysé) filtrer tout
 * l'univers sans qu'aucun écran ne la montre — une contrainte (Art. 8 par
 * exemple) que le conseiller ne pourrait ni voir ni expliquer. Fonction pure
 * (testable) ; l'UI ne fait qu'afficher ses libellés.
 */
export function inheritedHints(
  spec: PortfolioSpec,
  inherited?: InheritedPrefs,
): Partial<Record<"esg" | "terMax" | "exclusions" | "styles" | "geo", string>> {
  if (!inherited) return {};
  const out: Partial<Record<"esg" | "terMax" | "exclusions" | "styles" | "geo", string>> = {};
  if (spec.esg == null && inherited.esg && inherited.esg !== "indifferent") {
    out.esg = ESG_OPTIONS.find((o) => o.value === inherited.esg)?.label ?? inherited.esg;
  }
  if (spec.terMax == null && inherited.terMax != null) {
    out.terMax = `${String(inherited.terMax).replace(".", ",")} %`;
  }
  if (spec.exclusions.length === 0 && (inherited.exclusions?.length ?? 0) > 0) {
    out.exclusions = (inherited.exclusions ?? [])
      .map((k) => SPEC_EXCLUSIONS.find((e) => e.key === k)?.label ?? k)
      .join(", ");
  }
  if (spec.managementStyles.length === 0 && inherited.management) {
    out.styles = STYLE_OPTIONS.find((o) => o.value === inherited.management)?.label ?? inherited.management;
  }
  if (spec.geoTargets.length === 0 && (inherited.geographies?.length ?? 0) > 0) {
    out.geo = (inherited.geographies ?? [])
      .map((k) => SPEC_GEO_ZONES.find((z) => z.key === k)?.label ?? k)
      .join(", ");
  }
  return out;
}

/** Ligne discrète sous un champ vide : ce que le moteur recevra du profil. */
function Herite({ text }: { text?: string }) {
  if (!text) return null;
  return <p className="text-label text-muted mt-1.5">Hérité du profil : {text}</p>;
}

export function PortfolioSpecForm({
  spec,
  setSpec,
  universe,
  cabinetInsurers,
  cabinetKeys,
  cabinetPolicy = [],
  preferredKeys,
  included,
  onIncludeFund,
  onRemoveIncluded,
  unreferencedIsins,
  demoUniverse,
  linesIsins,
  inherited,
}: {
  spec: PortfolioSpec;
  setSpec: (patch: Partial<PortfolioSpec>) => void;
  universe: UniverseOptions;
  cabinetInsurers: string[];
  /** Politique d'univers du cabinet, en clair (cf. describeUniversePolicy). */
  cabinetPolicy?: string[];
  cabinetKeys: Set<string>;
  /** Contrats de référence du cabinet, proposés en tête de l'univers. */
  preferredKeys?: Set<string>;
  included: { isin: string; name: string }[];
  onIncludeFund: (isin: string, name: string) => void;
  onRemoveIncluded: (isin: string) => void;
  unreferencedIsins: Set<string>;
  /** true = base non joignable, on impose depuis l'univers d'exemple. */
  demoUniverse: boolean;
  linesIsins: Set<string>;
  /** Préférences du profil client : affichées sous les champs vides qui en héritent. */
  inherited?: InheritedPrefs;
}) {
  const herite = inheritedHints(spec, inherited);
  const setBand = (cls: AssetClass, edge: "min" | "max", raw: string) => {
    const next = { ...spec.classBands };
    const cur = { ...(next[cls] ?? {}) };
    const trimmed = raw.trim();
    if (trimmed === "") delete cur[edge];
    else {
      const n = Math.min(Math.max(Number(trimmed), 0), 100);
      if (Number.isFinite(n)) cur[edge] = n;
    }
    if (cur.min == null && cur.max == null) delete next[cls];
    else next[cls] = cur;
    setSpec({ classBands: next });
  };

  const setTarget = (cls: AssetClass, raw: string) => {
    const next = { ...spec.classTargets };
    const trimmed = raw.trim();
    if (trimmed === "") delete next[cls];
    else {
      const n = Math.min(Math.max(Number(trimmed), 0), 100);
      if (Number.isFinite(n) && n > 0) next[cls] = n;
      else delete next[cls];
    }
    setSpec({ classTargets: next });
  };

  const toggleIn = <T,>(list: T[], v: T): T[] =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

  const targetSum = Object.values(spec.classTargets).reduce((s, v) => s + (v ?? 0), 0);

  return (
    <div className="space-y-4">
      {/* Ce que le cabinet impose déjà, avant toute saisie sur cet écran. Sans
          cette ligne, le conseiller voyait des supports écartés sans trouver le
          curseur responsable : la contrainte ne vient pas d'ici, elle vient de
          « Mon cabinet ». Une valeur qu'on n'a pas tapée doit dire d'où elle
          vient (design.md, report de contexte). */}
      {cabinetPolicy.length > 0 && (
        <p className="text-label text-muted">
          Politique du cabinet : {cabinetPolicy.join(" · ")}.
        </p>
      )}

      {/* 1 — Univers : où le portefeuille peut être logé */}
      <SectionCard title="Univers" filled={spec.insurers.length > 0}>
        <FieldGroup label="Assureurs et contrats">
          <UniversePicker
            options={universe}
            insurers={spec.insurers}
            contracts={spec.contracts}
            onChange={(next) => setSpec(next)}
            cabinetInsurers={cabinetInsurers}
            cabinetKeys={cabinetKeys}
            preferredKeys={preferredKeys}
          />
        </FieldGroup>
      </SectionCard>

      {/* 2 — Structure : la forme du portefeuille */}
      <SectionCard
        title="Structure"
        filled={spec.minAssets !== null || spec.maxAssets !== null || spec.maxPerFund !== null}
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <FieldGroup label="Supports au minimum">
            <input
              type="number"
              min={2}
              max={10}
              aria-label="Supports au minimum"
              value={spec.minAssets ?? ""}
              placeholder="Automatique"
              onChange={(e) => setSpec({ minAssets: e.target.value === "" ? null : Number(e.target.value) })}
              className={formInputCls}
            />
          </FieldGroup>
          <FieldGroup label="Supports au maximum">
            <input
              type="number"
              min={2}
              max={12}
              aria-label="Supports au maximum"
              value={spec.maxAssets ?? ""}
              placeholder="Automatique"
              onChange={(e) => setSpec({ maxAssets: e.target.value === "" ? null : Number(e.target.value) })}
              className={formInputCls}
            />
          </FieldGroup>
          <FieldGroup label="Poids maximum par support (%)">
            <input
              type="number"
              min={10}
              max={100}
              aria-label="Poids maximum par support"
              value={spec.maxPerFund ?? ""}
              placeholder="Automatique"
              onChange={(e) => setSpec({ maxPerFund: e.target.value === "" ? null : Number(e.target.value) })}
              className={formInputCls}
            />
          </FieldGroup>
        </div>
        {spec.maxAssets != null && spec.minAssets != null && spec.maxAssets < spec.minAssets && (
          <p className="text-caption text-danger">
            Le maximum doit rester au-dessus du minimum.
          </p>
        )}
      </SectionCard>

      {/* 3 — Répartition : ce que le portefeuille doit contenir */}
      <SectionCard
        title="Répartition"
        filled={
          Object.keys(spec.classTargets).length > 0 ||
          Object.keys(spec.classBands).length > 0 ||
          spec.geoTargets.length > 0
        }
      >
        <FieldGroup
          label="Répartition cible par classe (%)"
          // Seule information conservée : le total posé, qui n'est lisible nulle
          // part ailleurs (il est ramené à 100 % à la construction).
          hint={targetSum > 0 ? `Total ${Math.round(targetSum)} %` : undefined}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
            {SPEC_CLASSES.map(({ key, label }) => (
              <div key={key} className="flex items-center gap-2">
                <span className="text-meta text-ink-2 w-24 shrink-0">{label}</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  placeholder="-"
                  aria-label={`Cible ${label}`}
                  value={spec.classTargets[key] ?? ""}
                  onChange={(e) => setTarget(key, e.target.value)}
                  className={`${formInputCls} w-20 px-2 text-meta`}
                />
              </div>
            ))}
          </div>
        </FieldGroup>

        <FieldGroup label="Plancher et plafond par classe (%)">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
            {SPEC_CLASSES.map(({ key, label }) => (
              <div key={key} className="flex items-center gap-2">
                <span className="text-meta text-ink-2 w-24 shrink-0">{label}</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  placeholder="min"
                  aria-label={`${label} minimum`}
                  value={spec.classBands[key]?.min ?? ""}
                  onChange={(e) => setBand(key, "min", e.target.value)}
                  className={`${formInputCls} w-16 px-2 text-meta`}
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  placeholder="max"
                  aria-label={`${label} maximum`}
                  value={spec.classBands[key]?.max ?? ""}
                  onChange={(e) => setBand(key, "max", e.target.value)}
                  className={`${formInputCls} w-16 px-2 text-meta`}
                />
              </div>
            ))}
          </div>
        </FieldGroup>

        <FieldGroup label="Zones à couvrir">
          <ChipRow>
            {SPEC_GEO_ZONES.map(({ key, label }) => (
              <Chip
                key={key}
                active={spec.geoTargets.includes(key)}
                onClick={() => setSpec({ geoTargets: toggleIn(spec.geoTargets, key) })}
              >
                {label}
              </Chip>
            ))}
          </ChipRow>
          <Herite text={herite.geo} />
        </FieldGroup>
      </SectionCard>

      {/* 4 — Risque et horizon */}
      <SectionCard
        title="Risque et horizon"
        filled={spec.sriMax !== null || spec.horizonYears !== null}
      >
        <FieldGroup label="Risque maximal (SRI)">
          <ChipRow>
            {SRI_STEPS.map((n) => (
              <Chip
                key={n}
                active={spec.sriMax === n}
                // Le chiffre seul ne dit rien hors contexte visuel.
                aria-label={`Risque maximal ${n}`}
                onClick={() => setSpec({ sriMax: spec.sriMax === n ? null : n })}
              >
                {n}
              </Chip>
            ))}
          </ChipRow>
        </FieldGroup>
        <FieldGroup label="Horizon du portefeuille">
          <ChipRow>
            {HORIZON_STEPS.map((n) => (
              <Chip
                key={n}
                active={spec.horizonYears === n}
                onClick={() => setSpec({ horizonYears: spec.horizonYears === n ? null : n })}
              >
                {n === 1 ? "1 an" : `${n} ans`}
              </Chip>
            ))}
          </ChipRow>
        </FieldGroup>
      </SectionCard>

      {/* 5 — Sélection des supports */}
      <SectionCard
        title="Sélection des supports"
        filled={
          spec.terMax !== null ||
          spec.esg !== null ||
          spec.exclusions.length > 0 ||
          spec.managementStyles.length > 0 ||
          spec.preferHedged
        }
      >
        <FieldGroup label="Frais courants maximum">
          <ChipRow>
            {TER_STEPS.map((v) => (
              <Chip
                key={v}
                active={spec.terMax === v}
                onClick={() => setSpec({ terMax: spec.terMax === v ? null : v })}
              >
                {`${String(v).replace(".", ",")} %`}
              </Chip>
            ))}
          </ChipRow>
          <Herite text={herite.terMax} />
        </FieldGroup>
        <FieldGroup label="Durabilité">
          <ChipRow>
            {ESG_OPTIONS.map(({ value, label }) => (
              <Chip
                key={value}
                active={spec.esg === value}
                onClick={() => setSpec({ esg: spec.esg === value ? null : value })}
              >
                {label}
              </Chip>
            ))}
          </ChipRow>
          <Herite text={herite.esg} />
        </FieldGroup>
        <FieldGroup label="Exclusions sectorielles">
          <ChipRow>
            {SPEC_EXCLUSIONS.map(({ key, label }) => (
              <Chip
                key={key}
                active={spec.exclusions.includes(key)}
                onClick={() => setSpec({ exclusions: toggleIn(spec.exclusions, key) })}
              >
                {label}
              </Chip>
            ))}
          </ChipRow>
          <Herite text={herite.exclusions} />
        </FieldGroup>
        <FieldGroup label="Style de gestion">
          <ChipRow>
            {STYLE_OPTIONS.map(({ value, label }) => (
              <Chip
                key={value}
                active={spec.managementStyles.includes(value)}
                onClick={() => setSpec({ managementStyles: toggleIn(spec.managementStyles, value) })}
              >
                {label}
              </Chip>
            ))}
            <Chip
              active={spec.preferHedged}
              onClick={() => setSpec({ preferHedged: !spec.preferHedged })}
            >
              Parts couvertes en euro
            </Chip>
          </ChipRow>
          <Herite text={herite.styles} />
        </FieldGroup>
      </SectionCard>

      {/* 6 — Supports imposés */}
      <SectionCard title="Supports imposés" filled={included.length > 0}>
        <div className="space-y-2">
          {demoUniverse ? (
            <Select
              block
              size="md"
              value=""
              aria-label="Imposer un fonds (univers d'exemple)"
              onChange={(e) => {
                const f = SAMPLE_UNIVERSE.find((x) => x.isin === e.target.value);
                if (f) onIncludeFund(f.isin, f.name);
              }}
            >
              <option value="">Choisir dans l&apos;univers d&apos;exemple…</option>
              {SAMPLE_UNIVERSE.filter(
                (f) => !linesIsins.has(f.isin) && !included.some((i) => i.isin === f.isin),
              ).map((f) => (
                <option key={f.isin} value={f.isin}>
                  {f.name}
                </option>
              ))}
            </Select>
          ) : (
            <FundAdder
              onAdd={onIncludeFund}
              existing={new Set([...included.map((f) => f.isin), ...linesIsins])}
            />
          )}
          {included.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-1">
              {included.map((f) => {
                const unref = unreferencedIsins.has(f.isin);
                return (
                  <span
                    key={f.isin}
                    className={`inline-flex items-center gap-1 text-label px-2 py-0.5 rounded-full border ${
                      unref
                        ? "border-danger text-danger bg-danger-soft"
                        : "border-line text-ink-2 bg-paper-2"
                    }`}
                  >
                    {shortName(f.name, 28)}
                    {unref && <span className="font-medium">· non référencé</span>}
                    <button
                      aria-label={`Ne plus imposer ${f.name}`}
                      onClick={() => onRemoveIncluded(f.isin)}
                      className={unref ? "text-danger hover:opacity-70" : "text-muted hover:text-danger"}
                    >
                      <X size={11} />
                    </button>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      </SectionCard>

      {/* 7 — Moteur. Les deux méthodes portent leur effet dans leur libellé :
          l'acronyme seul (« Max-Sharpe », « HRP ») n'apprend rien au conseiller
          et obligeait à une ligne d'explication sous le champ. */}
      <SectionCard title="Moteur" filled={spec.method !== "sharpe" || spec.retroTilt}>
        <FieldGroup label="Pondération">
          <ChipRow>
            <Chip active={spec.method === "sharpe"} onClick={() => setSpec({ method: "sharpe" })}>
              Rendement/risque (Sharpe)
            </Chip>
            <Chip active={spec.method === "hrp"} onClick={() => setSpec({ method: "hrp" })}>
              Répartition du risque (HRP)
            </Chip>
          </ChipRow>
        </FieldGroup>
        <FieldGroup label="Rémunération du cabinet">
          <ChipRow>
            <Chip active={spec.retroTilt} onClick={() => setSpec({ retroTilt: !spec.retroTilt })}>
              Privilégier les fonds les mieux rémunérés
            </Chip>
          </ChipRow>
        </FieldGroup>
      </SectionCard>
    </div>
  );
}
