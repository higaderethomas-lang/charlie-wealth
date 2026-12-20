"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EntityMultiSelect } from "@/components/screener/EntityMultiSelect";
import { Chip } from "@/components/ui/Chip";

// Univers d'investissement du portefeuille : PLUSIEURS assureurs, et sous
// chacun, plusieurs contrats.
//
// L'atelier n'acceptait qu'un assureur et un contrat. Un CGP qui construit une
// allocation logeable chez deux assureurs, ou qui compare une gamme à l'autre,
// devait donc générer deux fois et rapprocher les deux écrans à la main. Le
// moteur, lui, sait faire l'union des référencements : c'est l'écran qui
// bridait. Même patron que le référencement du screener (EntityMultiSelect,
// contrats en sous-choix) pour que le geste soit le même des deux côtés.

interface InsurerOption {
  company: string;
  funds?: number;
}

interface ContractOption {
  key: string;
  company: string;
  contract?: string;
  funds?: number;
}

interface ContratListe extends ContractOption {
  variants?: { contract: string; key: string }[];
}

/**
 * La liste des contrats regroupe ceux dont l'univers d'UC est identique sous un
 * représentant ; ses variantes sont à part. Le conseiller, lui, choisit le contrat
 * de son client (« PER Assurance Retraite », pas le représentant du groupe) : chaque
 * variante redevient une entrée, avec le nombre de fonds du groupe.
 */
export function aplatirContrats(liste: ContratListe[]): ContractOption[] {
  const out: ContractOption[] = [];
  const vus = new Set<string>();
  for (const { variants, ...c } of liste) {
    if (!vus.has(c.key)) {
      vus.add(c.key);
      out.push(c);
    }
    for (const v of variants ?? []) {
      if (vus.has(v.key)) continue;
      vus.add(v.key);
      out.push({ key: v.key, company: c.company, contract: v.contract, funds: c.funds });
    }
  }
  return out;
}

export interface UniverseOptions {
  insurers: InsurerOption[];
  contracts: ContractOption[];
  status: "loading" | "ready" | "error";
  reload: () => void;
}

/**
 * Référentiel du référencement (assureurs + contrats), chargé une fois avec
 * réessai. Remonté ici et non enfermé dans le sélecteur : la demande en langage
 * naturel en a besoin pour rattacher « chez Generali » à un vrai assureur.
 */
export function useUniverseOptions(): UniverseOptions {
  const [insurers, setInsurers] = useState<InsurerOption[]>([]);
  const [contracts, setContracts] = useState<ContractOption[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  // Remis à true au (re)montage : en mode strict React (dev) le composant est
  // monté, démonté, remonté — sans ça la réponse serait ignorée pour toujours.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback((attempt = 0) => {
    setStatus("loading");
    Promise.all([
      fetch("/api/screener/insurers").then((r) => (r.ok ? r.json() : Promise.reject(new Error("http")))),
      fetch("/api/screener/contracts").then((r) => (r.ok ? r.json() : Promise.reject(new Error("http")))),
    ])
      .then(([i, c]: [{ data?: InsurerOption[] }, { data?: ContratListe[] }]) => {
        if (!mounted.current) return;
        setInsurers(i.data ?? []);
        setContracts(aplatirContrats(c.data ?? []));
        setStatus("ready");
      })
      .catch(() => {
        if (!mounted.current) return;
        // Un hoquet réseau (cold start, throttle) ne doit pas figer l'écran sur
        // une erreur pour toute la session.
        if (attempt < 2) setTimeout(() => load(attempt + 1), 800 * (attempt + 1));
        else setStatus("error");
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return { insurers, contracts, status, reload: () => load() };
}

/** Nombre de contrats montrés d'emblée sous un assureur. */
const CONTRACTS_PREVIEW = 6;

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export function UniversePicker({
  options,
  insurers,
  contracts,
  onChange,
  cabinetInsurers,
  cabinetKeys,
  preferredKeys,
}: {
  options: UniverseOptions;
  insurers: string[];
  contracts: string[];
  onChange: (next: { insurers: string[]; contracts: string[] }) => void;
  /** Partenaires du cabinet : proposés d'emblée, champ vide. */
  cabinetInsurers: string[];
  /** Contrats déclarés dans Mon cabinet, signalés dans la liste. */
  cabinetKeys: Set<string>;
  /** Contrats de référence du cabinet : devant les autres contrats déclarés. */
  preferredKeys?: Set<string>;
}) {
  const [showAll, setShowAll] = useState<Record<string, boolean>>({});

  const insurerOpts = useMemo(
    () => options.insurers.map((o) => ({ value: o.company, label: o.company, count: o.funds })),
    [options.insurers],
  );
  const partnerSuggest = useMemo(() => {
    const set = new Set(cabinetInsurers.map(norm));
    return insurerOpts.filter((o) => set.has(norm(o.value)));
  }, [insurerOpts, cabinetInsurers]);

  const toggleInsurer = (company: string) => {
    const next = insurers.includes(company)
      ? insurers.filter((v) => v !== company)
      : [...insurers, company];
    // Retirer un assureur retire ses contrats : garder un contrat orphelin
    // laisserait un périmètre que l'écran n'affiche plus.
    const keptContracts = contracts.filter((k) =>
      next.some((c) => norm(c) === norm(k.split("::")[0] ?? "")),
    );
    onChange({ insurers: next, contracts: keptContracts });
  };

  const toggleContract = (key: string) => {
    onChange({
      insurers,
      contracts: contracts.includes(key) ? contracts.filter((k) => k !== key) : [...contracts, key],
    });
  };

  function contractsFor(company: string) {
    // Les contrats déclarés dans Mon cabinet passent devant : ce sont ceux où le
    // conseiller peut réellement loger, ils doivent tenir dans l'aperçu. Et
    // devant eux, ceux qu'il a marqués « contrat de référence » : sur dix
    // contrats déclarés, l'aperçu n'en montre que quatre.
    const rang = (key: string) =>
      (preferredKeys?.has(key) ? 2 : 0) + (cabinetKeys.has(key) ? 1 : 0);
    const list = options.contracts
      .filter((c) => norm(c.company) === norm(company))
      .sort((a, b) => rang(b.key) - rang(a.key) || (b.funds ?? 0) - (a.funds ?? 0));
    if (list.length === 0) return null;
    const all = showAll[company];
    const shown = all ? list : list.slice(0, CONTRACTS_PREVIEW);
    return (
      <div className="flex gap-1.5 flex-wrap mt-1.5 pl-2 ml-1 border-l border-line-soft">
        {shown.map((c) => (
          <Chip
            key={c.key}
            active={contracts.includes(c.key)}
            onClick={() => toggleContract(c.key)}
          >
            {c.contract ?? c.key.split("::")[1] ?? c.key}
          </Chip>
        ))}
        {list.length > CONTRACTS_PREVIEW && (
          <button
            type="button"
            onClick={() => setShowAll((s) => ({ ...s, [company]: !all }))}
            className="text-label px-2 py-1 text-accent hover:underline"
          >
            {all ? "Masquer" : `+${list.length - CONTRACTS_PREVIEW} contrats`}
          </button>
        )}
      </div>
    );
  }

  if (options.status === "error") {
    return (
      <button
        type="button"
        onClick={options.reload}
        className="text-meta text-warn hover:underline text-left"
      >
        Impossible de charger le référencement. Cliquez pour réessayer.
      </button>
    );
  }

  return (
    <EntityMultiSelect
      placeholder={
        options.status === "loading" ? "Chargement du référencement…" : "Rechercher un assureur…"
      }
      options={insurerOpts}
      selected={insurers}
      onToggle={toggleInsurer}
      emptySuggestions={partnerSuggest}
      emptyHeader="Vos partenaires"
      renderChildren={contractsFor}
    />
  );
}
