"use client";

import React, { useState, useEffect, useRef } from "react";
import { Card } from "@/components/ui/Card";
import { Btn } from "@/components/ui/Btn";
import { Chip as UiChip } from "@/components/ui/Chip";
import { Upload, Loader2, X, Check } from "@/components/ui/icons";
import { handledRateLimit } from "@/lib/rateLimitClient";
import { parseProfileFromFiles } from "@/lib/profileImport";
import {
  type RichClientProfile,
  type RiskProfile,
  type EsgPref,
  type Objectif,
  type Tmi,
  type PerteMax,
  type Experience,
  type ManagementPref,
  type IncomeNeed,
  type ReactionBaisse,
  type ClientGoal,
  type GoalPriority,
  GOAL_PRIORITY_LABELS,
  emptyGoal,
  EMPTY_PROFILE,
  loadStoredProfile,
  saveStoredProfile,
  isProfileActive,
  PROFILE_NUM_BOUNDS,
  GOAL_NUM_BOUNDS,
  boundedNum,
  RISK_PROFILE_DEFAUT,
} from "@/lib/clientProfile";
import { sriBandLabel } from "@/lib/profileToConstraints";
import { EurField } from "@/components/ui/EurField";
import { SectionCard, FieldGroup, ChipRow, formInputCls } from "@/components/ui/FormSection";

// ─── Petits composants de formulaire ──────────────────────────────────────────

function Chip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <UiChip active={active} onClick={onClick}>
      {label}
    </UiChip>
  );
}

// La bande de SRI n'est PAS écrite ici : elle est dérivée des contraintes que le
// moteur applique (`sriBandLabel`). Écrite à la main, elle promettait
// « Équilibré 3-5 », « Dynamique 4-6 », « Offensif 5-7 » là où le moteur produit
// 3,50 / 4,15 / 4,55 — le client lisait une amplitude qui n'existait pas.
const RISK_OPTIONS: { value: RiskProfile; label: string; desc: string; color: string }[] = [
  { value: "prudent",   label: "Prudent",   desc: sriBandLabel("prudent"),   color: "text-ok" },
  { value: "modere",    label: "Modéré",    desc: sriBandLabel("modere"),    color: "text-ok" },
  { value: "equilibre", label: "Équilibré", desc: sriBandLabel("equilibre"), color: "text-warn" },
  { value: "dynamique", label: "Dynamique", desc: sriBandLabel("dynamique"), color: "text-warn" },
  { value: "offensif",  label: "Offensif",  desc: sriBandLabel("offensif"),  color: "text-danger" },
];

const HORIZON_OPTIONS: { value: number; label: string }[] = [
  { value: 1,  label: "< 2 ans" },
  { value: 3,  label: "2–4 ans" },
  { value: 5,  label: "5 ans" },
  { value: 8,  label: "8 ans" },
  { value: 10, label: "10 ans" },
  { value: 15, label: "15 ans" },
  { value: 20, label: "20 ans+" },
];

const OBJ_OPTIONS: { value: Objectif; label: string }[] = [
  { value: "capitalisation",  label: "Capitalisation" },
  { value: "revenus",         label: "Revenus" },
  { value: "retraite",        label: "Retraite" },
  { value: "transmission",    label: "Transmission" },
  { value: "defiscalisation", label: "Défiscalisation" },
];

const INCOME_OPTIONS: { value: IncomeNeed; label: string }[] = [
  { value: "non",      label: "Aucun (capitalisation)" },
  { value: "ponctuel", label: "Ponctuel" },
  { value: "regulier", label: "Régulier" },
];

const ESG_OPTIONS: { value: EsgPref; label: string }[] = [
  { value: "indifferent", label: "Indifférent" },
  { value: "art8",        label: "Art. 8+" },
  { value: "art9",        label: "Art. 9" },
  { value: "labelise",    label: "Labellisé" },
];

const EXP_OPTIONS: { value: Experience; label: string }[] = [
  { value: "novice",      label: "Novice" },
  { value: "informe",     label: "Informé" },
  { value: "experimente", label: "Expérimenté" },
];

const REACTION_OPTIONS: { value: ReactionBaisse; label: string }[] = [
  { value: "vendre",    label: "Je vends" },
  { value: "conserver", label: "Je conserve" },
  { value: "renforcer", label: "Je renforce" },
];

const MGMT_OPTIONS: { value: ManagementPref; label: string }[] = [
  { value: "actif",  label: "Gestion active" },
  { value: "passif", label: "Indicielle (ETF)" },
];

const TER_OPTIONS: { value: number; label: string }[] = [
  { value: 0.3, label: "< 0,3 %" },
  { value: 0.5, label: "< 0,5 %" },
  { value: 1,   label: "< 1 %" },
  { value: 1.5, label: "< 1,5 %" },
  { value: 2,   label: "< 2 %" },
];

const ENVELOPE_OPTIONS = [
  { value: "PEA",     label: "PEA" },
  { value: "PEA-PME", label: "PEA-PME" },
  { value: "PER",     label: "PER" },
  { value: "AV-FR",   label: "AV France" },
  { value: "AV-LUX",  label: "AV Luxembourg" },
  { value: "CTO",     label: "CTO" },
];

const ASSET_OPTIONS = [
  { value: "actions",        label: "Actions" },
  { value: "obligations",    label: "Obligations" },
  { value: "scpi",           label: "SCPI / Immo" },
  { value: "private_equity", label: "Private Equity" },
  { value: "monetaire",      label: "Monétaire" },
  { value: "multi_actifs",   label: "Multi-actifs" },
];

const GEO_OPTIONS = [
  { value: "monde",         label: "Monde" },
  { value: "europe",        label: "Europe" },
  { value: "zone_euro",     label: "Zone euro" },
  { value: "amerique_nord", label: "Amérique du Nord" },
  { value: "emergents",     label: "Émergents" },
  { value: "asie",          label: "Asie" },
  { value: "france",        label: "France" },
];

const EXCLUSION_OPTIONS = [
  { value: "tabac",    label: "Tabac" },
  { value: "armes",    label: "Armes" },
  { value: "fossiles", label: "Fossiles" },
  { value: "jeux",     label: "Jeux" },
  { value: "alcool",   label: "Alcool" },
];

const PERTE_OPTIONS: { value: PerteMax; label: string }[] = [
  { value: "5",  label: "< 5 %" },
  { value: "10", label: "< 10 %" },
  { value: "20", label: "< 20 %" },
  { value: "30", label: "< 30 %" },
  { value: "illimitee", label: "Sans limite" },
];

const TMI_OPTIONS: Tmi[] = ["0", "11", "30", "41", "45"];

const GOAL_PRIORITIES: GoalPriority[] = ["vital", "important", "souhaitable"];

// Identifiant local d'un projet (client-side uniquement, jamais persisté ailleurs
// que dans le profil localStorage).
function newGoalId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `goal-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export function ClientProfileForm({
  onChange,
  patch = null,
}: {
  /** Notifie le conteneur à chaque modification du profil (déjà persisté). */
  onChange?: (p: RichClientProfile) => void;
  /**
   * Profil à poser dans le formulaire depuis l'extérieur (demande en langage
   * naturel de l'atelier Portefeuille). Numéroté : deux demandes successives
   * peuvent produire le même contenu et doivent tout de même s'appliquer.
   *
   * L'atelier envoie le profil ENTIER — et non les seuls champs lus dans la
   * phrase. Une demande fait table rase avant de remplir (cf. `lib/dossier`) :
   * lui passer un correctif partiel laisserait à l'écran les cases du sujet
   * précédent, alors que le profil qui part au moteur, lui, ne les porte plus.
   * Deux vérités pour un même dossier, dont une seule visible.
   *
   * Ce qui arrive ici REMPLACE donc ce qui est à l'écran, contrairement au dépôt
   * de documents, où plusieurs pièces s'agrègent en une seule connaissance client.
   */
  patch?: { id: number; data: Partial<RichClientProfile> } | null;
} = {}) {
  // Profil PARTAGÉ (localStorage) : même objet que la pastille « Profil actif »
  // du screener et de l'accueil. Le renseigner ici l'active partout.
  const [profile, setProfile] = useState<RichClientProfile>(EMPTY_PROFILE);
  const [initialized, setInitialized] = useState(false);

  // Import de document(s) — un ou plusieurs, agrégés en une seule connaissance client.
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting]         = useState(false);
  const [importSources, setImportSources] = useState<string[]>([]);
  const [importError, setImportError]     = useState<string | null>(null);
  const [dragging, setDragging]           = useState(false);

  useEffect(() => {
    if (initialized) return;
    setInitialized(true);
    const stored = loadStoredProfile();
    // Passerelle entrante depuis les simulateurs : `?amount=<€>&horizon=<années>`
    // transporte les chiffres déjà obtenus ailleurs (épargne mobilisable d'un
    // bilan, capital d'un comparateur d'enveloppes) — la donnée suit, le
    // conseiller ne la retape pas. Elles restent modifiables, et sont persistées
    // comme une saisie normale : l'effet de persistance ci-dessous s'en charge.
    if (typeof window !== "undefined") {
      const qs = new URLSearchParams(window.location.search);
      const amount = Number(qs.get("amount"));
      const horizon = Number(qs.get("horizon"));
      if (Number.isFinite(amount) && amount > 0) stored.amount_eur = Math.round(amount);
      if (Number.isFinite(horizon) && horizon >= 1 && horizon <= 40) {
        stored.horizon_years = Math.round(horizon);
      }
    }
    setProfile(stored);
  }, [initialized]);

  // Persiste chaque modification dans le profil partagé + notifie le conteneur.
  useEffect(() => {
    if (!initialized) return;
    saveStoredProfile(profile);
    onChange?.(profile);
  }, [profile, initialized, onChange]);

  // ─── Setters ────────────────────────────────────────────────────────────────

  function set<K extends keyof RichClientProfile>(key: K, val: RichClientProfile[K]) {
    setProfile((p) => ({ ...p, [key]: val }));
  }

  /**
   * Champ numérique quitté : une valeur hors bornes de plausibilité est ÉCARTÉE,
   * le champ redevient vide. Jamais ramenée dans l'intervalle — corriger en
   * douce un nombre que le CGP a tapé lui-même serait pire que le refuser.
   *
   * Les `min`/`max` HTML guident le pas du champ mais n'empêchent pas de taper
   * autre chose : un âge de 100 000 ans partait en base locale et dans le prompt
   * de recherche. Les bornes viennent de `clientProfile`, partagées avec
   * l'extraction IA, pour que le même champ n'ait pas deux standards.
   *
   * Au `blur` et pas à la frappe : taper « 45 » passe par « 4 », qui doit vivre.
   */
  function blurNum(key: "age" | "amount_eur" | "monthly_eur" | "spread_months" | "horizon_years" | "max_ter") {
    setProfile((p) => {
      const v = p[key];
      if (v === null || v === undefined) return p;
      return boundedNum(PROFILE_NUM_BOUNDS, key, v) === undefined ? { ...p, [key]: null } : p;
    });
  }

  /** Même règle sur les champs chiffrés d'un projet. */
  function blurGoalNum(id: string, key: "target_eur" | "horizon_years" | "initial_eur" | "monthly_eur") {
    setProfile((p) => ({
      ...p,
      goals: p.goals.map((g) => {
        if (g.id !== id) return g;
        const v = g[key];
        if (v === null || v === undefined) return g;
        return boundedNum(GOAL_NUM_BOUNDS, key, v) === undefined ? { ...g, [key]: null } : g;
      }),
    }));
  }
  function toggleArray<K extends "envelopes" | "exclusions" | "asset_classes" | "geographies">(key: K, val: string) {
    setProfile((p) => {
      const prev = p[key] as string[];
      return { ...p, [key]: prev.includes(val) ? prev.filter((v) => v !== val) : [...prev, val] };
    });
  }
  function toggleOne<T>(current: T | null, val: T, key: keyof RichClientProfile) {
    set(key, (current === val ? null : val) as RichClientProfile[typeof key]);
  }

  // ─── Projets (goal-based) ────────────────────────────────────────────────────

  function addGoal() {
    setProfile((p) => ({ ...p, goals: [...p.goals, emptyGoal(newGoalId())] }));
  }
  function updateGoal(id: string, patch: Partial<ClientGoal>) {
    setProfile((p) => ({
      ...p,
      goals: p.goals.map((g) => (g.id === id ? { ...g, ...patch } : g)),
    }));
  }
  function removeGoal(id: string) {
    setProfile((p) => ({ ...p, goals: p.goals.filter((g) => g.id !== id) }));
  }

  // ─── Import ───────────────────────────────────────────────────────────────────

  // Fusionne le profil extrait dans le profil courant SANS écraser une saisie
  // manuelle : seules les clés définies sont reprises ; les tableaux (enveloppes,
  // exclusions, zones, classes) sont unis (agrégation multi-docs) et les projets
  // sont ajoutés à la suite. Le CGP garde ensuite la main sur chaque champ.
  function mergeExtracted(extracted: Partial<RichClientProfile>) {
    setProfile((p) => {
      const next = { ...p };
      const ARRAY_KEYS = ["envelopes", "exclusions", "geographies", "asset_classes"] as const;
      for (const [key, val] of Object.entries(extracted) as [keyof RichClientProfile, unknown][]) {
        if (val === undefined) continue;
        if ((ARRAY_KEYS as readonly string[]).includes(key)) {
          const merged = [...new Set([...(p[key] as string[]), ...(val as string[])])];
          (next as Record<string, unknown>)[key] = merged;
        } else if (key === "goals") {
          next.goals = [...p.goals, ...(val as ClientGoal[])];
        } else {
          (next as Record<string, unknown>)[key] = val;
        }
      }
      return next;
    });
  }

  /**
   * Pose les champs d'une demande en langage naturel : ce qui a été détecté
   * REMPLACE l'existant, le reste est conservé. Une demande décrit un dossier
   * entier, elle n'ajoute pas une pièce à un dossier — sans quoi corriger sa
   * phrase (« finalement, horizon 5 ans ») laisserait cohabiter deux versions.
   */
  useEffect(() => {
    if (!patch) return;
    setProfile((p) => ({ ...p, ...patch.data }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patch?.id]);

  async function processFiles(files: File[]) {
    if (files.length === 0) return;
    setImporting(true);
    setImportSources(files.map((f) => f.name));
    setImportError(null);
    try {
      const { res, extracted } = await parseProfileFromFiles(files);
      if (await handledRateLimit(res)) return;
      if (extracted) {
        mergeExtracted(extracted);
      } else {
        setImportError("Lecture impossible, renseignez les champs manuellement.");
        setImportSources([]);
      }
    } catch {
      setImportError("Lecture impossible, renseignez les champs manuellement.");
      setImportSources([]);
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }
  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length) processFiles(files);
  }
  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length) processFiles(files);
  }

  const active = isProfileActive(profile);

  const inputCls = formInputCls;

  return (
    <div>
      {/* ── Import de document ── */}
      <Card
        className={`p-5 mb-5 border-dashed transition-colors ${dragging ? "border-accent bg-accent-soft/30" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
          <div className="flex items-center gap-3 sm:contents">
            <div className="w-11 h-11 shrink-0 rounded-lg border border-line bg-paper-2 flex items-center justify-center text-muted">
              {importing ? <Loader2 size={18} className="animate-spin" /> : <Upload size={18} strokeWidth={1.7} />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-meta font-semibold text-ink">Déposer un ou plusieurs documents client</p>
            </div>
          </div>
          <Btn
            variant="outline"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={importing}
            className="shrink-0 w-full sm:w-auto"
          >
            {importing ? "Analyse…" : "Parcourir"}
          </Btn>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.csv,.xlsx,.xls,.txt,.docx"
            /* Masqué, déclenché par « Parcourir » juste au-dessus. Il porte
               quand même son nom : un champ nommé seulement par le bouton qui
               l'ouvre redevient anonyme dès qu'on le rend visible. */
            aria-label="Déposer un ou plusieurs documents client"
            className="hidden"
            onChange={handleFileChange}
          />
        </div>
        {importSources.length > 0 && !importing && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {importSources.map((name) => (
              <span
                key={name}
                className="inline-flex items-center gap-1.5 text-caption text-ok bg-ok-soft border border-ok/20 rounded-full px-2.5 py-1"
              >
                <Check size={11} />
                <span>{name.length > 40 ? name.slice(0, 40) + "…" : name}</span>
              </span>
            ))}
            <button
              type="button"
              onClick={() => setImportSources([])}
              aria-label="Effacer la liste des documents importés"
              className="text-caption text-muted hover:text-ink transition-colors"
            >
              <X size={12} />
            </button>
          </div>
        )}
        {importError && <p className="mt-3 text-caption text-danger">{importError}</p>}
      </Card>

      {/* ── Formulaire ──
          Pile de sections repliables (accordéon) plutôt qu'une grille dense :
          TOUTES repliées à l'ouverture, on ne déplie que la catégorie utile.
          Objectif = lisibilité, fini l'effet « liste de courses ». Chaque rangée
          de réponses reste sur une seule ligne, scrollable horizontalement
          (ChipRow). */}
      <div className="space-y-4">

        {/* 1 — Le client */}
        <SectionCard title="Le client">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FieldGroup label="Âge">
              <input
                type="number" min={18} max={100} value={profile.age ?? ""}
                onChange={(e) => set("age", e.target.value ? Number(e.target.value) : null)}
                onBlur={() => blurNum("age")}
                /* `FieldGroup` pose son libellé dans un `p`, pas un `label` : il se
                   voit mais ne nomme pas le champ. On ne le transforme pas en
                   `label` englobant — il coiffe aussi des rangées de puces, et
                   cliquer le libellé en sélectionnerait la première. */
                aria-label="Âge du client"
                placeholder="ex : 45" className={inputCls}
              />
            </FieldGroup>
          </div>
          <FieldGroup label="Horizon de placement">
            <ChipRow>
              {HORIZON_OPTIONS.map(({ value, label }) => (
                <Chip key={value} label={label} active={profile.horizon_years === value}
                  onClick={() => toggleOne(profile.horizon_years, value, "horizon_years")} />
              ))}
            </ChipRow>
          </FieldGroup>
          <FieldGroup label="Objectif principal">
            <ChipRow>
              {OBJ_OPTIONS.map(({ value, label }) => (
                <Chip key={value} label={label} active={profile.objectif === value}
                  onClick={() => toggleOne(profile.objectif, value, "objectif")} />
              ))}
            </ChipRow>
          </FieldGroup>
          <FieldGroup label="Besoin de revenus">
            <ChipRow>
              {INCOME_OPTIONS.map(({ value, label }) => (
                <Chip key={value} label={label} active={profile.income_need === value}
                  onClick={() => toggleOne(profile.income_need, value, "income_need")} />
              ))}
            </ChipRow>
          </FieldGroup>
          {/* Plan de versements (spécification produit) : le capital initial,
              son étalement éventuel en tranches mensuelles égales, et le
              versement récurrent. Des montants, pas des chips de fréquence :
              sans montant, la projection ne peut rien en faire. */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <FieldGroup label="Versement initial (€)">
              <EurField
                value={profile.amount_eur}
                onChange={(v) => set("amount_eur", v ?? null)}
                onBlur={() => blurNum("amount_eur")}
                ariaLabel="Versement initial, en euros"
                placeholder="ex : 100 000" className={inputCls}
              />
            </FieldGroup>
            <FieldGroup label="Étalé sur (mois)">
              <input
                type="number" min={0} max={120}
                value={profile.spread_months ?? ""}
                onChange={(e) => set("spread_months", e.target.value ? Number(e.target.value) : null)}
                onBlur={() => blurNum("spread_months")}
                aria-label="Étalement du versement initial, en mois"
                placeholder="en une fois" className={inputCls}
              />
              {(profile.amount_eur ?? 0) > 0 && (profile.spread_months ?? 0) >= 2 && (
                <p className="text-label text-muted mt-1.5">
                  soit {Math.round((profile.amount_eur ?? 0) / (profile.spread_months ?? 1)).toLocaleString("fr-FR")} € par mois
                  pendant {profile.spread_months} mois
                </p>
              )}
            </FieldGroup>
            <FieldGroup label="Versement mensuel (€)">
              <EurField
                value={profile.monthly_eur}
                onChange={(v) => set("monthly_eur", v ?? null)}
                onBlur={() => blurNum("monthly_eur")}
                ariaLabel="Versement mensuel prévu, en euros"
                placeholder="ex : 500" className={inputCls}
              />
            </FieldGroup>
          </div>
        </SectionCard>

        {/* 2 — Profil de risque */}
        <SectionCard title="Profil de risque">
          <FieldGroup label="Profil MIF">
            <ChipRow>
              {RISK_OPTIONS.map(({ value, label, desc, color }) => {
                // Le niveau médian est montré sélectionné tant que personne n'a
                // choisi : c'est celui que le moteur applique (source unique,
                // RISK_PROFILE_DEFAUT). L'écran ne peut donc pas annoncer un
                // profil pendant que la construction en applique un autre.
                const actif = (profile.risk_profile ?? RISK_PROFILE_DEFAUT) === value;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => toggleOne(profile.risk_profile, value, "risk_profile")}
                    className={`shrink-0 w-[92px] flex flex-col items-center justify-center px-2 py-3 rounded-xl border text-center transition-all ${
                      actif
                        ? "bg-brown text-paper border-brown shadow-sm"
                        : "bg-paper text-ink-2 border-line hover:border-brown/30"
                    }`}
                  >
                    <span className="text-meta font-medium">{label}</span>
                    <span className={`text-caption font-mono mt-0.5 ${actif ? "text-paper/70" : color}`}>
                      {desc}
                    </span>
                  </button>
                );
              })}
            </ChipRow>
          </FieldGroup>
          <FieldGroup label="Expérience des marchés">
            <ChipRow>
              {EXP_OPTIONS.map(({ value, label }) => (
                <Chip key={value} label={label} active={profile.experience === value}
                  onClick={() => toggleOne(profile.experience, value, "experience")} />
              ))}
            </ChipRow>
          </FieldGroup>
          <FieldGroup label="Réaction à une forte baisse">
            <ChipRow>
              {REACTION_OPTIONS.map(({ value, label }) => (
                <Chip key={value} label={label} active={profile.reaction_baisse === value}
                  onClick={() => toggleOne(profile.reaction_baisse, value, "reaction_baisse")} />
              ))}
            </ChipRow>
          </FieldGroup>
          <FieldGroup label="Tolérance aux pertes">
            <ChipRow>
              {PERTE_OPTIONS.map(({ value, label }) => (
                <Chip key={value} label={label} active={profile.perte_max === value}
                  onClick={() => toggleOne(profile.perte_max, value, "perte_max")} />
              ))}
            </ChipRow>
          </FieldGroup>
        </SectionCard>

        {/* 3 — Préférences d'investissement */}
        <SectionCard title="Préférences d'investissement">
          <FieldGroup label="Classes d'actifs souhaitées">
            <ChipRow>
              {ASSET_OPTIONS.map(({ value, label }) => (
                <Chip key={value} label={label} active={profile.asset_classes.includes(value)}
                  onClick={() => toggleArray("asset_classes", value)} />
              ))}
            </ChipRow>
          </FieldGroup>
          <FieldGroup label="Zones géographiques">
            <ChipRow>
              {GEO_OPTIONS.map(({ value, label }) => (
                <Chip key={value} label={label} active={profile.geographies.includes(value)}
                  onClick={() => toggleArray("geographies", value)} />
              ))}
            </ChipRow>
          </FieldGroup>
          <FieldGroup label="Style de gestion">
            <ChipRow>
              {MGMT_OPTIONS.map(({ value, label }) => (
                <Chip key={value} label={label} active={profile.management === value}
                  onClick={() => toggleOne(profile.management, value, "management")} />
              ))}
            </ChipRow>
          </FieldGroup>
          <FieldGroup label="Préférence ESG">
            <ChipRow>
              {ESG_OPTIONS.map(({ value, label }) => (
                <Chip key={value} label={label} active={profile.esg === value}
                  onClick={() => set("esg", value)} />
              ))}
            </ChipRow>
          </FieldGroup>
        </SectionCard>

        {/* 4 — Frais, fiscalité & enveloppes */}
        <SectionCard title="Frais, fiscalité & enveloppes">
          <FieldGroup label="Enveloppes disponibles">
            <ChipRow>
              {ENVELOPE_OPTIONS.map(({ value, label }) => (
                <Chip key={value} label={label} active={profile.envelopes.includes(value)}
                  onClick={() => toggleArray("envelopes", value)} />
              ))}
            </ChipRow>
          </FieldGroup>
          <FieldGroup label="Exclusions sectorielles">
            <ChipRow>
              {EXCLUSION_OPTIONS.map(({ value, label }) => (
                <Chip key={value} label={label} active={profile.exclusions.includes(value)}
                  onClick={() => toggleArray("exclusions", value)} />
              ))}
            </ChipRow>
          </FieldGroup>
          <FieldGroup label="Frais courants maximum">
            <ChipRow>
              {TER_OPTIONS.map(({ value, label }) => (
                <Chip key={value} label={label} active={profile.max_ter === value}
                  onClick={() => toggleOne(profile.max_ter, value, "max_ter")} />
              ))}
              <Chip label="Sans frais d'entrée" active={profile.no_entry_fee}
                onClick={() => set("no_entry_fee", !profile.no_entry_fee)} />
            </ChipRow>
          </FieldGroup>
          <FieldGroup label="Tranche marginale d'imposition (TMI)">
            <ChipRow>
              {TMI_OPTIONS.map((v) => (
                <Chip key={v} label={`${v} %`} active={profile.tmi === v}
                  onClick={() => toggleOne(profile.tmi, v, "tmi")} />
              ))}
            </ChipRow>
          </FieldGroup>
        </SectionCard>

        {/* 5 — Projets du client (goal-based, pleine largeur) : chaque projet a un
            montant cible, un horizon, une priorité et les moyens affectés. Vient
            EN PLUS du profil de risque (rien n'est remplacé) : la page allocation
            calcule le rendement requis et la probabilité d'atteinte par projet. */}
        <SectionCard title="Projets du client">
            {profile.goals.map((g, gi) => (
              <div key={g.id} className="rounded-xl border border-line p-4 space-y-3">
                <div className="flex items-center gap-3">
                  <input
                    type="text"
                    value={g.label}
                    onChange={(e) => updateGoal(g.id, { label: e.target.value })}
                    placeholder={`Projet ${gi + 1}, ex : Apport immobilier`}
                    aria-label={`Intitulé du projet ${gi + 1}`}
                    className={`${inputCls} flex-1`}
                  />
                  <button
                    type="button"
                    onClick={() => removeGoal(g.id)}
                    aria-label={`Supprimer le projet ${g.label || gi + 1}`}
                    className="shrink-0 text-muted hover:text-danger transition-colors"
                  >
                    <X size={14} />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                  <FieldGroup label="Montant cible (€)">
                    <EurField
                      value={g.target_eur}
                      onChange={(v) => updateGoal(g.id, { target_eur: v ?? null })}
                      onBlur={() => blurGoalNum(g.id, "target_eur")}
                      placeholder="ex : 80 000" className={inputCls}
                    />
                  </FieldGroup>
                  <FieldGroup label="Horizon (années)">
                    <input
                      type="number" min={1} max={40} value={g.horizon_years ?? ""}
                      onChange={(e) => updateGoal(g.id, { horizon_years: e.target.value ? Number(e.target.value) : null })}
                      onBlur={() => blurGoalNum(g.id, "horizon_years")}
                      placeholder="ex : 5" className={inputCls}
                    />
                  </FieldGroup>
                  <FieldGroup label="Capital affecté (€)">
                    <EurField
                      value={g.initial_eur}
                      onChange={(v) => updateGoal(g.id, { initial_eur: v ?? null })}
                      onBlur={() => blurGoalNum(g.id, "initial_eur")}
                      placeholder="ex : 20 000" className={inputCls}
                    />
                  </FieldGroup>
                  <FieldGroup label="Épargne mensuelle (€)">
                    <EurField
                      value={g.monthly_eur}
                      onChange={(v) => updateGoal(g.id, { monthly_eur: v ?? null })}
                      onBlur={() => blurGoalNum(g.id, "monthly_eur")}
                      placeholder="ex : 400" className={inputCls}
                    />
                  </FieldGroup>
                </div>
                <FieldGroup label="Priorité">
                  <ChipRow>
                    {GOAL_PRIORITIES.map((pr) => (
                      <Chip key={pr} label={GOAL_PRIORITY_LABELS[pr]} active={g.priority === pr}
                        onClick={() => updateGoal(g.id, { priority: pr })} />
                    ))}
                  </ChipRow>
                </FieldGroup>
              </div>
            ))}
            <Btn variant="outline" size="sm" onClick={addGoal}>
              + Ajouter un projet
            </Btn>
        </SectionCard>

      </div>

      {/* Le seul élément de pied utile : effacer le profil. L'action principale
          de l'écran (« Construire ») vit en tête du bloc, pas ici. */}
      {active && (
        <div className="mt-8 flex items-center justify-end">
          <button
            type="button"
            onClick={() => setProfile(EMPTY_PROFILE)}
            className="tap-32 text-label font-medium text-muted hover:text-ink transition-colors"
          >
            Effacer
          </button>
        </div>
      )}
    </div>
  );
}
