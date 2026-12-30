// pnpm --filter @dogear/api db:migrate:production
//
// Runs the existing migrations (apps/api/drizzle) against the database in
// DATABASE_URL, which you set in this terminal on purpose (README → Deploying).
// Never runs on deploy. Refuses a local database (use pnpm db:start for that)
// and never falls back to .env.localdev, so forgetting DATABASE_URL cannot
// quietly migrate the wrong database. Prints no part of the URL.
import { spawnSync } from "node:child_process";

const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const url = process.env.DATABASE_URL?.trim();
if (!url) fail("DATABASE_URL is not set in this terminal. See README → Deploying.");
let host;
try {
  host = new URL(url).hostname;
} catch {
  fail("DATABASE_URL is not a valid postgres URL.");
}
if (["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) fail("DATABASE_URL points at this machine. Local migrations run with pnpm db:start.");

console.log("Applying the migrations in apps/api/drizzle to the database in DATABASE_URL (already applied ones are skipped).");
const result = spawnSync("pnpm", ["exec", "drizzle-kit", "migrate"], {
  env: { ...process.env, DOGEAR_MIGRATE_PRODUCTION: "1" },
  stdio: "inherit",
});
process.exit(result.status ?? 1);
