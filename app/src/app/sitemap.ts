import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// Plan minimal : l'outil tourne chez chaque CGP, hors moteurs de recherche. Il reste
// parce que la garde des simulateurs hors périmètre
// (test/simulateursHorsPerimetre.regression-1) le relit.
const PAGES = ["/", "/recherche", "/portefeuille"];

export default function sitemap(): MetadataRoute.Sitemap {
  return PAGES.map((path) => ({ url: `${SITE_URL}${path}` }));
}
