import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import type { ScreenerFiltersResponse } from "@/lib/types";
import { dbFailure } from "@/lib/apiError";

export const dynamic = "force-dynamic";

// GET /api/screener/filters
// Dynamic filter values with counts — via server-side SQL RPC, cached 5 minutes.
export async function GET(_req: NextRequest): Promise<NextResponse> {
  const { data, error } = await db.rpc("get_screener_filter_options");

  if (error) return dbFailure("screener/filters", error);

  return NextResponse.json(data as unknown as ScreenerFiltersResponse, {
    headers: {
      "Cache-Control": "public, s-maxage=300, stale-while-revalidate=60",
    },
  });
}
