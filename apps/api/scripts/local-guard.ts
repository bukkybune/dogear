// The hard guard: tests, checks and anything that deletes or wipes data run
// only against the local Supabase stack (supabase start), never a hosted
// project. BOTH the Supabase URL and the database URL must name this machine
// (localhost, 127.0.0.1 or ::1), written literally: no other host name is
// accepted, even one that would resolve here.
//
// Plain TypeScript with erasable types only, so Node runs it directly
// (scripts/local-db.mjs, the Chrome checks) and tsx/vitest import it too.

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export type TargetEnv = { SUPABASE_URL?: string | undefined; DATABASE_URL?: string | undefined };

function hostOf(value: string): string | null {
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    return null;
  }
}

const isHosted = (host: string) => /(^|\.)supabase\.(co|com|in|net)$/.test(host);

function describe(name: string, value: string | undefined): string | null {
  if (!value) return `${name} is not set.`;
  const host = hostOf(value);
  if (host === null) return `${name} is not a valid URL.`;
  if (isHosted(host)) return `${name} points at a hosted Supabase project (${host}).`;
  if (!LOCAL_HOSTS.has(host)) return `${name} points at ${host}, not this machine.`;
  return null;
}

// Null when both point at this machine; otherwise what is wrong (host names
// only, never a password or key).
export function localTargetProblem(env: TargetEnv): string | null {
  const problems = [describe("SUPABASE_URL", env.SUPABASE_URL), describe("DATABASE_URL", env.DATABASE_URL)].filter(
    (p): p is string => p !== null,
  );
  return problems.length === 0 ? null : problems.join(" ");
}

export function assertLocalTarget(env: TargetEnv, what: string): void {
  const problem = localTargetProblem(env);
  if (problem) {
    throw new Error(
      `Refusing to run ${what}: it may only touch the local Supabase stack (pnpm db:start). ${problem} ` +
        "SUPABASE_URL and DATABASE_URL must both point at localhost or 127.0.0.1.",
    );
  }
}
