// Settings read from the environment when they are needed (not once at
// startup), so tests can set them. Values are checked; anything missing or
// malformed falls back to the default. Only names are ever logged, never values.

const positiveInt = (raw: string | undefined, fallback: number, max = 1_000_000) => {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 && n <= max ? n : fallback;
};

// Request rate limits (in-memory: they reset when the API restarts, and each
// instance counts on its own). RATE_LIMIT_MULTIPLIER is for automated tests
// only, which send many requests in a few seconds; leave it unset elsewhere.
export function rateLimitSettings(source: NodeJS.ProcessEnv = process.env) {
  const m = positiveInt(source.RATE_LIMIT_MULTIPLIER, 1, 100_000);
  return { accountDeletesPerHour: 3 * m };
}
