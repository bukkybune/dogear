import { z } from "zod";
import { webOrigins } from "./settings";

// Read and check the API's env once, at startup. A missing or malformed value
// stops the server with a clear message instead of failing on the first
// request. Only variable names are printed, never values.
const LOCAL_HTTP = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/;

const schema = z.object({
  NODE_ENV: z.string().optional(),
  PORT: z.coerce.number().int().positive().default(3000),
  // Empty: 127.0.0.1 in dev (not reachable from your network), 0.0.0.0 in
  // production (the host's router must reach the container).
  HOST: z.string().optional(),
  SUPABASE_URL: z
    .url()
    // https, or http for the local stack on this machine (pnpm db:start).
    .refine((u) => u.startsWith("https://") || LOCAL_HTTP.test(u), "must start with https:// (http only for localhost)")
    .transform((u) => u.replace(/\/$/, "")),
  DATABASE_URL: z.string().min(1),
});

// What production needs on top of the basics. Missing ones are reported by
// name, all at once, so one failed deploy shows everything to fix.
function productionProblems(source: NodeJS.ProcessEnv): string[] {
  const problems: string[] = [];
  const url = source.SUPABASE_URL?.trim() ?? "";
  if (url && !url.startsWith("https://")) problems.push("SUPABASE_URL: must start with https:// in production");
  if (!source.SUPABASE_SERVICE_ROLE_KEY?.trim()) problems.push("SUPABASE_SERVICE_ROLE_KEY: required in production (Delete my account)");
  const origins = webOrigins(source);
  if (origins.length === 0) problems.push("WEB_ORIGINS: required in production (the web app's origin, e.g. https://dogear.pages.dev)");
  else if (origins.some((o) => !o.startsWith("https://"))) problems.push("WEB_ORIGINS: every origin must start with https:// in production");
  if (source.TRUST_PROXY !== "true") problems.push("TRUST_PROXY: must be true in production (behind the host's proxy)");
  return problems;
}

export type Env = { PORT: number; HOST: string; SUPABASE_URL: string; DATABASE_URL: string };

// Pure, for tests: the checked env, or the list of problems (names only).
export function parseEnv(source: NodeJS.ProcessEnv): { ok: true; env: Env } | { ok: false; problems: string[] } {
  const production = source.NODE_ENV === "production";
  const parsed = schema.safeParse(source);
  const problems = parsed.success ? [] : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
  if (production) problems.push(...productionProblems(source));
  if (!parsed.success || problems.length > 0) return { ok: false, problems };
  const { PORT, HOST, SUPABASE_URL, DATABASE_URL } = parsed.data;
  return { ok: true, env: { PORT, HOST: HOST?.trim() || (production ? "0.0.0.0" : "127.0.0.1"), SUPABASE_URL, DATABASE_URL } };
}

const result = parseEnv(process.env);
if (!result.ok) {
  throw new Error(`Invalid API environment (names only, no values):\n${result.problems.map((p) => `  ${p}`).join("\n")}`);
}

export const env = result.env;
