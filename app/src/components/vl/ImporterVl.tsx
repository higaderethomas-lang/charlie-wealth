"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Btn } from "@/components/ui/Btn";
import { Upload } from "@/components/ui/icons";

type Bilan = { ecrits: { isin: string; points: number; du: string; au: string }[]; inconnus: number; lignesIgnorees: number };

const jour = (iso: string) => iso.split("-").reverse().join("/");
const nb = (n: number) => new Intl.NumberFormat("fr-FR").format(n);

/** Phrase de résultat d'un import de VL. */
export function phraseImportVl(b: Bilan): string {
  const points = b.ecrits.reduce((s, e) => s + e.points, 0);
  const du = b.ecrits.map((e) => e.du).sort()[0]!;
  const au = b.ecrits.map((e) => e.au).sort().at(-1)!;
  const fonds = b.ecrits.length > 1 ? ` pour ${b.ecrits.length} fonds` : "";
  let phrase = `${nb(points)} valeur${points > 1 ? "s" : ""} liquidative${points > 1 ? "s" : ""} importée${points > 1 ? "s" : ""}${fonds}, du ${jour(du)} au ${jour(au)}.`;
  if (b.inconnus > 0) phrase += ` ${b.inconnus} fonds absent${b.inconnus > 1 ? "s" : ""} de votre base ignoré${b.inconnus > 1 ? "s" : ""}.`;
  if (b.lignesIgnorees > 0) phrase += ` ${nb(b.lignesIgnorees)} ligne${b.lignesIgnorees > 1 ? "s" : ""} illisible${b.lignesIgnorees > 1 ? "s" : ""} ignorée${b.lignesIgnorees > 1 ? "s" : ""}.`;
  return phrase;
}

/**
 * Import d'un historique de VL (CSV ou Excel). Avec `isin` : le fichier peut se
 * limiter à deux colonnes, date et VL. Sans : il lui faut une colonne ISIN.
 */
export function ImporterVl({ isin, libelle = "Importer l'historique des VL" }: { isin?: string; libelle?: string }) {
  const router = useRouter();
  const entree = useRef<HTMLInputElement>(null);
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState<{ texte: string; erreur: boolean } | null>(null);

  async function deposer(f: File | undefined) {
    if (entree.current) entree.current.value = "";
    if (!f) return;
    setEnvoi(true);
    setMessage(null);
    try {
      const form = new FormData();
      form.append("fichier", f);
      if (isin) form.append("isin", isin);
      const res = await fetch("/api/reglages/vl", { method: "POST", body: form });
      const corps = (await res.json().catch(() => null)) as (Bilan & { message?: string }) | null;
      if (!res.ok || !corps) {
        setMessage({ texte: corps?.message ?? "Ce fichier n'a pas pu être importé.", erreur: true });
        return;
      }
      setMessage({ texte: phraseImportVl(corps), erreur: false });
      router.refresh();
    } catch {
      setMessage({ texte: "Ce fichier n'a pas pu être importé. Recommencez.", erreur: true });
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <Btn
        variant="outline"
        size="sm"
        loading={envoi}
        onClick={() => entree.current?.click()}
        title={isin ? "Fichier CSV ou Excel avec une colonne de dates et une colonne de VL" : "Fichier CSV ou Excel avec des colonnes ISIN, date et VL"}
      >
        <Upload size={13} />
        {libelle}
      </Btn>
      <input
        ref={entree}
        type="file"
        accept=".csv,.txt,.xls,.xlsx"
        className="hidden"
        aria-label="Historique des valeurs liquidatives"
        onChange={(e) => void deposer(e.target.files?.[0])}
      />
      {message && (
        <p role={message.erreur ? "alert" : "status"} className={`text-caption max-w-[40ch] ${message.erreur ? "text-danger" : "text-ink-2"}`}>
          {message.texte}
        </p>
      )}
    </div>
  );
}
