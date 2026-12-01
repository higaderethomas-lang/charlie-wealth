// Télécharge le DICI d'un fonds. Même chemin que le rapport PowerPoint — requête, blob,
// ancre — et pour la même raison : c'est le seul qui survive au mur de contact.
//
// 🛑 NE PAS REVENIR À `window.open(kid_url)`. Un onglet ouvert après la soumission du
// formulaire ne part plus du geste de l'utilisateur, et le navigateur le bloque : la
// personne donnerait ses coordonnées et n'obtiendrait rien. Le DICI ne pourrait alors
// pas être mis derrière le mur.

export async function downloadDici(isin: string): Promise<void> {
  const code = (isin ?? "").trim().toUpperCase();
  if (!code) return;

  const res = await fetch(`/api/dici/${encodeURIComponent(code)}`);
  // Le document vient d'un tiers : il peut avoir disparu. Repli sur l'ouverture directe
  // plutôt que rien — ce clic-ci part encore du geste de l'utilisateur quand les
  // coordonnées sont déjà connues.
  if (!res.ok) {
    window.open(`/api/dici/${encodeURIComponent(code)}`, "_blank");
    return;
  }

  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = `dici-${code}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
