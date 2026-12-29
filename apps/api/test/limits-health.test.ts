// Request rate limits (in memory), GET /health and /health/ready, and CORS
// from WEB_ORIGINS. Builds its own apps with the real limits
// (test/setup.ts raises them for every other test file).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp, type AppDeps } from "../src/app";
import { sql } from "../src/db/client";
import { bearer, signInTwoUsers } from "./helpers";

let users: Awaited<ReturnType<typeof signInTwoUsers>>;

// An app built with the given environment, restored right after building.
async function appWith(env: Record<string, string | undefined>, deps: AppDeps = {}) {
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(env)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  try {
    const app = buildApp({}, deps);
    await app.ready();
    return app;
  } finally {
    for (const [k, v] of Object.entries(saved)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
}
const realLimits = { RATE_LIMIT_MULTIPLIER: "1" };

beforeAll(async () => {
  const app = buildApp();
  users = await signInTwoUsers(app);
  await app.close();
});
afterAll(async () => {
  await sql.end();
});

describe("rate limits", () => {
  it("120 requests a minute per user by default; the 121st is 429 rate_limited with Retry-After; another user is not affected", async () => {
    const app = await appWith(realLimits);
    const me = (token: string) => app.inject({ method: "GET", url: "/me", headers: bearer(token) });
    for (let i = 0; i < 120; i++) expect((await me(users.tokenA)).statusCode).toBe(200);
    const res = await me(users.tokenA);
    expect(res.statusCode).toBe(429);
    expect(res.json()).toEqual({ error: { code: "rate_limited", message: "Too many requests. Wait a moment and try again." } });
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
    expect((await me(users.tokenB)).statusCode).toBe(200);
    await app.close();
  });

  it("public routes count per client address; X-Forwarded-For is ignored unless TRUST_PROXY=true", async () => {
    const untrusted = await appWith({ ...realLimits, TRUST_PROXY: undefined });
    for (let i = 0; i < 120; i++) await untrusted.inject({ method: "GET", url: "/health", headers: { "x-forwarded-for": `203.0.113.${i % 250}` } });
    // A faked address does not get a fresh allowance: still the same client.
    expect((await untrusted.inject({ method: "GET", url: "/health", headers: { "x-forwarded-for": "198.51.100.7" } })).statusCode).toBe(429);
    await untrusted.close();

    const trusted = await appWith({ ...realLimits, TRUST_PROXY: "true" });
    for (let i = 0; i < 120; i++) await trusted.inject({ method: "GET", url: "/health", headers: { "x-forwarded-for": "203.0.113.1" } });
    expect((await trusted.inject({ method: "GET", url: "/health", headers: { "x-forwarded-for": "203.0.113.1" } })).statusCode).toBe(429);
    // Behind the host's proxy, another real client has its own allowance.
    expect((await trusted.inject({ method: "GET", url: "/health", headers: { "x-forwarded-for": "198.51.100.7" } })).statusCode).toBe(200);
    await trusted.close();
  });
});

describe("health", () => {
  it("GET /health: no auth, only the status", async () => {
    const app = await appWith({});
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
    await app.close();
  });

  it("GET /health/ready: 200 when the database answers, 503 when it does not; nothing else in the body", async () => {
    const ok = await appWith({});
    const res = await ok.inject({ method: "GET", url: "/health/ready" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
    await ok.close();
    const down = await appWith({}, { readyCheck: async () => Promise.reject(new Error("connection refused at db.secret-host:5432")) });
    const bad = await down.inject({ method: "GET", url: "/health/ready" });
    expect(bad.statusCode).toBe(503);
    expect(bad.json()).toEqual({ status: "unavailable" });
    expect(bad.body).not.toMatch(/secret|5432|refused/);
    await down.close();
  });
});

describe("CORS (WEB_ORIGINS)", () => {
  const preflight = (app: Awaited<ReturnType<typeof appWith>>, origin: string) =>
    app.inject({ method: "OPTIONS", url: "/me", headers: { origin, "access-control-request-method": "GET", "access-control-request-headers": "authorization" } });

  it("allows only the listed web origins", async () => {
    const app = await appWith({ WEB_ORIGINS: "https://dogear.example, https://www.dogear.example/" });
    const allowed = await preflight(app, "https://dogear.example");
    expect(allowed.headers["access-control-allow-origin"]).toBe("https://dogear.example");
    expect(String(allowed.headers["access-control-allow-headers"])).toMatch(/authorization/i);
    expect((await preflight(app, "https://www.dogear.example")).headers["access-control-allow-origin"]).toBe("https://www.dogear.example");
    expect((await preflight(app, "https://evil.example")).headers["access-control-allow-origin"]).toBeUndefined();
    const real = await app.inject({ method: "GET", url: "/me", headers: { origin: "https://dogear.example", ...bearer(users.tokenA) } });
    expect(real.headers["access-control-allow-origin"]).toBe("https://dogear.example");
    expect(real.headers["access-control-allow-credentials"]).toBeUndefined();
    await app.close();
  });

  it("with WEB_ORIGINS unset: no cross-origin access at all", async () => {
    const app = await appWith({ WEB_ORIGINS: undefined });
    expect((await preflight(app, "http://localhost:5173")).headers["access-control-allow-origin"]).toBeUndefined();
    await app.close();
  });
});
