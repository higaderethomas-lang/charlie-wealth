// @vitest-environment node
import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/freshness", () => ({ readFreshnessMemo: vi.fn() }));
import { readFreshnessMemo } from "@/lib/freshness";
import { GET } from "@/app/api/health/route";

describe("sonde : le lanceur reconnaît Charlie Wealth", () => {
  it("se nomme quand tout va bien", async () => {
    vi.mocked(readFreshnessMemo).mockResolvedValue({ status: "ok" } as never);
    expect(await (await GET({} as never)).json()).toEqual({ app: "charlie-wealth", status: "ok" });
  });
  it("se nomme aussi en erreur", async () => {
    vi.mocked(readFreshnessMemo).mockResolvedValue(null as never);
    expect(await (await GET({} as never)).json()).toEqual({ app: "charlie-wealth", status: "error" });
  });
});
