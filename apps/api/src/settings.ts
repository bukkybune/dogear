// Settings read from the environment when they are needed (not once at
// startup), so tests can set them. Values are checked; anything missing or
// malformed falls back to the default. Only names are ever logged, never values.
import { DEFAULT_PEOPLE_LOOKUP_LIMIT, DEFAULT_PEOPLE_LOOKUP_PERIOD_DAYS } from "@dogear/shared";

const positiveInt = (raw: string | undefined, fallback: number, max = 1_000_000) => {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 && n <= max ? n : fallback;
};

// Request rate limits (in-memory: they reset when the API restarts, and each
// instance counts on its own). RATE_LIMIT_MULTIPLIER is for automated tests
// only, which send many requests in a few seconds; it is ignored when
// NODE_ENV is production (like PEOPLE_PROVIDER=fake), so production always
// has the real limits.
export function rateLimitSettings(source: NodeJS.ProcessEnv = process.env) {
  const m = source.NODE_ENV === "production" ? 1 : positiveInt(source.RATE_LIMIT_MULTIPLIER, 1, 100_000);
  return { perMinute: 120 * m, suggestionsPerMinute: 5 * m, accountDeletesPerHour: 3 * m };
}

// Suggest people: lookups per user per rolling period, PEOPLE_LOOKUP_LIMIT
// (default 10) every PEOPLE_LOOKUP_PERIOD_DAYS (default 1; 30 reads as
// "monthly"). The global monthly cap is separate (people/provider.ts).
export function peopleLookupSettings(source: NodeJS.ProcessEnv = process.env): { limit: number; periodDays: number } {
  return {
    limit: positiveInt(source.PEOPLE_LOOKUP_LIMIT, DEFAULT_PEOPLE_LOOKUP_LIMIT, 1000),
    periodDays: positiveInt(source.PEOPLE_LOOKUP_PERIOD_DAYS, DEFAULT_PEOPLE_LOOKUP_PERIOD_DAYS, 366),
  };
}

// Behind a host's proxy, the real client address comes from X-Forwarded-For.
// Trusted only with TRUST_PROXY=true, so it cannot be faked when the API is
// reached directly (in dev, or by mistake).
export const trustProxy = (source: NodeJS.ProcessEnv = process.env) => source.TRUST_PROXY === "true";

// The web app's origin(s) allowed to call the API from a browser (CORS),
// comma-separated, e.g. "https://dogear.app". Empty: no cross-origin access
// at all (the dev web app goes through the Vite proxy, same origin; the
// extension's pages need no CORS for hosts in its permissions).
export function webOrigins(source: NodeJS.ProcessEnv = process.env): string[] {
  return (source.WEB_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter((o) => /^https?:\/\/[^/\s]+$/.test(o));
}

// At startup in production: one warning line when a test-only variable is
// set (it is ignored there). Names only, never any value.
export function warnIgnoredTestSettings(log: { warn: (message: string) => void }, source: NodeJS.ProcessEnv = process.env): void {
  if (source.NODE_ENV !== "production") return;
  if (source.RATE_LIMIT_MULTIPLIER?.trim()) log.warn("RATE_LIMIT_MULTIPLIER is set but ignored in production (test only)");
}
