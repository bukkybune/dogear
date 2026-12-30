// Startup env checks: production fails fast on anything missing, naming the
// variables and never printing a value. Pure: no database, no network.
import { describe, expect, it } from "vitest";
import { parseEnv } from "../src/env";

const SECRET = "sb_secret_do-not-print";
const DB = "postgresql://user:hunter2-password@pooler.example.com:5432/postgres";
const PROD = {
  NODE_ENV: "production",
  SUPABASE_URL: "https://abc.supabase.co",
  DATABASE_URL: DB,
  SUPABASE_SERVICE_ROLE_KEY: SECRET,
  WEB_ORIGINS: "https://dogear.pages.dev",
  TRUST_PROXY: "true",
};

describe("parseEnv", () => {
  it("production with everything set: listens on 0.0.0.0 and PORT", () => {
    const r = parseEnv({ ...PROD, PORT: "10000" });
    expect(r).toEqual({ ok: true, env: { PORT: 10000, HOST: "0.0.0.0", SUPABASE_URL: "https://abc.supabase.co", DATABASE_URL: DB } });
  });

  it("dev defaults to 127.0.0.1:3000 and allows http only for localhost", () => {
    const r = parseEnv({ SUPABASE_URL: "http://127.0.0.1:54321", DATABASE_URL: DB });
    expect(r).toMatchObject({ ok: true, env: { PORT: 3000, HOST: "127.0.0.1" } });
    expect(parseEnv({ SUPABASE_URL: "http://example.com", DATABASE_URL: DB }).ok).toBe(false);
  });

  it("an explicit HOST wins", () => {
    expect(parseEnv({ ...PROD, HOST: "::" })).toMatchObject({ ok: true, env: { HOST: "::" } });
  });

  it("production with nothing set lists every missing variable by name", () => {
    const r = parseEnv({ NODE_ENV: "production" });
    expect(r.ok).toBe(false);
    const text = r.ok ? "" : r.problems.join("\n");
    for (const name of ["SUPABASE_URL", "DATABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "WEB_ORIGINS", "TRUST_PROXY"]) expect(text).toContain(name);
  });

  it("production refuses http Supabase and http web origins, even on localhost", () => {
    for (const bad of [{ SUPABASE_URL: "http://127.0.0.1:54321" }, { WEB_ORIGINS: "http://localhost:4173" }, { TRUST_PROXY: "" }, { SUPABASE_SERVICE_ROLE_KEY: " " }]) {
      expect(parseEnv({ ...PROD, ...bad }).ok).toBe(false);
    }
  });

  it("problems never contain a value", () => {
    const r = parseEnv({ ...PROD, PORT: "not-a-port", SUPABASE_URL: "http://leaky.example.com", WEB_ORIGINS: "http://leaky-origin.example.com" });
    expect(r.ok).toBe(false);
    const text = r.ok ? "" : r.problems.join("\n");
    expect(text).not.toMatch(/hunter2|do-not-print|leaky|not-a-port/);
  });

  it("outside production the deploy-only variables are optional", () => {
    expect(parseEnv({ SUPABASE_URL: "https://abc.supabase.co", DATABASE_URL: DB }).ok).toBe(true);
  });
});
