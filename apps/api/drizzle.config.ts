import { existsSync } from "node:fs";
import { defineConfig } from "drizzle-kit";

// drizzle-kit does not read env files on its own. Only the local stack's file
// (pnpm db:start writes it); never .env. A deliberate production migration
// (scripts/migrate-production.mjs) sets DATABASE_URL itself and never reads
// the local file, so a missing value cannot fall back to the local database.
if (!process.env.DOGEAR_MIGRATE_PRODUCTION && existsSync(".env.localdev")) process.loadEnvFile(".env.localdev");

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  // Only manage our own tables. Supabase owns the auth schema.
  schemaFilter: ["public"],
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "",
  },
  strict: true,
  verbose: true,
});
