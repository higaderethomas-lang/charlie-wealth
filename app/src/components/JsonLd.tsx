import { jsonLdString } from "@/lib/seo";

/** Données structurées d'une page, rendues côté serveur dans le HTML initial. */
export function JsonLd({ data }: { data: Record<string, unknown> | Record<string, unknown>[] }) {
  return (
    <script
      type="application/ld+json"
      // Contenu sérialisé par `jsonLdString`, qui neutralise `<`.
      dangerouslySetInnerHTML={{ __html: jsonLdString(data) }}
    />
  );
}
