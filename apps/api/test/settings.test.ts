// The test-only rate limit multiplier: ignored in production (the real
// limits always apply there, with one warning at startup), working elsewhere.
// Pure settings: no database, no network.
import { describe, expect, it, vi } from "vitest";
import { rateLimitSettings, warnIgnoredTestSettings } from "../src/settings";

const REAL = { perMinute: 120, suggestionsPerMinute: 5, accountDeletesPerHour: 3 };

describe("RATE_LIMIT_MULTIPLIER", () => {
  it("is ignored with NODE_ENV=production: the real limits (120/min, 5/min suggestions, 3/hour deletion)", () => {
    expect(rateLimitSettings({ NODE_ENV: "production", RATE_LIMIT_MULTIPLIER: "100" })).toEqual(REAL);
    expect(rateLimitSettings({ NODE_ENV: "production" })).toEqual(REAL);
  });

  it("outside production it still multiplies every limit; unset or invalid means the real ones", () => {
    expect(rateLimitSettings({ NODE_ENV: "development", RATE_LIMIT_MULTIPLIER: "100" })).toEqual({ perMinute: 12000, suggestionsPerMinute: 500, accountDeletesPerHour: 300 });
    expect(rateLimitSettings({ RATE_LIMIT_MULTIPLIER: "2" })).toEqual({ perMinute: 240, suggestionsPerMinute: 10, accountDeletesPerHour: 6 });
    expect(rateLimitSettings({})).toEqual(REAL);
    expect(rateLimitSettings({ RATE_LIMIT_MULTIPLIER: "-3" })).toEqual(REAL);
  });

  it("in production, one warning at startup when it is set, naming no value; nothing otherwise", () => {
    const log = { warn: vi.fn() };
    warnIgnoredTestSettings(log, { NODE_ENV: "production", RATE_LIMIT_MULTIPLIER: "100", EXA_API_KEY: "secret-value", DATABASE_URL: "postgres://u:p@h/db" });
    expect(log.warn).toHaveBeenCalledTimes(1);
    const line = String(log.warn.mock.calls[0]![0]);
    expect(line).toBe("RATE_LIMIT_MULTIPLIER is set but ignored in production (test only)");
    expect(line).not.toMatch(/100|secret|postgres/);
    for (const env of [{ NODE_ENV: "production" }, { NODE_ENV: "production", RATE_LIMIT_MULTIPLIER: " " }, { NODE_ENV: "development", RATE_LIMIT_MULTIPLIER: "100" }]) {
      const quiet = { warn: vi.fn() };
      warnIgnoredTestSettings(quiet, env);
      expect(quiet.warn).not.toHaveBeenCalled();
    }
  });
});
