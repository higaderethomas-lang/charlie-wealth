"use client";

import { Card } from "@/components/ui/Card";
import { CardTitle } from "@/components/ui/SectionLabel";
import { ImporterVl } from "@/components/vl/ImporterVl";

/** « Historiques de VL » : import groupé des valeurs liquidatives des fonds déposés. */
export function HistoriqueVl() {
  return (
    <Card className="p-5 sm:p-6 space-y-4">
      <CardTitle>Historiques de VL</CardTitle>
      <p className="text-meta text-muted max-w-[72ch]">
        Les valeurs liquidatives des fonds servent aux corrélations, aux pertes maximales et aux scénarios de crise.
        Importez un fichier CSV ou Excel avec trois colonnes : ISIN, date et VL. Pour un seul fonds, l&apos;import se
        fait aussi depuis sa fiche, avec deux colonnes : date et VL.
      </p>
      <div className="flex">
        <ImporterVl libelle="Importer un fichier de VL" />
      </div>
    </Card>
  );
}
