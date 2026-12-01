import { loadStoredBranding, logoToPng } from "@/lib/branding";

// Télécharge le rapport de fonds (fiche ou comparatif) en PowerPoint, teinté à la
// marque du cabinet. Le logo (data URI PNG) est trop volumineux pour une query
// string : on passe donc par POST. Repli GET (couleurs Charlie) si le POST échoue.
export async function downloadRapportPptx(isins: string[]): Promise<void> {
  const list = [...new Set(isins.filter(Boolean))].slice(0, 20);
  if (list.length === 0) return;

  const save = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rapport-fonds-${new Date().toISOString().split("T")[0]}.pptx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  const fallback = () => window.open(`/api/rapport/pptx?isins=${list.join(",")}`, "_blank");

  try {
    const brand = loadStoredBranding();
    const logo = brand.enabled && brand.logo ? await logoToPng(brand.logo) : null;
    const res = await fetch("/api/rapport/pptx", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        isins: list,
        branding: {
          accent: brand.enabled ? brand.accent : null,
          logo,
          orgName: brand.enabled ? brand.orgName : null,
        },
      }),
    });
    if (!res.ok) return void fallback();
    save(await res.blob());
  } catch {
    fallback();
  }
}
