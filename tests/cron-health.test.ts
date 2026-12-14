import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/cron/health/route";
import { crons } from "../vercel.json";

const fetchMock = vi.fn<typeof fetch>();

function invoke(token: string) {
  return GET(new Request(`https://example.org${crons[0].path}`, {
    headers: { authorization: `Bearer ${token}` },
  }));
}

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "test-secret");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon");
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  fetchMock.mockReset();
});

it("rejects invalid or unconfigured credentials before querying", async () => {
  expect((await invoke("invalid")).status).toBe(401);
  vi.stubEnv("CRON_SECRET", undefined);
  expect((await invoke("undefined")).status).toBe(401);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("queries one id with the anon key on each invocation", async () => {
  fetchMock.mockImplementation(async () => Response.json([]));
  for (let i = 0; i < 2; i++) {
    expect((await invoke("test-secret")).status).toBe(204);
  }
  expect(fetchMock).toHaveBeenCalledTimes(2);
  for (const [url, init] of fetchMock.mock.calls) {
    expect(String(url)).toBe("https://example.supabase.co/rest/v1/configs?select=id&limit=1");
    expect(new Headers(init?.headers).get("apikey")).toBe("test-anon");
  }
});

it("logs database diagnostics without exposing them in the response", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const error = { code: "42501", hint: "check grants", message: "denied" };
  fetchMock.mockResolvedValue(Response.json(error, { status: 403 }));
  const response = await invoke("test-secret");
  expect(response.status).toBe(503);
  expect(await response.text()).toBe("");
  expect(log).toHaveBeenCalledWith(expect.any(String), {
    status: 403, code: error.code, hint: error.hint,
  });
});
