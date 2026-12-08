"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Btn } from "@/components/ui/Btn";
import { Upload } from "@/components/ui/icons";

/** Phrase de résultat : « SRI, frais d'entrée et frais de sortie ajoutés depuis le DICI. » */
export function phraseComplement(libelles: string[]): string {
  if (libelles.length === 0) return "Le DICI n'apporte rien de plus : les informations qu'il contient sont déjà renseignées.";
  const liste =
    libelles.length === 1 ? libelles[0]! : `${libelles.slice(0, -1).join(", ")} et ${libelles[libelles.length - 1]}`;
  // « frais » est toujours pluriel : « frais courants ajoutés ».
  const pluriel = libelles.length > 1 || /^frais\b/.test(libelles[0]!);
  const feminin = libelles.length === 1 && /^(date|devise|soci[ée]t[ée])\b/.test(libelles[0]!);
  const phrase = `${liste} ${pluriel ? "ajoutés" : feminin ? "ajoutée" : "ajouté"} depuis le DICI.`;
  return phrase.charAt(0).toUpperCase() + phrase.slice(1);
}

/** Dépôt du DICI d'un fonds pour compléter sa fiche (champs vides seulement). */
export function CompleterDici({ isin }: { isin: string }) {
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
      const octets = new Uint8Array(await f.arrayBuffer());
      let bin = "";
      for (let i = 0; i < octets.length; i += 0x8000) bin += String.fromCharCode(...octets.subarray(i, i + 0x8000));
      const res = await fetch(`/api/funds/${encodeURIComponent(isin)}/dici`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file_base64: btoa(bin) }),
      });
      const corps = (await res.json().catch(() => null)) as { libelles?: string[]; message?: string } | null;
      if (!res.ok) {
        setMessage({ texte: corps?.message ?? "Le DICI n'a pas pu être lu.", erreur: true });
        return;
      }
      setMessage({ texte: phraseComplement(corps?.libelles ?? []), erreur: false });
      if ((corps?.libelles ?? []).length > 0) router.refresh();
    } catch {
      setMessage({ texte: "Le DICI n'a pas pu être lu. Recommencez.", erreur: true });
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
        title="Remplit les informations manquantes de la fiche à partir du DICI du fonds (PDF)"
      >
        <Upload size={13} />
        Compléter avec le DICI
      </Btn>
      <input
        ref={entree}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        aria-label="DICI du fonds"
        onChange={(e) => void deposer(e.target.files?.[0])}
      />
      {message && (
        <p role={message.erreur ? "alert" : "status"} className={`text-caption max-w-[28ch] ${message.erreur ? "text-danger" : "text-ink-2"}`}>
          {message.texte}
        </p>
      )}
    </div>
  );
}
