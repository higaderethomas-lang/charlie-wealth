"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Btn } from "@/components/ui/Btn";
import { posterContrat } from "./libelles";

/** Bouton de la fiche d'un contrat du catalogue qui n'est pas dans la gamme. */
export function AjouterALaGamme({ assureur, contrat }: { assureur: string; contrat: string }) {
  const router = useRouter();
  const [envoi, setEnvoi] = useState(false);
  return (
    <Btn
      size="sm"
      variant="outline"
      disabled={envoi}
      onClick={async () => {
        setEnvoi(true);
        try {
          const r = await posterContrat({ assureur, contrat, origine: "catalogue" });
          if (r.ok) router.refresh();
        } finally {
          setEnvoi(false);
        }
      }}
    >
      Ajouter à ma gamme
    </Btn>
  );
}
