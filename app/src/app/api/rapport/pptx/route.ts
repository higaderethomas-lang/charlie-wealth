import { NextRequest, NextResponse } from "next/server";
import { fabriquerRapportFonds } from "@/lib/fondsRapport";
import { parseDeckBranding, type DeckBranding } from "@/lib/pptx/serverBranding";

export const runtime = "nodejs";

// Rapport de fonds en PowerPoint (fiche unique ou comparatif). Deux entrées :
//   • GET  — lien direct (?isins=), sans marque : deck aux couleurs Charlie.
//   • POST — { isins, branding } : marque du cabinet (couleur + logo PNG) pour
//     teinter le deck. Le logo étant trop volumineux pour une query string, la
//     personnalisation passe forcément par POST.

async function buildRapport(
  isinsRaw: string[],
  branding: DeckBranding,
  req: NextRequest,
): Promise<NextResponse> {
  // La fabrication vit dans `lib/fondsRapport`, partagée avec la refabrication du
  // document envoyé par mail (`lib/resultatDeck`). Ce qui reste ici, ce sont les
  // en-têtes de la réponse.
  const rapport = await fabriquerRapportFonds(isinsRaw, branding);
  if (!rapport) {
    return NextResponse.json({ error: "Fonds introuvables" }, { status: 404 });
  }
  const { deck } = rapport;

  const buffer = (await deck.write({ outputType: "nodebuffer" })) as Buffer;

  const date = new Date().toISOString().split("T")[0];
  return new NextResponse(buffer as unknown as BodyInit, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "Content-Disposition": `attachment; filename="rapport-fonds-${date}.pptx"`,
    },
  });
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const isins = (url.searchParams.get("isins") ?? "").split(",");
  return buildRapport(isins, { accent: null, logo: null, orgName: null }, req);
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "JSON attendu" }, { status: 400 });
  }
  const raw = body.isins;
  const isins = Array.isArray(raw) ? raw.map(String) : String(raw ?? "").split(",");
  return buildRapport(isins, parseDeckBranding(body.branding), req);
}
