"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  CabinetSettings,
  CABINET_EVENT,
  CabinetContract,
  EMPTY_CABINET,
  cabinetContract,
  loadStoredCabinet,
} from "@/lib/cabinet";

// Fournisseur des paramètres STRUCTURELS du cabinet (assureurs partenaires,
// contrats + conventions de rétrocession, honoraires). Même pattern que
// BrandProvider : lit le localStorage une fois, écoute l'événement interne
// (même onglet) et `storage` (autres onglets), et rediffuse en direct. Ainsi
// une modification dans « Mon cabinet » se répercute immédiatement sur la
// recherche, les portefeuilles, les frais et la pastille du rail — sans reload.

interface CabinetContextValue {
  cabinet: CabinetSettings;
  /** Assureurs partenaires (raccourci de `cabinet.insurers`). */
  insurers: string[];
  /** true dès qu'au moins un assureur partenaire est renseigné. */
  configured: boolean;
  /** Convention du contrat `key`, ou null si non renseignée. */
  contract: (key: string) => CabinetContract | null;
  /** Relit le localStorage (après une modification dans « Mon cabinet »). */
  refresh: () => void;
}

const CabinetContext = createContext<CabinetContextValue | null>(null);

export function CabinetProvider({ children }: { children: React.ReactNode }) {
  const [cabinet, setCabinet] = useState<CabinetSettings>(EMPTY_CABINET);

  const refresh = useCallback(() => {
    setCabinet(loadStoredCabinet());
  }, []);

  // Chargement initial + écoute des changements (même onglet via l'événement
  // custom, autres onglets via storage).
  useEffect(() => {
    refresh();
    const onChange = () => refresh();
    window.addEventListener(CABINET_EVENT, onChange);
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener(CABINET_EVENT, onChange);
      window.removeEventListener("storage", onChange);
    };
  }, [refresh]);

  const value = useMemo<CabinetContextValue>(
    () => ({
      cabinet,
      insurers: cabinet.insurers,
      configured: cabinet.insurers.length > 0,
      contract: (key: string) => cabinetContract(cabinet, key),
      refresh,
    }),
    [cabinet, refresh],
  );

  return <CabinetContext.Provider value={value}>{children}</CabinetContext.Provider>;
}

export function useCabinet(): CabinetContextValue {
  const ctx = useContext(CabinetContext);
  if (!ctx) throw new Error("useCabinet must be used within CabinetProvider");
  return ctx;
}
