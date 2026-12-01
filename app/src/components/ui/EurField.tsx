"use client";

// Saisie d'un montant en euros. Source UNIQUE de ce champ dans l'app.
//
// Trois composants le rendaient différemment : les simulateurs affichaient
// « 250 000 », les frais et le profil client « 250000 » — alors que leur
// placeholder, lui, montrait « ex : 50 000 ». Le champ promettait un format
// qu'il refusait ensuite d'appliquer.
//
// `type="text"` et non `number` : un input numérique refuse les séparateurs de
// milliers, et ses flèches natives n'ont aucun sens sur un montant à six
// chiffres. `inputMode="numeric"` garde le pavé numérique sur mobile.
//
// Reformater à chaque frappe déplace le curseur à la fin, ce qui rend toute
// correction en milieu de montant impossible : on repère la position en NOMBRE
// DE CHIFFRES avant le curseur, puis on la retrouve après reformatage. Sans ça,
// corriger « 250 000 » en « 2 590 000 » puis frapper le chiffre suivant l'écrit
// à la fin, et le montant est faux sans que rien ne le signale.

import { useLayoutEffect, useRef } from "react";

export function EurField({
  value,
  onChange,
  onBlur,
  placeholder,
  className,
  ariaLabel,
  id,
  describedBy,
}: {
  /** Montant courant. `null`/`undefined` rendent un champ vide. */
  value: number | null | undefined;
  /** Rappelé à chaque frappe ; `undefined` quand le champ est vidé. */
  onChange: (v: number | undefined) => void;
  onBlur?: () => void;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
  /** Rattache un `<label htmlFor>` visible — préféré à `ariaLabel` quand le
   *  libellé est déjà à l'écran : le clic sur le libellé donne alors le focus. */
  id?: string;
  /** Id du texte d'aide sous le champ, lu après le libellé. */
  describedBy?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const digitsBeforeCaret = useRef<number | null>(null);
  const shown = typeof value === "number" ? value.toLocaleString("fr-FR") : "";

  useLayoutEffect(() => {
    const el = ref.current;
    const target = digitsBeforeCaret.current;
    digitsBeforeCaret.current = null;
    if (!el || target === null) return;
    let pos = 0;
    let seen = 0;
    while (pos < el.value.length && seen < target) {
      if (/\d/.test(el.value[pos])) seen++;
      pos++;
    }
    el.setSelectionRange(pos, pos);
  });

  return (
    <input
      ref={ref}
      type="text"
      inputMode="numeric"
      className={className}
      value={shown}
      placeholder={placeholder}
      aria-label={ariaLabel}
      id={id}
      aria-describedby={describedBy}
      onBlur={onBlur}
      onChange={(e) => {
        const raw = e.target.value;
        const caret = e.target.selectionStart ?? raw.length;
        digitsBeforeCaret.current = raw.slice(0, caret).replace(/\D/g, "").length;
        const digits = raw.replace(/\D/g, "");
        onChange(digits === "" ? undefined : Number(digits));
      }}
    />
  );
}
