import type { ApiErrorBody } from "@dogear/shared";

// The fetch wrapper for the Dogear API, the same rules as the web app's
// (apps/web/src/lib/api-client.ts): the token on every request, JSON only with
// a body, and on a 401 one refresh and one retry, then sign out. Everything it
// needs comes in as `deps`, so tests can pass fakes.

export type ApiClientDeps = {
  baseUrl: string;
  fetch: typeof globalThis.fetch;
  // The current access token, or null when signed out.
  getAccessToken: () => Promise<string | null>;
  // Ask Supabase for a new session. Returns the new access token, or null if
  // the session cannot be refreshed (refresh token expired or revoked).
  refreshSession: () => Promise<string | null>;
  signOut: () => Promise<void>;
};

type FieldError = NonNullable<ApiErrorBody["error"]["fields"]>[number];

// The one message for a 429 (too many requests).
export const RATE_LIMITED_MESSAGE = "Too many requests. Wait a moment and try again.";

// Every failed request throws this, with the API's error code and any
// per-field messages, so forms can show errors next to the right inputs.
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: FieldError[] = [],
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

type RequestOptions = { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown };

export function createApiClient(deps: ApiClientDeps) {
  // If several requests get a 401 at the same moment, they share one refresh
  // instead of each starting its own.
  let refreshInFlight: Promise<string | null> | null = null;
  function refreshOnce(): Promise<string | null> {
    refreshInFlight ??= deps.refreshSession().finally(() => {
      refreshInFlight = null;
    });
    return refreshInFlight;
  }

  async function send(path: string, options: RequestOptions, token: string | null) {
    const hasBody = options.body !== undefined;
    const headers: Record<string, string> = {};
    if (token) headers.authorization = `Bearer ${token}`;
    // Only with a body: the API rejects a bodyless request (e.g. DELETE) that
    // says its body is JSON.
    if (hasBody) headers["content-type"] = "application/json";

    try {
      return await deps.fetch(`${deps.baseUrl}${path}`, {
        method: options.method ?? "GET",
        headers,
        ...(hasBody && { body: JSON.stringify(options.body) }),
      });
    } catch {
      throw new ApiRequestError(0, "network", "Could not reach Dogear. Check your connection.");
    }
  }

  async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    let res = await send(path, options, await deps.getAccessToken());

    // supabase-js normally refreshes tokens before they expire, so a 401 is
    // rare: the laptop slept past expiry, or the session was revoked. Try one
    // refresh and one retry; if that still fails, the session is really gone.
    if (res.status === 401) {
      const newToken = await refreshOnce();
      if (newToken) res = await send(path, options, newToken);
      if (!newToken || res.status === 401) {
        await deps.signOut();
        throw new ApiRequestError(401, "unauthorized", "Your session ended. Sign in again.");
      }
    }

    if (res.status === 204) return undefined as T;

    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const error = (data as ApiErrorBody | null)?.error;
      // Too many requests (the API's rate limit, or a proxy's): one friendly
      // message, whatever the body says. A used-up lookup limit keeps its own.
      if (res.status === 429 && error?.code !== "lookup_limit") {
        throw new ApiRequestError(429, error?.code ?? "rate_limited", RATE_LIMITED_MESSAGE);
      }
      throw new ApiRequestError(
        res.status,
        error?.code ?? "unknown",
        error?.message ?? "Something went wrong. Try again.",
        error?.fields,
      );
    }
    return data as T;
  }

  return { request };
}

export type ApiClient = ReturnType<typeof createApiClient>;
