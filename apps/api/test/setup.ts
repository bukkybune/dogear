import { existsSync } from "node:fs";
import { assertLocalTarget } from "../scripts/local-guard";

// Runs before every test file, before any app code is imported, so the guard
// below fires before a database connection can be opened.

// Only the local stack's files (pnpm db:start writes them), never .env. A
// variable already set in the shell wins over the file, so the guard below
// still sees it.
for (const file of [".env.localdev", ".env.test.localdev"]) {
  if (!existsSync(file)) throw new Error(`apps/api/${file} is missing. Run pnpm db:start first.`);
  process.loadEnvFile(file);
}

// Automated tests never call the real people-search provider (Exa): the key
// is blanked here, whatever the shell or the local file holds. Tests that need suggestions
// set PEOPLE_PROVIDER=fake themselves.
process.env.EXA_API_KEY = "";
delete process.env.PEOPLE_PROVIDER;
// Nor delete real auth users through Supabase's admin API: the service role
// key is blanked too. Account deletion tests pass their own admin client.
process.env.SUPABASE_SERVICE_ROLE_KEY = "";
// Tests send many requests in a few seconds; the rate-limit tests pass their
// own low limits where they check them.
process.env.RATE_LIMIT_MULTIPLIER = "1000";

// Guard: tests create and delete real rows, so they run only against the
// local stack. Both SUPABASE_URL and DATABASE_URL must point at this machine;
// a hosted supabase.co project (or anything else) stops the run here.
assertLocalTarget(process.env, "the API tests");
