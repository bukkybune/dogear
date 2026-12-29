import { describe, expect, it, vi } from "vitest";
import { ApiRequestError, createApiClient, type ApiClientDeps } from "./api-client";

// A fake fetch that answers from a queue of responses and records each call.
function fakeFetch(...responses: Array<{ status: number; body?: unknown }>) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fn = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (!next) throw new Error("unexpected extra request");
    return new Response(next.body === undefined ? null : JSON.stringify(next.body), {
      status: next.status,
    });
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

function setup(fetchFn: typeof fetch, overrides: Partial<ApiClientDeps> = {}) {
  const deps = {
    baseUrl: "/api",
    fetch: fetchFn,
    getAccessToken: vi.fn(async () => "token-1"),
    refreshSession: vi.fn(async () => "token-2"),
    signOut: vi.fn(async () => {}),
    ...overrides,
  };
  return { client: createApiClient(deps), deps };
}

const headersOf = (init: RequestInit) => init.headers as Record<string, string>;

describe("headers", () => {
  it("attaches the access token", async () => {
    const f = fakeFetch({ status: 200, body: { ok: true } });
    await setup(f.fn).client.request("/me");
    expect(f.calls[0]?.url).toBe("/api/me");
    expect(headersOf(f.calls[0]!.init).authorization).toBe("Bearer token-1");
  });

  it("sends Content-Type: application/json only when there is a body", async () => {
    const f = fakeFetch({ status: 200, body: {} }, { status: 201, body: {} }, { status: 204 });
    const { client } = setup(f.fn);
    await client.request("/applications");
    await client.request("/applications", { method: "POST", body: { company: "Acme" } });
    await client.request("/applications/1", { method: "DELETE" });

    const [get, post, del] = f.calls.map((c) => headersOf(c.init));
    expect(get).not.toHaveProperty("content-type");
    expect(post?.["content-type"]).toBe("application/json");
    expect(f.calls[1]?.init.body).toBe(JSON.stringify({ company: "Acme" }));
    expect(del).not.toHaveProperty("content-type");
    expect(f.calls[2]?.init.body).toBeUndefined();
  });
});

describe("responses", () => {
  it("returns undefined for 204 No Content", async () => {
    const f = fakeFetch({ status: 204 });
    await expect(setup(f.fn).client.request("/x", { method: "DELETE" })).resolves.toBeUndefined();
  });

  it("turns an API error into ApiRequestError with code and fields, without refreshing", async () => {
    const body = {
      error: {
        code: "invalid_input",
        message: "Some fields are missing or invalid.",
        fields: [{ path: "jobUrl", message: "Use a link that starts with http:// or https://." }],
      },
    };
    const f = fakeFetch({ status: 400, body });
    const { client, deps } = setup(f.fn);

    const error = await client.request("/applications", { method: "POST", body: {} }).catch((e) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ status: 400, code: "invalid_input", fields: body.error.fields });
    expect(deps.refreshSession).not.toHaveBeenCalled();
  });

  it("a 429 shows the friendly message, whatever the body says (or with no body); a used-up lookup limit keeps its own", async () => {
    for (const body of [{ error: { code: "rate_limited", message: "x" } }, undefined]) {
      const error = await setup(fakeFetch({ status: 429, body }).fn).client.request("/x").catch((e) => e);
      expect(error).toMatchObject({ status: 429, code: "rate_limited", message: "Too many requests. Wait a moment and try again." });
    }
    const lookup = await setup(fakeFetch({ status: 429, body: { error: { code: "lookup_limit", message: "You've used your 10 suggestions for today. Try again later." } } }).fn)
      .client.request("/x")
      .catch((e) => e);
    expect(lookup).toMatchObject({ code: "lookup_limit", message: "You've used your 10 suggestions for today. Try again later." });
  });

  it("reports a network failure as code 'network'", async () => {
    const failing = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    await expect(setup(failing).client.request("/me")).rejects.toMatchObject({ code: "network" });
  });
});

describe("401: one refresh, one retry, then sign out", () => {
  it("refreshes, retries with the new token, and succeeds", async () => {
    const f = fakeFetch({ status: 401 }, { status: 200, body: { id: "u1" } });
    const { client, deps } = setup(f.fn);

    await expect(client.request("/me")).resolves.toEqual({ id: "u1" });
    expect(deps.refreshSession).toHaveBeenCalledTimes(1);
    expect(headersOf(f.calls[1]!.init).authorization).toBe("Bearer token-2");
    expect(deps.signOut).not.toHaveBeenCalled();
  });

  it("signs out when the retry is also a 401, and does not loop", async () => {
    const f = fakeFetch({ status: 401 }, { status: 401 });
    const { client, deps } = setup(f.fn);

    await expect(client.request("/me")).rejects.toMatchObject({ status: 401, code: "unauthorized" });
    expect(f.calls).toHaveLength(2);
    expect(deps.refreshSession).toHaveBeenCalledTimes(1);
    expect(deps.signOut).toHaveBeenCalledTimes(1);
  });

  it("signs out without retrying when the refresh fails", async () => {
    const f = fakeFetch({ status: 401 });
    const { client, deps } = setup(f.fn, { refreshSession: vi.fn(async () => null) });

    await expect(client.request("/me")).rejects.toMatchObject({ status: 401 });
    expect(f.calls).toHaveLength(1);
    expect(deps.signOut).toHaveBeenCalledTimes(1);
  });

  it("shares one refresh between requests that get a 401 at the same time", async () => {
    const f = fakeFetch(
      { status: 401 },
      { status: 401 },
      { status: 200, body: { n: 1 } },
      { status: 200, body: { n: 2 } },
    );
    let resolveRefresh: (token: string) => void = () => {};
    const refreshSession = vi.fn(
      () => new Promise<string | null>((resolve) => (resolveRefresh = resolve)),
    );
    const { client } = setup(f.fn, { refreshSession });

    const both = Promise.all([client.request("/a"), client.request("/b")]);
    await vi.waitFor(() => expect(refreshSession).toHaveBeenCalled());
    resolveRefresh("token-2");

    await expect(both).resolves.toHaveLength(2);
    expect(refreshSession).toHaveBeenCalledTimes(1);
  });
});
