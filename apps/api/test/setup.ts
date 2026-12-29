import { existsSync } from "node:fs";

// Runs before every test file, before any app code is imported, so the guard
// below fires before a database connection can be opened.

if (existsSync(".env")) process.loadEnvFile(".env");
if (!existsSync(".env.test")) {
  throw new Error("apps/api/.env.test is missing. Copy .env.test.example and fill it in.");
}
process.loadEnvFile(".env.test");

// Automated tests never call the real people-search provider (Exa): the key
// is blanked here, whatever apps/api/.env holds. Tests that need suggestions
// set PEOPLE_PROVIDER=fake themselves.
process.env.EXA_API_KEY = "";
delete process.env.PEOPLE_PROVIDER;
// Nor delete real auth users through Supabase's admin API: the service role
// key is blanked too. Account deletion tests pass their own admin client.
process.env.SUPABASE_SERVICE_ROLE_KEY = "";
// Tests send many requests in a few seconds; the rate-limit tests pass their
// own low limits where they check them.
process.env.RATE_LIMIT_MULTIPLIER = "1000";

// Guard: tests create and delete real rows, so they may only ever touch the
// dev project. TEST_DEV_PROJECT_REF names it, and BOTH the Supabase URL and the
// database URL must point at it. If .env is ever switched to another project
// (say, production), this stops the run before anything is written.
const ref = process.env.TEST_DEV_PROJECT_REF ?? "";
if (!/^[a-z0-9]{20}$/.test(ref)) {
  throw new Error("TEST_DEV_PROJECT_REF in .env.test must be the dev project's 20-character ref.");
}

const supabaseHost = new URL(process.env.SUPABASE_URL ?? "http://invalid").hostname;
const db = new URL(process.env.DATABASE_URL ?? "postgresql://invalid");
const supabaseIsDev = supabaseHost === `${ref}.supabase.co`;
// Pooler URLs carry the ref in the username; direct URLs carry it in the host.
const databaseIsDev = db.username === `postgres.${ref}` || db.hostname === `db.${ref}.supabase.co`;

if (!supabaseIsDev || !databaseIsDev) {
  throw new Error(
    "Refusing to run tests: SUPABASE_URL and DATABASE_URL must both point at the dev project " +
      "named by TEST_DEV_PROJECT_REF in .env.test.",
  );
}
