import { describe, expect, it, vi } from "vitest";
import { ApiRequestError, createApiClient } from "./api-client";

const json = (status: number, body: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function setup(responses: Response[], tokens = { current: "t1" as string | null, refreshed: "t2" as string | null }) {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => responses.shift() ?? json(500, {}));
  const deps = {
    baseUrl: "http://127.0.0.1:3000",
    fetch: fetch as unknown as typeof globalThis.fetch,
    getAccessToken: vi.fn(async () => tokens.current),
    refreshSession: vi.fn(async () => tokens.refreshed),
    signOut: vi.fn(async () => {}),
  };
  return { client: createApiClient(deps), fetch, deps };
}

describe("api client", () => {
  it("sends the token, and JSON only with a body", async () => {
    const { client, fetch } = setup([json(200, { match: null })]);
    await client.request("/applications/match", { method: "POST", body: { url: "https://x.example/" } });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("http://127.0.0.1:3000/applications/match");
    expect(init?.headers).toEqual({ authorization: "Bearer t1", "content-type": "application/json" });
  });

  it("on a 401, refreshes once and retries once", async () => {
    const { client, fetch, deps } = setup([json(401, {}), json(200, { ok: true })]);
    await expect(client.request("/x")).resolves.toEqual({ ok: true });
    expect(deps.refreshSession).toHaveBeenCalledTimes(1);
    expect((fetch.mock.calls[1]![1]?.headers as Record<string, string>).authorization).toBe("Bearer t2");
    expect(deps.signOut).not.toHaveBeenCalled();
  });

  it("signs out when the retry is still a 401, or the refresh fails", async () => {
    const a = setup([json(401, {}), json(401, {})]);
    await expect(a.client.request("/x")).rejects.toMatchObject({ status: 401 });
    expect(a.deps.signOut).toHaveBeenCalledTimes(1);
    expect(a.fetch).toHaveBeenCalledTimes(2);

    const b = setup([json(401, {})], { current: "t1", refreshed: null });
    await expect(b.client.request("/x")).rejects.toMatchObject({ status: 401 });
    expect(b.deps.signOut).toHaveBeenCalledTimes(1);
    expect(b.fetch).toHaveBeenCalledTimes(1);
  });

  it("turns API errors and network failures into ApiRequestError", async () => {
    const { client } = setup([json(400, { error: { code: "invalid_input", message: "Bad.", fields: [{ path: "company", message: "Required." }] } })]);
    const error = await client.request("/x").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ status: 400, code: "invalid_input", fields: [{ path: "company", message: "Required." }] });

    const offline = createApiClient({ ...setup([]).deps, fetch: (async () => { throw new TypeError("Failed to fetch"); }) as typeof globalThis.fetch });
    await expect(offline.request("/x")).rejects.toMatchObject({ status: 0, code: "network" });
  });

  it("a 429 shows the friendly message, whatever the body says", async () => {
    const { client } = setup([json(429, { error: { code: "rate_limited", message: "x" } }), new Response("busy", { status: 429 })]);
    for (let i = 0; i < 2; i++) {
      const error = await client.request("/applications").catch((e) => e);
      expect(error).toBeInstanceOf(ApiRequestError);
      expect(error).toMatchObject({ status: 429, message: "Too many requests. Wait a moment and try again." });
    }
  });
});
